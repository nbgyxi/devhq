use serde::Serialize;
use std::collections::VecDeque;
use std::path::{Path, PathBuf};
use std::sync::{mpsc, Arc, Mutex};

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Drive {
    pub path: String,
    pub label: String,
    pub total_bytes: u64,
    pub free_bytes: u64,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct SpaceItem {
    pub name: String,
    pub path: String,
    pub bytes: u64,
    pub is_dir: bool,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct SpaceScan {
    pub path: String,
    pub bytes: u64,
    pub children: Vec<SpaceItem>,
    pub skipped: u64,
}

#[cfg(windows)]
pub fn drives() -> Result<Vec<Drive>, String> {
    use windows::core::PCWSTR;
    use windows::Win32::Storage::FileSystem::{GetDriveTypeW, GetLogicalDrives};
    let mask = unsafe { GetLogicalDrives() };
    let mut out = Vec::new();
    for index in 0..26u32 {
        if mask & (1 << index) == 0 {
            continue;
        }
        let letter = (b'A' + index as u8) as char;
        let path = format!("{letter}:\\");
        let wide: Vec<u16> = path.encode_utf16().chain(Some(0)).collect();
        let kind = unsafe { GetDriveTypeW(PCWSTR(wide.as_ptr())) };
        // Win32 DRIVE_REMOVABLE (2) and DRIVE_FIXED (3). Network and optical
        // volumes are intentionally absent from a local-disk scanner.
        if kind != 2 && kind != 3 {
            continue;
        }
        // The sizes come from the shared probe, which makes this exact call on
        // a thread it is willing to abandon. Making it here instead is what
        // used to leave a blocked thread behind on every refresh: against a
        // volume that has stopped answering `GetDiskFreeSpaceExW` does not
        // fail, it sits in the driver for minutes. A drive that will not say
        // how big it is is left out, the same as one that answers with an
        // error.
        let Some((total, free)) = crate::volume::space(Path::new(&path)) else {
            continue;
        };
        out.push(Drive {
            path: path.clone(),
            label: format!("{letter}:"),
            total_bytes: total,
            free_bytes: free,
        });
    }
    Ok(out)
}

#[cfg(not(windows))]
pub fn drives() -> Result<Vec<Drive>, String> {
    Ok(Vec::new())
}

fn folder_size(path: &Path, skipped: &mut u64) -> u64 {
    folder_size_while(path, skipped, &|| true)
}

/// The bytes under `path`, walked with a list of folders still to read rather
/// than by recursion. A thread's stack is a fixed size and running out of it
/// is not a panic that can be caught: it ends the whole process. Folder trees
/// nest as deep as anyone lets them (node_modules inside node_modules, build
/// output copied into itself), so the depth must not cost stack.
fn folder_size_while(path: &Path, skipped: &mut u64, active: &dyn Fn() -> bool) -> u64 {
    let mut total = 0u64;
    let mut pending = vec![path.to_path_buf()];
    while let Some(folder) = pending.pop() {
        if !active() {
            return total;
        }
        let Ok(entries) = std::fs::read_dir(&folder) else {
            *skipped += 1;
            continue;
        };
        for entry in entries.flatten() {
            if !active() {
                return total;
            }
            // Links and junctions point at space counted somewhere else, or
            // back up the tree into a loop.
            if entry
                .file_type()
                .map(|kind| kind.is_symlink())
                .unwrap_or(true)
            {
                continue;
            }
            let Ok(meta) = entry.metadata() else {
                *skipped += 1;
                continue;
            };
            if meta.is_dir() {
                pending.push(entry.path());
            } else {
                total = total.saturating_add(meta.len());
            }
        }
    }
    total
}

/// `canonicalize` answers with a verbatim `\\?\D:\` path. Every path the scan
/// hands out is shown to the user and passed on to Files and Explorer, so it is
/// turned back into the ordinary form. Rust's file calls still manage long
/// paths on their own.
fn plain_path(path: PathBuf) -> PathBuf {
    let text = path.to_string_lossy().into_owned();
    if let Some(rest) = text.strip_prefix(r"\\?\UNC\") {
        PathBuf::from(format!(r"\\{rest}"))
    } else if let Some(rest) = text.strip_prefix(r"\\?\") {
        PathBuf::from(rest)
    } else {
        path
    }
}

pub fn scan(raw_path: String) -> Result<SpaceScan, String> {
    let path = PathBuf::from(&raw_path);
    if !path.is_dir() {
        return Err("That folder is no longer available.".into());
    }
    let canonical = plain_path(path.canonicalize().map_err(|e| e.to_string())?);
    let mut skipped = 0u64;
    let entries = std::fs::read_dir(&canonical).map_err(|e| e.to_string())?;
    let mut children = Vec::new();
    for entry in entries.flatten() {
        if entry
            .file_type()
            .map(|kind| kind.is_symlink())
            .unwrap_or(true)
        {
            continue;
        }
        let Ok(meta) = entry.metadata() else {
            skipped += 1;
            continue;
        };
        let is_dir = meta.is_dir();
        let bytes = if is_dir {
            folder_size(&entry.path(), &mut skipped)
        } else {
            meta.len()
        };
        children.push(SpaceItem {
            name: entry.file_name().to_string_lossy().into_owned(),
            path: entry.path().to_string_lossy().into_owned(),
            bytes,
            is_dir,
        });
    }
    children.sort_by_key(|item| std::cmp::Reverse(item.bytes));
    let bytes = children.iter().map(|item| item.bytes).sum();
    Ok(SpaceScan {
        path: canonical.to_string_lossy().into_owned(),
        bytes,
        children,
        skipped,
    })
}

/// One measured entry, with how far the scan has got: `measured` of `total`
/// top-level entries are done, and `skipped` areas could not be read while
/// measuring this one.
pub struct Progress {
    pub item: SpaceItem,
    pub skipped: u64,
    pub measured: usize,
    pub total: usize,
}

pub fn scan_stream<F, A>(
    raw_path: String,
    mut item_ready: F,
    active: A,
) -> Result<SpaceScan, String>
where
    F: FnMut(Progress),
    A: Fn() -> bool + Send + Sync + 'static,
{
    let path = PathBuf::from(&raw_path);
    if !path.is_dir() {
        return Err("That folder is no longer available.".into());
    }
    let canonical = plain_path(path.canonicalize().map_err(|e| e.to_string())?);
    let mut skipped = 0u64;
    let entries = std::fs::read_dir(&canonical).map_err(|e| e.to_string())?;
    let jobs: VecDeque<_> = entries
        .flatten()
        .filter_map(|entry| {
            if entry
                .file_type()
                .map(|kind| kind.is_symlink())
                .unwrap_or(true)
            {
                None
            } else {
                Some(entry)
            }
        })
        .collect();
    let total = jobs.len();
    let jobs = Arc::new(Mutex::new(jobs));
    let active = Arc::new(active);
    let (send, receive) = mpsc::channel();
    let workers = std::thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(4)
        .clamp(2, 8);
    let mut handles = Vec::new();
    for _ in 0..workers {
        let jobs = Arc::clone(&jobs);
        let active = Arc::clone(&active);
        let send = send.clone();
        handles.push(std::thread::spawn(move || loop {
            if !active() {
                break;
            }
            let entry = jobs.lock().ok().and_then(|mut queue| queue.pop_front());
            let Some(entry) = entry else { break };
            let Ok(meta) = entry.metadata() else {
                let _ = send.send((None, 1));
                continue;
            };
            let is_dir = meta.is_dir();
            let mut skipped = 0;
            let bytes = if is_dir {
                folder_size_while(&entry.path(), &mut skipped, active.as_ref())
            } else {
                meta.len()
            };
            if active() {
                let item = SpaceItem {
                    name: entry.file_name().to_string_lossy().into_owned(),
                    path: entry.path().to_string_lossy().into_owned(),
                    bytes,
                    is_dir,
                };
                let _ = send.send((Some(item), skipped));
            }
        }));
    }
    drop(send);
    let mut children = Vec::new();
    for (index, (item, missed)) in receive.into_iter().enumerate() {
        skipped += missed;
        let measured = index + 1;
        if let Some(item) = item {
            item_ready(Progress {
                item: item.clone(),
                skipped: missed,
                measured,
                total,
            });
            children.push(item);
        }
    }
    for handle in handles {
        let _ = handle.join();
    }
    if !active() {
        return Err("Scan cancelled.".into());
    }
    children.sort_by_key(|item| std::cmp::Reverse(item.bytes));
    let bytes = children.iter().map(|item| item.bytes).sum();
    Ok(SpaceScan {
        path: canonical.to_string_lossy().into_owned(),
        bytes,
        children,
        skipped,
    })
}

#[cfg(all(test, windows))]
mod tests {
    #[test]
    fn enumerates_local_drives() {
        let drives = super::drives().unwrap();
        eprintln!("drives={}", serde_json::to_string(&drives).unwrap());
        assert!(!drives.is_empty());
    }
}
