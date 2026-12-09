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
    folder_size_while(path, skipped, &|| true, None)
}

/// The bytes under `path`, walked with a list of folders still to read rather
/// than by recursion. A thread's stack is a fixed size and running out of it
/// is not a panic that can be caught: it ends the whole process. Folder trees
/// nest as deep as anyone lets them (node_modules inside node_modules, build
/// output copied into itself), so the depth must not cost stack.
/// `so_far`, when given, holds the running total after every folder read, so
/// a window can watch a big folder grow while it is being measured.
fn folder_size_while(
    path: &Path,
    skipped: &mut u64,
    active: &dyn Fn() -> bool,
    so_far: Option<&std::sync::atomic::AtomicU64>,
) -> u64 {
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
        if let Some(so_far) = so_far {
            so_far.store(total, std::sync::atomic::Ordering::Relaxed);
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

/// Entries measured since the last report, with how far the scan has got:
/// `measured` of `total` top-level entries are done, and `skipped` areas could
/// not be read while measuring these. Reports are batched: a folder of
/// thousands of small files would otherwise send the window one message per
/// file, faster than it can take them.
pub struct Progress {
    pub items: Vec<SpaceItem>,
    pub skipped: u64,
    pub measured: usize,
    pub total: usize,
}

/// `listed` is told, before anything is measured, every folder the scan is
/// about to measure (name, path), so the window can show them as still coming.
/// Files are left out: they are measured as soon as they are reached.
/// `growing` is told a few times a second how far each folder still being
/// measured has got (path, bytes so far).
pub fn scan_stream<F, L, G, A>(
    raw_path: String,
    known: std::collections::HashSet<String>,
    listed: L,
    mut growing: G,
    mut item_ready: F,
    active: A,
) -> Result<SpaceScan, String>
where
    F: FnMut(Progress),
    L: FnOnce(Vec<(String, String)>),
    G: FnMut(Vec<(String, u64)>),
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
            } else if known.contains(&entry.path().to_string_lossy().to_lowercase()) {
                // Measured by an earlier, interrupted run of this scan; the
                // window already holds its size.
                None
            } else {
                Some(entry)
            }
        })
        .collect();
    let total = jobs.len();
    listed(
        jobs.iter()
            .filter(|entry| entry.file_type().map(|kind| kind.is_dir()).unwrap_or(false))
            .map(|entry| {
                (
                    entry.file_name().to_string_lossy().into_owned(),
                    entry.path().to_string_lossy().into_owned(),
                )
            })
            .collect(),
    );
    let jobs = Arc::new(Mutex::new(jobs));
    let active = Arc::new(active);
    // The folders being measured right now, each with its running total.
    type InFlight = Vec<(String, Arc<std::sync::atomic::AtomicU64>)>;
    let in_flight: Arc<Mutex<InFlight>> = Arc::new(Mutex::new(Vec::new()));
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
        let in_flight = Arc::clone(&in_flight);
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
                let path = entry.path().to_string_lossy().into_owned();
                let so_far = Arc::new(std::sync::atomic::AtomicU64::new(0));
                if let Ok(mut held) = in_flight.lock() {
                    held.push((path.clone(), Arc::clone(&so_far)));
                }
                let bytes =
                    folder_size_while(&entry.path(), &mut skipped, active.as_ref(), Some(&so_far));
                if let Ok(mut held) = in_flight.lock() {
                    held.retain(|(held_path, _)| *held_path != path);
                }
                bytes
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
    let mut measured = 0;
    let every = std::time::Duration::from_millis(300);
    let batch_every = std::time::Duration::from_millis(120);
    let mut last_growth = std::time::Instant::now();
    let mut last_batch = std::time::Instant::now();
    let mut batch: Vec<SpaceItem> = Vec::new();
    let mut batch_skipped = 0u64;
    let mut flush = |batch: &mut Vec<SpaceItem>, batch_skipped: &mut u64, measured: usize| {
        if batch.is_empty() && *batch_skipped == 0 {
            return;
        }
        item_ready(Progress {
            items: std::mem::take(batch),
            skipped: std::mem::take(batch_skipped),
            measured,
            total,
        });
    };
    loop {
        if last_batch.elapsed() >= batch_every {
            last_batch = std::time::Instant::now();
            flush(&mut batch, &mut batch_skipped, measured);
        }
        if last_growth.elapsed() >= every {
            last_growth = std::time::Instant::now();
            let sizes: Vec<(String, u64)> = in_flight
                .lock()
                .map(|held| {
                    held.iter()
                        .map(|(path, so_far)| {
                            (path.clone(), so_far.load(std::sync::atomic::Ordering::Relaxed))
                        })
                        .collect()
                })
                .unwrap_or_default();
            if !sizes.is_empty() {
                growing(sizes);
            }
        }
        let (item, missed) = match receive.recv_timeout(batch_every) {
            Ok(next) => next,
            Err(mpsc::RecvTimeoutError::Timeout) => continue,
            Err(mpsc::RecvTimeoutError::Disconnected) => break,
        };
        skipped += missed;
        batch_skipped += missed;
        measured += 1;
        if let Some(item) = item {
            batch.push(item.clone());
            children.push(item);
        }
    }
    flush(&mut batch, &mut batch_skipped, measured);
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

// ---- what was measured, kept for a day ---------------------------------------

/// A folder's measured contents as they were at `at` (ms since the epoch).
/// `complete` is false for a scan that was interrupted: its children are the
/// entries that were measured before it stopped, and a resumed scan measures
/// only the rest.
#[derive(Serialize, serde::Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct CachedScan {
    pub path: String,
    pub at: u64,
    pub complete: bool,
    pub skipped: u64,
    pub children: Vec<CachedItem>,
}

#[derive(Serialize, serde::Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct CachedItem {
    pub name: String,
    pub path: String,
    pub bytes: u64,
    pub is_dir: bool,
}

/// Where the tool was: the drive, the folder and the way back up.
#[derive(Serialize, serde::Deserialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
pub struct LastPlace {
    pub drive: String,
    pub path: String,
    pub history: Vec<String>,
}

#[derive(Serialize, serde::Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct CacheFile {
    #[serde(default)]
    scans: Vec<CachedScan>,
    #[serde(default)]
    last: Option<LastPlace>,
}

const DAY_MS: u64 = 24 * 60 * 60 * 1000;
const MAX_SCANS: usize = 200;
const MAX_CHILDREN: usize = 20_000;

static CACHE_LOCK: Mutex<()> = Mutex::new(());

pub fn cache_key(path: &str) -> String {
    let trimmed = path.trim().trim_end_matches(['\\', '/']);
    trimmed.to_lowercase()
}

fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn cache_path(app_data: &Path) -> PathBuf {
    app_data.join("disk-space-cache.json")
}

fn read_cache(app_data: &Path) -> CacheFile {
    std::fs::read(cache_path(app_data))
        .ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default()
}

/// Written to a temporary file and moved over the old one, so a crash part
/// way through leaves the previous cache, not half of a new one.
fn write_cache(app_data: &Path, cache: &CacheFile) -> Result<(), String> {
    std::fs::create_dir_all(app_data).map_err(|e| e.to_string())?;
    let text = serde_json::to_vec(cache).map_err(|e| e.to_string())?;
    let target = cache_path(app_data);
    let temp = target.with_extension("json.tmp");
    std::fs::write(&temp, text).map_err(|e| e.to_string())?;
    std::fs::rename(&temp, &target).map_err(|e| e.to_string())
}

/// The measurement of `path` if it is less than a day old.
pub fn cache_get(app_data: &Path, path: &str) -> Option<CachedScan> {
    let _guard = CACHE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let key = cache_key(path);
    let now = now_ms();
    read_cache(app_data)
        .scans
        .into_iter()
        .find(|scan| cache_key(&scan.path) == key && now.saturating_sub(scan.at) < DAY_MS)
}

/// Store a measurement (and, if given, where the tool was). Day-old entries
/// are dropped on every write, and only the newest MAX_SCANS are kept.
pub fn cache_put(app_data: &Path, scan: Option<CachedScan>, last: Option<LastPlace>) -> Result<(), String> {
    let _guard = CACHE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let mut cache = read_cache(app_data);
    let now = now_ms();
    if let Some(mut scan) = scan {
        scan.children.truncate(MAX_CHILDREN);
        let key = cache_key(&scan.path);
        cache.scans.retain(|old| cache_key(&old.path) != key);
        cache.scans.push(scan);
    }
    if let Some(last) = last {
        cache.last = Some(last);
    }
    cache.scans.retain(|old| now.saturating_sub(old.at) < DAY_MS);
    cache.scans.sort_by_key(|scan| std::cmp::Reverse(scan.at));
    cache.scans.truncate(MAX_SCANS);
    write_cache(app_data, &cache)
}

pub fn last_place(app_data: &Path) -> Option<LastPlace> {
    let _guard = CACHE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    read_cache(app_data).last
}

/// Forget the measurement of `path` and of every folder above it, after
/// something inside was deleted: their sizes are no longer true.
pub fn cache_forget(app_data: &Path, path: &str) -> Result<(), String> {
    let _guard = CACHE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let mut cache = read_cache(app_data);
    let key = cache_key(path);
    cache.scans.retain(|scan| {
        let held = cache_key(&scan.path);
        !(key == held || key.starts_with(&format!("{held}\\")) || held.starts_with(&format!("{key}\\")))
    });
    write_cache(app_data, &cache)
}

pub fn now() -> u64 {
    now_ms()
}
