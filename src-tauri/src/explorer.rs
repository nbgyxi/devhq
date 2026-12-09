//! Backing for the Files tool: a plain filesystem browser.
//!
//! Everything here is one shallow `read_dir` of one folder. There is no
//! recursion and no sizing of folders - that is Disk Space Usage's job, and it
//! is exactly what makes a folder listing slow. A listing must come back fast
//! enough that clicking a tree node feels like the folder was already open.
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use std::fs::File;
use std::io::{Read, Write};
#[cfg(windows)]
use std::os::windows::ffi::OsStrExt;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use zip::ZipArchive;

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Root {
    pub path: String,
    pub label: String,
    pub icon: String,
    /// "drive" roots carry their free/total so the tree can say how full they
    /// are; a plain folder root leaves both at zero.
    pub total_bytes: u64,
    pub free_bytes: u64,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    /// A real `.zip` on disk that opens like a folder. Distinct from a plain
    /// directory so the type filter can still call it an archive.
    pub is_archive: bool,
    /// Lower-case extension without the dot. Empty for folders and for files
    /// that have none, which the front end treats as its own "no type" bucket.
    pub ext: String,
    pub bytes: u64,
    /// Milliseconds since the epoch, or 0 when the timestamp is unreadable.
    pub modified: u64,
    /// Creation time is optional work: it is only read when the user has made
    /// the Date created column visible.
    pub created: u64,
    pub hidden: bool,
    pub readonly: bool,
    /// Only meaningful for folders: whether the tree should offer an expander.
    /// Unknown (a folder that could not be peeked into) is reported as `true`
    /// so the arrow is there and expanding it says what went wrong.
    pub has_children: bool,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Listing {
    pub path: String,
    pub parent: Option<String>,
    pub entries: Vec<Entry>,
    /// Entries whose metadata Windows refused. They are counted rather than
    /// listed, so a protected folder reads as "3 items could not be read"
    /// instead of silently showing fewer files than it holds.
    pub skipped: u64,
}

fn known_folder(name: &str) -> Option<PathBuf> {
    let home = std::env::var_os("USERPROFILE")
        .or_else(|| std::env::var_os("HOME"))
        .map(PathBuf::from)?;
    let path = if name.is_empty() {
        home
    } else {
        home.join(name)
    };
    path.is_dir().then_some(path)
}

/// This PC: the real drives, and nothing else. There is no Quick Access and
/// no Libraries here, because neither is a path - the tool can only show
/// places you could type into an address bar.
pub fn roots() -> Vec<Root> {
    crate::disk_space::drives()
        .unwrap_or_default()
        .into_iter()
        .map(|drive| Root {
            path: drive.path,
            label: drive.label,
            icon: "hard_drive".into(),
            total_bytes: drive.total_bytes,
            free_bytes: drive.free_bytes,
        })
        .collect()
}

fn bookmarks_file(app_data: &Path) -> Option<PathBuf> {
    std::fs::create_dir_all(app_data).ok()?;
    Some(app_data.join("explorer-bookmarks.json"))
}

/// The folders pinned under the tree. They live in one small file next to the
/// app's other data rather than in the tool's browser storage: each isolated
/// tool and each pop-out runs in its own WebView2 environment with its own
/// storage, so anything kept there would be a different list in every window.
pub fn bookmarks(app_data: &Path) -> Vec<String> {
    let Some(file) = bookmarks_file(app_data) else {
        return seed();
    };
    match std::fs::read_to_string(&file) {
        Ok(text) => serde_json::from_str::<Vec<String>>(&text)
            .unwrap_or_default()
            .into_iter()
            .filter(|path| bookmarkable(path))
            .collect(),
        // No file yet means a first run, not an empty list: Desktop and
        // Downloads are where a file browser is opened for nine times out of
        // ten, so they are already there rather than waiting to be added.
        Err(_) => {
            let seeded = seed();
            let _ = std::fs::write(&file, serde_json::to_string(&seeded).unwrap_or_default());
            seeded
        }
    }
}

fn seed() -> Vec<String> {
    ["Desktop", "Downloads"]
        .into_iter()
        .filter_map(known_folder)
        .map(|path| path.to_string_lossy().into_owned())
        .collect()
}

/// The tool owns the order, so it writes the whole list back rather than
/// asking for one to be added or removed.
pub fn bookmarks_set(app_data: &Path, paths: Vec<String>) -> Result<Vec<String>, String> {
    let kept: Vec<String> = paths
        .into_iter()
        .filter(|path| bookmarkable(path))
        .collect();
    let file = bookmarks_file(app_data).ok_or("There is nowhere to save bookmarks.")?;
    std::fs::write(
        &file,
        serde_json::to_string(&kept).map_err(|error| error.to_string())?,
    )
    .map_err(|error| format!("The bookmarks could not be saved. {error}"))?;
    Ok(kept)
}

fn last_path_file(app_data: &Path) -> Option<PathBuf> {
    std::fs::create_dir_all(app_data).ok()?;
    Some(app_data.join("explorer-last-path.json"))
}

/// The folder Files last had open. Same reason as bookmarks: one file in
/// app data, shared by every Files window, so the next open lands where the
/// last one left off - not on This PC every time.
pub fn last_path(app_data: &Path) -> Option<String> {
    let file = last_path_file(app_data)?;
    let text = std::fs::read_to_string(file).ok()?;
    let path = serde_json::from_str::<String>(&text).ok()?;
    // An empty string means This PC, which is a real place to reopen on.
    if path.is_empty() {
        return Some(path);
    }
    browsable(&path).then_some(path)
}

pub fn last_path_set(app_data: &Path, path: String) -> Result<(), String> {
    if !path.is_empty() && !browsable(&path) {
        return Err("That folder is no longer there.".into());
    }
    let file = last_path_file(app_data).ok_or("There is nowhere to save the last folder.")?;
    std::fs::write(
        &file,
        serde_json::to_string(&path).map_err(|error| error.to_string())?,
    )
    .map_err(|error| format!("The last folder could not be saved. {error}"))?;
    Ok(())
}

#[derive(Serialize, serde::Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Layout {
    pub side_width: u32,
    pub preview_width: u32,
    #[serde(default = "default_column_widths")]
    pub column_widths: BTreeMap<String, u32>,
    #[serde(default)]
    pub created_column: bool,
    #[serde(default)]
    pub thumbs_on: bool,
    #[serde(default)]
    pub preview_pane: bool,
    #[serde(default)]
    pub show_hidden: bool,
    #[serde(default = "default_sort")]
    pub sort: String,
    #[serde(default)]
    pub desc: bool,
    #[serde(default = "default_window_width")]
    pub window_width: u32,
    #[serde(default = "default_window_height")]
    pub window_height: u32,
}

fn default_sort() -> String {
    "name".into()
}
fn default_window_width() -> u32 {
    960
}
fn default_window_height() -> u32 {
    720
}

fn default_column_widths() -> BTreeMap<String, u32> {
    [
        ("name", 320),
        ("where", 260),
        ("type", 130),
        ("size", 92),
        ("modified", 148),
        ("created", 148),
    ]
    .into_iter()
    .map(|(name, width)| (name.to_string(), width))
    .collect()
}

const SIDE_DEFAULT: u32 = 268;
const PREVIEW_DEFAULT: u32 = 320;
const SIDE_MIN: u32 = 64;
const SIDE_MAX: u32 = 1200;
const PREVIEW_MIN: u32 = 64;
const PREVIEW_MAX: u32 = 1200;
const WINDOW_WIDTH_MIN: u32 = 480;
const WINDOW_HEIGHT_MIN: u32 = 320;
const WINDOW_SIZE_MAX: u32 = 10000;

fn layout_file(app_data: &Path) -> Option<PathBuf> {
    std::fs::create_dir_all(app_data).ok()?;
    Some(app_data.join("explorer-layout.json"))
}

fn clamp_layout(layout: Layout) -> Layout {
    let defaults = default_column_widths();
    let column_widths = defaults
        .into_iter()
        .map(|(name, fallback)| {
            let width = layout
                .column_widths
                .get(&name)
                .copied()
                .unwrap_or(fallback)
                .clamp(64, 800);
            (name, width)
        })
        .collect();
    Layout {
        side_width: layout.side_width.clamp(SIDE_MIN, SIDE_MAX),
        preview_width: layout.preview_width.clamp(PREVIEW_MIN, PREVIEW_MAX),
        column_widths,
        created_column: layout.created_column,
        thumbs_on: layout.thumbs_on,
        preview_pane: layout.preview_pane,
        show_hidden: layout.show_hidden,
        sort: match layout.sort.as_str() {
            "name" | "type" | "size" | "modified" | "created" => layout.sort,
            _ => default_sort(),
        },
        desc: layout.desc,
        window_width: layout.window_width.clamp(WINDOW_WIDTH_MIN, WINDOW_SIZE_MAX),
        window_height: layout
            .window_height
            .clamp(WINDOW_HEIGHT_MIN, WINDOW_SIZE_MAX),
    }
}

/// How wide the folder tree and the preview pane are. The browse list takes
/// whatever is left. Kept in app data so every Files window agrees, the way
/// bookmarks and the last folder do.
pub fn layout(app_data: &Path) -> Layout {
    let defaults = Layout {
        side_width: SIDE_DEFAULT,
        preview_width: PREVIEW_DEFAULT,
        column_widths: default_column_widths(),
        created_column: false,
        thumbs_on: false,
        preview_pane: false,
        show_hidden: false,
        sort: default_sort(),
        desc: false,
        window_width: default_window_width(),
        window_height: default_window_height(),
    };
    let Some(file) = layout_file(app_data) else {
        return defaults;
    };
    match std::fs::read_to_string(file) {
        Ok(text) => serde_json::from_str::<Layout>(&text)
            .map(clamp_layout)
            .unwrap_or(defaults),
        Err(_) => defaults,
    }
}

pub fn layout_set(app_data: &Path, layout: Layout) -> Result<Layout, String> {
    let kept = clamp_layout(layout);
    let file = layout_file(app_data).ok_or("There is nowhere to save the layout.")?;
    std::fs::write(
        &file,
        serde_json::to_string(&kept).map_err(|error| error.to_string())?,
    )
    .map_err(|error| format!("The layout could not be saved. {error}"))?;
    Ok(kept)
}

#[cfg(windows)]
fn flags(meta: &std::fs::Metadata) -> (bool, bool) {
    use std::os::windows::fs::MetadataExt;
    const HIDDEN: u32 = 0x2;
    const SYSTEM: u32 = 0x4;
    const READONLY: u32 = 0x1;
    let attrs = meta.file_attributes();
    (
        attrs & (HIDDEN | SYSTEM) != 0,
        attrs & READONLY != 0 && !meta.is_dir(),
    )
}

#[cfg(not(windows))]
fn flags(meta: &std::fs::Metadata) -> (bool, bool) {
    (false, meta.permissions().readonly() && !meta.is_dir())
}

fn modified_ms(meta: &std::fs::Metadata) -> u64 {
    meta.modified()
        .ok()
        .and_then(|time| time.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn extension(name: &str, is_dir: bool) -> String {
    if is_dir {
        return String::new();
    }
    // A leading dot is a name, not an extension: `.gitignore` is not a file of
    // type "gitignore", and grouping every dotfile under its own type would
    // scatter them across the type filter.
    Path::new(name)
        .extension()
        .map(|ext| ext.to_string_lossy().to_lowercase())
        .unwrap_or_default()
}

fn is_zip_name(name: &str) -> bool {
    Path::new(name)
        .extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| ext.eq_ignore_ascii_case("zip"))
}

fn is_zip_file(path: &Path) -> bool {
    path.is_file()
        && path
            .file_name()
            .and_then(|name| name.to_str())
            .is_some_and(is_zip_name)
}

/// Bookmarks are places you return to: a real folder, or a zip that opens as
/// one. Paths *inside* a zip are not bookmarkable - they vanish when the
/// archive moves, and the pin would be a dead row.
fn bookmarkable(path: &str) -> bool {
    let item = Path::new(path);
    item.is_dir() || is_zip_file(item)
}

/// Anywhere Files can open: a directory, a zip, or a folder path inside a zip.
fn browsable(path: &str) -> bool {
    let item = Path::new(path);
    if item.is_dir() || is_zip_file(item) {
        return true;
    }
    match split_zip_path(path) {
        Some((archive, inner)) if !inner.is_empty() => {
            archive.is_file() && zip_has_prefix(&archive, &inner)
        }
        _ => false,
    }
}

/// Split `C:\a.zip\docs\x` into the archive file and the path inside it.
/// The archive is the longest existing `*.zip` file prefix; everything after
/// is the virtual path. Rejects `..` so a zip cannot climb out of itself.
fn split_zip_path(raw: &str) -> Option<(PathBuf, String)> {
    let normalized = raw.replace('/', "\\");
    let bytes = normalized.as_bytes();
    let lower = normalized.to_ascii_lowercase();
    let mut search_from = 0;
    while let Some(rel) = lower[search_from..].find(".zip") {
        let idx = search_from + rel;
        let end = idx + 4;
        let boundary_ok = end == lower.len() || lower.as_bytes().get(end) == Some(&b'\\');
        if boundary_ok {
            let archive = PathBuf::from(&normalized[..end]);
            if archive.is_file() {
                let mut inner = normalized[end..].trim_start_matches('\\').to_string();
                if inner.split(['\\', '/']).any(|part| part == "..") {
                    return None;
                }
                inner = inner.replace('/', "\\");
                return Some((archive, inner));
            }
        }
        search_from = idx + 1;
        if search_from >= bytes.len() {
            break;
        }
    }
    None
}

fn inside_zip(path: &str) -> bool {
    matches!(split_zip_path(path), Some((_, inner)) if !inner.is_empty())
}

fn join_zip(archive: &Path, inner: &str) -> String {
    if inner.is_empty() {
        archive.to_string_lossy().into_owned()
    } else {
        format!(
            "{}\\{}",
            archive.to_string_lossy(),
            inner.replace('/', "\\")
        )
    }
}

fn zip_parent(archive: &Path, inner: &str) -> Option<String> {
    if inner.is_empty() {
        return archive
            .parent()
            .map(|parent| parent.to_string_lossy().into_owned())
            .filter(|parent| !parent.is_empty());
    }
    match inner.rsplit_once('\\') {
        Some((parent, _)) => Some(join_zip(archive, parent)),
        None => Some(archive.to_string_lossy().into_owned()),
    }
}

fn open_zip(archive: &Path) -> Result<ZipArchive<File>, String> {
    let file = File::open(archive)
        .map_err(|error| format!("{} could not be opened. {error}", name_of(archive)))?;
    ZipArchive::new(file).map_err(|error| {
        format!(
            "{} is not a readable zip archive. {error}",
            name_of(archive)
        )
    })
}

fn zip_has_prefix(archive: &Path, inner: &str) -> bool {
    let Ok(mut zip) = open_zip(archive) else {
        return false;
    };
    let prefix = inner.replace('\\', "/").trim_matches('/').to_string();
    let dir_prefix = format!("{prefix}/");
    for index in 0..zip.len() {
        let Ok(entry) = zip.by_index(index) else {
            continue;
        };
        let Some(name) = entry.enclosed_name() else {
            continue;
        };
        let name = name.to_string_lossy().replace('\\', "/");
        if name == prefix || name.trim_end_matches('/') == prefix || name.starts_with(&dir_prefix) {
            return true;
        }
    }
    false
}

struct ZipChild {
    is_dir: bool,
    bytes: u64,
    has_children: bool,
}

fn list_zip(archive: &Path, inner: &str, dirs_only: bool) -> Result<Listing, String> {
    let mut zip = open_zip(archive)?;
    let prefix = if inner.is_empty() {
        String::new()
    } else {
        format!("{}/", inner.replace('\\', "/").trim_matches('/'))
    };
    let mut children: BTreeMap<String, ZipChild> = BTreeMap::new();
    for index in 0..zip.len() {
        let Ok(entry) = zip.by_index(index) else {
            continue;
        };
        let Some(enclosed) = entry.enclosed_name() else {
            continue;
        };
        let name = enclosed.to_string_lossy().replace('\\', "/");
        if !prefix.is_empty() && !name.starts_with(&prefix) {
            continue;
        }
        let rest = &name[prefix.len()..];
        if rest.is_empty() {
            continue;
        }
        let mut parts = rest.split('/').filter(|part| !part.is_empty());
        let Some(first) = parts.next() else {
            continue;
        };
        if first == "." || first == ".." {
            continue;
        }
        let deeper = parts.next().is_some();
        let explicit_dir = entry.is_dir() || name.ends_with('/');
        if deeper || explicit_dir {
            children
                .entry(first.to_string())
                .and_modify(|child| {
                    child.is_dir = true;
                    child.has_children = child.has_children || deeper;
                })
                .or_insert(ZipChild {
                    is_dir: true,
                    bytes: 0,
                    has_children: deeper,
                });
        } else if !dirs_only {
            children.entry(first.to_string()).or_insert(ZipChild {
                is_dir: false,
                bytes: entry.size(),
                has_children: false,
            });
        }
    }
    let mut out = Vec::with_capacity(children.len());
    for (name, child) in children {
        if dirs_only && !child.is_dir {
            continue;
        }
        let child_inner = if inner.is_empty() {
            name.clone()
        } else {
            format!("{inner}\\{name}")
        };
        out.push(Entry {
            ext: extension(&name, child.is_dir),
            has_children: child.is_dir && child.has_children,
            path: join_zip(archive, &child_inner),
            name,
            is_dir: child.is_dir,
            is_archive: false,
            bytes: if child.is_dir { 0 } else { child.bytes },
            modified: 0,
            created: 0,
            hidden: false,
            readonly: true,
        });
    }
    out.sort_by(|a, b| {
        b.is_dir
            .cmp(&a.is_dir)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    Ok(Listing {
        parent: zip_parent(archive, inner),
        path: join_zip(archive, inner),
        entries: out,
        skipped: 0,
    })
}

/// Pull one zip member out to a temp file so the rest of the app can open or
/// preview it like a normal path. Cached by archive+member so a second look
/// at the same picture does not unpack it again.
pub fn materialize(raw_path: String) -> Result<String, String> {
    let path = PathBuf::from(raw_path.replace('/', "\\"));
    if path.is_file() {
        return Ok(path.to_string_lossy().into_owned());
    }
    let Some((archive, inner)) = split_zip_path(&path.to_string_lossy()) else {
        return Err("That file is no longer available.".into());
    };
    if inner.is_empty() {
        return Ok(archive.to_string_lossy().into_owned());
    }
    let real = materialize_zip_member(&archive, &inner)?;
    Ok(real.to_string_lossy().into_owned())
}

fn materialize_zip_member(archive: &Path, inner: &str) -> Result<PathBuf, String> {
    let inner_norm = inner.replace('\\', "/");
    if inner_norm.split('/').any(|part| part == "..") {
        return Err("That path is not allowed inside the zip.".into());
    }
    let file_name = Path::new(&inner_norm)
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .filter(|name| !name.is_empty())
        .ok_or_else(|| "That zip entry has no file name.".to_string())?;
    let mut hasher = Sha256::new();
    hasher.update(archive.to_string_lossy().as_bytes());
    hasher.update(b"\0");
    hasher.update(inner_norm.as_bytes());
    let digest = hex_digest(&hasher.finalize());
    let dest_dir = std::env::temp_dir().join("wint-zip").join(&digest[..16]);
    let dest = dest_dir.join(&file_name);
    if dest.is_file() {
        return Ok(dest);
    }
    std::fs::create_dir_all(&dest_dir)
        .map_err(|error| format!("A temporary folder could not be created. {error}"))?;
    let mut zip = open_zip(archive)?;
    let mut found = None;
    for index in 0..zip.len() {
        let Ok(entry) = zip.by_index(index) else {
            continue;
        };
        if entry.is_dir() {
            continue;
        }
        let Some(enclosed) = entry.enclosed_name() else {
            continue;
        };
        let name = enclosed.to_string_lossy().replace('\\', "/");
        if name == inner_norm || name.trim_end_matches('/') == inner_norm {
            found = Some(index);
            break;
        }
    }
    let index = found.ok_or_else(|| format!("{file_name} is not in that zip."))?;
    let mut entry = zip
        .by_index(index)
        .map_err(|error| format!("{file_name} could not be read. {error}"))?;
    let mut bytes = Vec::with_capacity(entry.size() as usize);
    entry
        .read_to_end(&mut bytes)
        .map_err(|error| format!("{file_name} could not be read. {error}"))?;
    let mut out = File::create(&dest)
        .map_err(|error| format!("{file_name} could not be unpacked. {error}"))?;
    out.write_all(&bytes)
        .map_err(|error| format!("{file_name} could not be unpacked. {error}"))?;
    Ok(dest)
}

fn hex_digest(bytes: &[u8]) -> String {
    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
}

/// One shallow listing of one folder. `dirs_only` is what the tree asks for:
/// it skips the files entirely, which is the difference between opening a
/// branch and listing a folder of ten thousand files to show none of them.
///
/// A `.zip` file is listed and opened the same way as a folder: the path
/// `archive.zip\inner` is virtual, built from the zip's central directory.
pub fn list(raw_path: String, dirs_only: bool, include_created: bool) -> Result<Listing, String> {
    let path = PathBuf::from(raw_path.replace('/', "\\"));
    if path.is_dir() {
        return list_dir(path, dirs_only, include_created);
    }
    if is_zip_file(&path) {
        return list_zip(&path, "", dirs_only);
    }
    if let Some((archive, inner)) = split_zip_path(&path.to_string_lossy()) {
        return list_zip(&archive, &inner, dirs_only);
    }
    Err("That folder is no longer available.".into())
}

fn list_dir(path: PathBuf, dirs_only: bool, include_created: bool) -> Result<Listing, String> {
    let raw = path.to_string_lossy().into_owned();
    let entries = std::fs::read_dir(&path).map_err(|error| readable(&raw, error))?;
    let mut out = Vec::new();
    let mut skipped = 0u64;
    for entry in entries.flatten() {
        let Ok(meta) = entry.metadata() else {
            skipped += 1;
            continue;
        };
        let name = entry.file_name().to_string_lossy().into_owned();
        if dirs_only && !meta.is_dir() && !is_zip_name(&name) {
            continue;
        }
        out.push(entry_of(name, entry.path(), &meta, include_created));
    }
    // Folders first, then by name. Every other order the front end offers is a
    // re-sort of this list, so the default arrives already correct.
    out.sort_by(|a, b| {
        b.is_dir
            .cmp(&a.is_dir)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    Ok(Listing {
        parent: path
            .parent()
            .map(|parent| parent.to_string_lossy().into_owned())
            .filter(|parent| !parent.is_empty()),
        path: raw,
        entries: out,
        skipped,
    })
}

/// One row of a listing or a search, built from what `read_dir` already
/// returned - on Windows that metadata comes out of the directory scan itself,
/// so no file is opened to make it.
fn entry_of(name: String, child: PathBuf, meta: &std::fs::Metadata, include_created: bool) -> Entry {
    let is_dir = meta.is_dir();
    let is_archive = !is_dir && is_zip_name(&name);
    let (hidden, readonly) = flags(meta);
    Entry {
        ext: if is_archive {
            "zip".into()
        } else {
            extension(&name, is_dir)
        },
        // Never open every child directory while listing its parent. On a
        // network share that turns one click into hundreds of round trips.
        // A folder is expanded lazily; an empty branch simply opens empty.
        has_children: is_dir || is_archive,
        path: child.to_string_lossy().into_owned(),
        name,
        is_dir: is_dir || is_archive,
        is_archive,
        bytes: if is_dir && !is_archive { 0 } else { meta.len() },
        modified: modified_ms(meta),
        created: if include_created {
            meta.created()
                .ok()
                .and_then(|time| time.duration_since(std::time::UNIX_EPOCH).ok())
                .map(|duration| duration.as_millis() as u64)
                .unwrap_or(0)
        } else {
            0
        },
        hidden,
        readonly: readonly || is_archive,
    }
}

/// Past this many matches a search stops and says so. A query that matches
/// more than this is a query that needs another word, and a list this long
/// is already more than anyone reads.
const SEARCH_MAX_MATCHES: usize = 5000;
/// How often a running search hands over what it has, matches or not, so the
/// count of folders read keeps moving even through a stretch with no hits.
const SEARCH_BATCH_MS: u128 = 120;

/// What a finished (or stopped) search reports alongside its last batch.
#[derive(Serialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
pub struct SearchSummary {
    pub folders: u64,
    pub matches: u64,
    /// Folders Windows would not open. Counted, never silently left out.
    pub skipped: u64,
    /// The search stopped at `SEARCH_MAX_MATCHES` rather than at the bottom.
    pub capped: bool,
    pub cancelled: bool,
    pub elapsed_ms: u64,
    pub error: Option<String>,
}

/// A query is words, every one of which must be in the name: `invoice 2024`
/// finds `Invoice March 2024.pdf`. A word with `*` or `?` in it is a wildcard
/// that has to match the whole name instead, so `*.pdf` means what it says.
struct NameQuery {
    words: Vec<String>,
    globs: Vec<Vec<char>>,
}

impl NameQuery {
    fn new(query: &str) -> Self {
        let mut words = Vec::new();
        let mut globs = Vec::new();
        for word in query.split_whitespace().map(str::to_lowercase) {
            if word.contains(['*', '?']) {
                globs.push(word.chars().collect());
            } else {
                words.push(word);
            }
        }
        NameQuery { words, globs }
    }

    fn is_empty(&self) -> bool {
        self.words.is_empty() && self.globs.is_empty()
    }

    fn matches(&self, name: &str) -> bool {
        let lower = name.to_lowercase();
        if !self.words.iter().all(|word| lower.contains(word.as_str())) {
            return false;
        }
        if self.globs.is_empty() {
            return true;
        }
        let chars: Vec<char> = lower.chars().collect();
        self.globs.iter().all(|glob| wildcard(glob, &chars))
    }
}

/// `*` and `?` over a whole name, without backtracking blow-up: the classic
/// two-pointer walk that remembers only the last star.
fn wildcard(pattern: &[char], text: &[char]) -> bool {
    let (mut p, mut t) = (0, 0);
    let mut star: Option<(usize, usize)> = None;
    while t < text.len() {
        if p < pattern.len() && (pattern[p] == '?' || pattern[p] == text[t]) {
            p += 1;
            t += 1;
        } else if p < pattern.len() && pattern[p] == '*' {
            star = Some((p, t));
            p += 1;
        } else if let Some((sp, st)) = star {
            p = sp + 1;
            t = st + 1;
            star = Some((sp, st + 1));
        } else {
            return false;
        }
    }
    pattern[p..].iter().all(|c| *c == '*')
}

/// Every file and folder under `roots` whose name matches `query`.
///
/// Breadth first, so what sits near the top of the tree - usually what is
/// being looked for - is found in the first moments instead of after the walk
/// has been to the bottom of the first deep branch. Matches go out in batches
/// through `on_batch` together with how many folders have been read and which
/// one is being read now, so the window can fill in while the walk continues.
///
/// Links and junctions are listed but never followed: they lead back into the
/// tree (or into another drive) and would turn the walk into a loop. Hidden
/// and system folders are only entered when the window is showing them, which
/// also keeps `.git` and friends out of the walk.
pub fn search(
    roots: Vec<String>,
    query: &str,
    show_hidden: bool,
    include_created: bool,
    stop: &AtomicBool,
    mut on_batch: impl FnMut(Vec<Entry>, u64, &str),
) -> SearchSummary {
    let started = std::time::Instant::now();
    let query = NameQuery::new(query);
    let mut summary = SearchSummary::default();
    if query.is_empty() {
        summary.error = Some("Type part of a name to search for.".into());
        return summary;
    }
    let mut queue: std::collections::VecDeque<PathBuf> = roots
        .iter()
        .map(|root| PathBuf::from(root.replace('/', "\\")))
        .filter(|root| root.is_dir())
        .collect();
    if queue.is_empty() {
        summary.error = Some("That folder is no longer available.".into());
        return summary;
    }
    let mut batch = Vec::new();
    let mut last_sent = std::time::Instant::now();
    'walk: while let Some(dir) = queue.pop_front() {
        if stop.load(Ordering::Relaxed) {
            summary.cancelled = true;
            break;
        }
        let Ok(children) = std::fs::read_dir(&dir) else {
            summary.skipped += 1;
            continue;
        };
        summary.folders += 1;
        for child in children.flatten() {
            let Ok(file_type) = child.file_type() else {
                continue;
            };
            let Ok(meta) = child.metadata() else {
                continue;
            };
            let (hidden, _) = flags(&meta);
            if hidden && !show_hidden {
                continue;
            }
            let path = child.path();
            if file_type.is_dir() && !file_type.is_symlink() {
                queue.push_back(path.clone());
            }
            let name = child.file_name().to_string_lossy().into_owned();
            if query.matches(&name) {
                batch.push(entry_of(name, path, &meta, include_created));
                summary.matches += 1;
                if summary.matches as usize >= SEARCH_MAX_MATCHES {
                    summary.capped = true;
                    break 'walk;
                }
            }
        }
        if last_sent.elapsed().as_millis() >= SEARCH_BATCH_MS {
            on_batch(std::mem::take(&mut batch), summary.folders, &dir.to_string_lossy());
            last_sent = std::time::Instant::now();
        }
    }
    on_batch(batch, summary.folders, "");
    summary.elapsed_ms = started.elapsed().as_millis() as u64;
    summary
}

/// Windows' own words for a failed `read_dir` are "Access is denied. (os error
/// 5)", which tells the user nothing they can act on.
fn readable(path: &str, error: std::io::Error) -> String {
    match error.kind() {
        std::io::ErrorKind::PermissionDenied => {
            format!("Windows would not let this app read {path}.")
        }
        std::io::ErrorKind::NotFound => format!("{path} no longer exists."),
        _ => format!("{path} could not be read. {error}"),
    }
}

/// A thumbnail for one file, as a `data:` URL.
///
/// Prefer Windows' own picture (`IShellItemImageFactory`) so Explorer's cache
/// is reused when it has one. When the shell has nothing yet - common for a
/// file that has never been opened in Explorer - decode the image ourselves
/// and shrink it, rather than telling the user there is no preview of a PNG.
///
/// A data URL rather than a path, for the reason `workspace_read_image` gives:
/// nothing in `src/` can point an `<img>` at a real path without opening the
/// asset protocol to the whole disk, and a thumbnail is small enough to hand
/// over inline.
#[cfg(windows)]
pub fn thumbnail(raw_path: String, size: u32) -> Result<Option<String>, String> {
    // The shell parses this path itself and is stricter than the rest of
    // Windows: a forward slash anywhere in it is rejected outright with "the
    // parameter is incorrect", even though every std::fs call accepts one.
    let normalized = raw_path.replace('/', "\\");
    let path = if let Some((archive, inner)) = split_zip_path(&normalized) {
        if inner.is_empty() {
            return Ok(None);
        }
        materialize_zip_member(&archive, &inner)?
    } else {
        PathBuf::from(normalized)
    };
    if !path.is_file() {
        return Ok(None);
    }
    if let Some(url) = shell_thumbnail(&path, size)? {
        return Ok(Some(url));
    }
    decode_thumbnail(&path, size)
}

/// How many shell thumbnail calls may be in the air across the whole app.
///
/// Each Files window already asks for four at a time, which is the right
/// number for one window and the wrong number for the process: a second Files
/// window, a preview pane and Disk Space bring their own four each, and the
/// shell is one shared thing underneath all of them. Ten at once is what the
/// health log caught wedged in `windows.storage` while a drag was in the air,
/// each one on a blocking-pool thread, none of them coming back.
///
/// Four process-wide keeps the shell busy without letting one browsing session
/// take the thumbnail pipe away from everything else in the app.
#[cfg(windows)]
const SHELL_THUMBNAIL_LIMIT: usize = 4;

/// The permits for the above, as a count and a condvar rather than a semaphore
/// crate: a handful of waiters, held for one call each.
#[cfg(windows)]
fn shell_thumbnail_permits() -> &'static (std::sync::Mutex<usize>, std::sync::Condvar) {
    static PERMITS: std::sync::OnceLock<(std::sync::Mutex<usize>, std::sync::Condvar)> =
        std::sync::OnceLock::new();
    PERMITS.get_or_init(|| (std::sync::Mutex::new(0), std::sync::Condvar::new()))
}

#[cfg(windows)]
struct ShellThumbnailPermit;

#[cfg(windows)]
impl ShellThumbnailPermit {
    fn take() -> Self {
        let (lock, ready) = shell_thumbnail_permits();
        let mut held = lock.lock().unwrap_or_else(|e| e.into_inner());
        while *held >= SHELL_THUMBNAIL_LIMIT {
            held = ready.wait(held).unwrap_or_else(|e| e.into_inner());
        }
        *held += 1;
        Self
    }
}

#[cfg(windows)]
impl Drop for ShellThumbnailPermit {
    fn drop(&mut self) {
        let (lock, ready) = shell_thumbnail_permits();
        let mut held = lock.lock().unwrap_or_else(|e| e.into_inner());
        *held = held.saturating_sub(1);
        ready.notify_one();
    }
}

#[cfg(windows)]
fn shell_thumbnail(path: &Path, size: u32) -> Result<Option<String>, String> {
    use windows::core::PCWSTR;
    use windows::Win32::Foundation::SIZE;
    use windows::Win32::Graphics::Gdi::{
        DeleteObject, GetDC, GetDIBits, GetObjectW, ReleaseDC, BITMAP, BITMAPINFO,
        BITMAPINFOHEADER, DIB_RGB_COLORS,
    };
    use windows::Win32::UI::Shell::{
        IShellItemImageFactory, SHCreateItemFromParsingName, SIIGBF_BIGGERSIZEOK,
        SIIGBF_THUMBNAILONLY,
    };

    let wide: Vec<u16> = path
        .as_os_str()
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();
    // These threads are pooled and shared with everything else that talks to
    // the shell, so the apartment is entered through the guard: it leaves only
    // what it entered. Tearing down an apartment this call did not create
    // takes the reference another caller is still holding, and the crash lands
    // somewhere else entirely.
    let _apartment = crate::com::Apartment::single_threaded();
    // Taken after the apartment and before anything is asked of the shell, and
    // released when this call returns however it returns.
    let _permit = ShellThumbnailPermit::take();
    let result = (|| -> Result<Option<String>, String> {
        // A file the shell will not even name is a file with no thumbnail,
        // not an error worth showing: the row keeps its type icon either way,
        // and one unreadable file must not colour the whole folder red.
        let factory: IShellItemImageFactory =
            match unsafe { SHCreateItemFromParsingName(PCWSTR(wide.as_ptr()), None) } {
                Ok(factory) => factory,
                Err(_) => return Ok(None),
            };
        let wanted = SIZE {
            cx: size as i32,
            cy: size as i32,
        };
        // THUMBNAILONLY: a real extracted picture, never the generic type
        // icon. When the cache is empty the call fails and the decode path
        // below builds one from the file instead.
        let bitmap =
            match unsafe { factory.GetImage(wanted, SIIGBF_THUMBNAILONLY | SIIGBF_BIGGERSIZEOK) } {
                Ok(bitmap) => bitmap,
                Err(_) => return Ok(None),
            };
        let mut info = BITMAP::default();
        let read = unsafe {
            GetObjectW(
                bitmap.into(),
                std::mem::size_of::<BITMAP>() as i32,
                Some(std::ptr::addr_of_mut!(info).cast()),
            )
        };
        if read == 0 || info.bmWidth <= 0 || info.bmHeight <= 0 {
            unsafe {
                let _ = DeleteObject(bitmap.into());
            }
            return Ok(None);
        }
        let (width, height) = (info.bmWidth as u32, info.bmHeight as u32);
        let mut pixels = vec![0u8; (width as usize) * (height as usize) * 4];
        let mut header = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: width as i32,
                // A negative height asks GDI for a top-down buffer, which is
                // the order PNG wants; bottom-up would have to be flipped.
                biHeight: -(height as i32),
                biPlanes: 1,
                biBitCount: 32,
                biCompression: 0,
                ..Default::default()
            },
            ..Default::default()
        };
        let screen = unsafe { GetDC(None) };
        let copied = unsafe {
            GetDIBits(
                screen,
                bitmap,
                0,
                height,
                Some(pixels.as_mut_ptr().cast()),
                std::ptr::addr_of_mut!(header),
                DIB_RGB_COLORS,
            )
        };
        unsafe {
            ReleaseDC(None, screen);
            let _ = DeleteObject(bitmap.into());
        }
        if copied == 0 {
            return Ok(None);
        }
        // GDI hands back BGRA; PNG wants RGBA. A bitmap carrying no alpha
        // channel at all comes back with every alpha byte zero, so that case
        // is read as opaque rather than drawn as an invisible square.
        let blank_alpha = pixels.iter().skip(3).step_by(4).all(|&alpha| alpha == 0);
        for pixel in pixels.chunks_exact_mut(4) {
            pixel.swap(0, 2);
            if blank_alpha {
                pixel[3] = 255;
            }
        }
        rgba_to_data_url(width, height, &pixels)
    })();
    result
}

/// Shrink an image file ourselves when the shell has no thumbnail yet.
/// Soft-fails on anything that is not a plain bitmap format we know: SVG,
/// RAW and HEIC stay as "no preview" rather than taking down the call.
fn decode_thumbnail(path: &Path, size: u32) -> Result<Option<String>, String> {
    let ext = path
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    const KNOWN: &[&str] = &["png", "jpg", "jpeg", "gif", "webp", "bmp", "ico"];
    if !KNOWN.contains(&ext.as_str()) {
        return Ok(None);
    }
    // A 40 megapixel RAW mistaken for a JPEG must not be pulled across the
    // bridge whole. Anything past this is left for a proper viewer.
    const MAX_BYTES: u64 = 40 * 1024 * 1024;
    let Ok(meta) = std::fs::metadata(path) else {
        return Ok(None);
    };
    if meta.len() > MAX_BYTES {
        return Ok(None);
    }
    let Ok(image) = image::open(path) else {
        return Ok(None);
    };
    let edge = size.max(1);
    let thumb = image.thumbnail(edge, edge);
    let rgba = thumb.to_rgba8();
    rgba_to_data_url(rgba.width(), rgba.height(), rgba.as_raw())
}

pub(crate) fn rgba_to_data_url(
    width: u32,
    height: u32,
    pixels: &[u8],
) -> Result<Option<String>, String> {
    let mut png = Vec::new();
    {
        let mut encoder = png::Encoder::new(&mut png, width, height);
        encoder.set_color(png::ColorType::Rgba);
        encoder.set_depth(png::BitDepth::Eight);
        let mut writer = encoder
            .write_header()
            .map_err(|error| format!("The thumbnail could not be encoded. {error}"))?;
        writer
            .write_image_data(pixels)
            .map_err(|error| format!("The thumbnail could not be encoded. {error}"))?;
    }
    Ok(Some(format!(
        "data:image/png;base64,{}",
        crate::workspace::base64(&png)
    )))
}

#[cfg(not(windows))]
pub fn thumbnail(raw_path: String, size: u32) -> Result<Option<String>, String> {
    let normalized = raw_path.replace('/', "\\");
    let path = if let Some((archive, inner)) = split_zip_path(&normalized) {
        if inner.is_empty() {
            return Ok(None);
        }
        materialize_zip_member(&archive, &inner)?
    } else {
        PathBuf::from(normalized)
    };
    if !path.is_file() {
        return Ok(None);
    }
    Ok(decode_thumbnail(&path, size)?)
}

/// The start of a text file for the preview pane.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TextPreview {
    pub text: String,
    /// The file goes on past what was read.
    pub truncated: bool,
    /// It has a text file's name but not a text file's bytes.
    pub binary: bool,
}

/// Enough to fill the pane many times over; a 2 GB log is not read whole to
/// show its first screen.
const TEXT_PREVIEW_MAX: u64 = 128 * 1024;

/// Reads only the head of the file. UTF-8 and UTF-16 are told apart by their
/// byte order mark; without one it is taken as UTF-8, which is what almost
/// every text file written in the last decade is.
pub fn text_preview(raw_path: String) -> Result<TextPreview, String> {
    let normalized = raw_path.replace('/', "\\");
    let path = match split_zip_path(&normalized) {
        Some((_, inner)) if inner.is_empty() => return Err("A zip is not a text file.".into()),
        Some((archive, inner)) => materialize_zip_member(&archive, &inner)?,
        None => PathBuf::from(normalized),
    };
    let file = File::open(&path)
        .map_err(|error| format!("{} could not be opened. {error}", name_of(&path)))?;
    let size = file.metadata().map(|meta| meta.len()).unwrap_or(0);
    let mut bytes = Vec::with_capacity(size.min(TEXT_PREVIEW_MAX) as usize);
    file.take(TEXT_PREVIEW_MAX)
        .read_to_end(&mut bytes)
        .map_err(|error| format!("{} could not be read. {error}", name_of(&path)))?;
    let truncated = size > bytes.len() as u64;
    Ok(decode_text(&bytes, truncated))
}

fn decode_text(bytes: &[u8], truncated: bool) -> TextPreview {
    let utf16 = |rest: &[u8], le: bool| {
        let units: Vec<u16> = rest
            .chunks_exact(2)
            .map(|pair| {
                if le {
                    u16::from_le_bytes([pair[0], pair[1]])
                } else {
                    u16::from_be_bytes([pair[0], pair[1]])
                }
            })
            .collect();
        let mut text = String::from_utf16_lossy(&units);
        // A cut through a surrogate pair leaves one half, which is not text.
        if truncated && text.ends_with('\u{FFFD}') {
            text.pop();
        }
        TextPreview {
            text,
            truncated,
            binary: false,
        }
    };
    if let Some(rest) = bytes.strip_prefix(&[0xFF, 0xFE]) {
        return utf16(rest, true);
    }
    if let Some(rest) = bytes.strip_prefix(&[0xFE, 0xFF]) {
        return utf16(rest, false);
    }
    let body = bytes.strip_prefix(&[0xEF, 0xBB, 0xBF]).unwrap_or(bytes);
    // A NUL byte is the one thing UTF-8 text never holds and binaries always do.
    if body.iter().take(8192).any(|&byte| byte == 0) {
        return TextPreview {
            text: String::new(),
            truncated,
            binary: true,
        };
    }
    // The read may stop halfway through a character; that half is dropped
    // rather than shown as a replacement mark at the end.
    let body = match std::str::from_utf8(body) {
        Err(error) if truncated && error.error_len().is_none() => &body[..error.valid_up_to()],
        _ => body,
    };
    TextPreview {
        text: String::from_utf8_lossy(body).into_owned(),
        truncated,
        binary: false,
    }
}

fn name_of(path: &Path) -> String {
    path.file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_else(|| path.to_string_lossy().into_owned())
}

/// A drive or anything else with no parent is never a delete target, whatever
/// the page asked for: This PC shows drives as rows, and a Shift+Delete on one
/// would otherwise have been a `remove_dir_all` of the whole drive.
fn refuse_roots(paths: &[String]) -> Result<(), String> {
    match paths
        .iter()
        .find(|path| Path::new(path.trim()).parent().is_none())
    {
        Some(path) => Err(format!("{path} is a whole drive and cannot be deleted.")),
        None => Ok(()),
    }
}

fn delete_outright(paths: &[&String]) -> Result<(), String> {
    for path in paths {
        let item = Path::new(path.as_str());
        let outcome = if item.is_dir() {
            std::fs::remove_dir_all(item)
        } else {
            std::fs::remove_file(item)
        };
        outcome.map_err(|error| format!("{} could not be deleted. {error}", name_of(item)))?;
    }
    Ok(())
}

/// Deletes files and folders, either to the Recycle Bin or for good.
///
/// The Recycle Bin is not something this app can imitate with `std::fs`: only
/// the shell writes the record that lets Windows put a file back afterwards.
/// So the two answers are genuinely different calls, and `recycle` picks one.
#[cfg(windows)]
pub fn delete(paths: Vec<String>, recycle: bool) -> Result<(), String> {
    use windows::core::PCWSTR;
    use windows::Win32::UI::Shell::{
        SHFileOperationW, FOF_ALLOWUNDO, FOF_NOCONFIRMATION, FOF_NOERRORUI, FOF_SILENT, FO_DELETE,
        SHFILEOPSTRUCTW,
    };

    refuse_roots(&paths)?;
    if let Some(path) = paths.iter().find(|path| inside_zip(path)) {
        return Err(format!(
            "{} is inside a zip — delete the archive itself, not the files in it.",
            name_of(Path::new(path.as_str()))
        ));
    }
    let targets: Vec<&String> = paths
        .iter()
        .filter(|path| Path::new(path.as_str()).exists())
        .collect();
    if targets.is_empty() {
        return Ok(());
    }
    // Deleting for good tries `std::fs` first, whose errors say what went
    // wrong in words. It stops dead at a read-only file, though, which the
    // shell does not, so whatever it could not take goes to the shell next -
    // the same call as the Recycle Bin, without FOF_ALLOWUNDO.
    let mut first_error = None;
    if !recycle {
        match delete_outright(&targets) {
            Ok(()) => return Ok(()),
            Err(error) => first_error = Some(error),
        }
    }
    let targets: Vec<&String> = targets
        .into_iter()
        .filter(|path| Path::new(path.as_str()).exists())
        .collect();
    if targets.is_empty() {
        return Ok(());
    }
    // SHFileOperation takes the whole list in one double-null-terminated
    // buffer, so one answer covers one trip to the Recycle Bin.
    let mut from: Vec<u16> = Vec::new();
    for path in &targets {
        from.extend(std::ffi::OsStr::new(path.as_str()).encode_wide());
        from.push(0);
    }
    from.push(0);
    // FOF_ALLOWUNDO is the Recycle Bin: without it the shell deletes outright.
    let mut flags = FOF_NOCONFIRMATION | FOF_SILENT | FOF_NOERRORUI;
    if recycle {
        flags |= FOF_ALLOWUNDO;
    }
    let mut op = SHFILEOPSTRUCTW {
        wFunc: FO_DELETE,
        pFrom: PCWSTR(from.as_ptr()),
        fFlags: flags.0 as u16,
        ..Default::default()
    };
    let code = unsafe { SHFileOperationW(std::ptr::addr_of_mut!(op)) };
    if code != 0 {
        if let Some(error) = first_error {
            return Err(error);
        }
        return Err(format!(
            "Windows would not move {} to the Recycle Bin (error {code}).",
            if targets.len() == 1 {
                name_of(Path::new(targets[0].as_str()))
            } else {
                format!("{} items", targets.len())
            }
        ));
    }
    if op.fAnyOperationsAborted.as_bool() {
        return Err("The delete was stopped before it finished.".into());
    }
    // Success from the shell is not proof: with error UI turned off it can
    // answer 0 having moved only part of a folder whose files were still open.
    // A caller that retries needs to hear that, not a quiet "done".
    if let Some(left) = targets.iter().find(|path| Path::new(path.as_str()).exists()) {
        return Err(first_error.unwrap_or_else(|| {
            format!(
                "{} is still there — something may still have it open.",
                name_of(Path::new(left.as_str()))
            )
        }));
    }
    Ok(())
}

#[cfg(not(windows))]
pub fn delete(paths: Vec<String>, _recycle: bool) -> Result<(), String> {
    refuse_roots(&paths)?;
    if let Some(path) = paths.iter().find(|path| inside_zip(path)) {
        return Err(format!(
            "{} is inside a zip — delete the archive itself, not the files in it.",
            name_of(Path::new(path.as_str()))
        ));
    }
    let targets: Vec<&String> = paths
        .iter()
        .filter(|path| Path::new(path.as_str()).exists())
        .collect();
    delete_outright(&targets)
}

/// One thing to delete, and whether it goes to the Recycle Bin.
#[derive(serde::Deserialize, Clone)]
pub struct DeleteItem {
    pub path: String,
    pub recycle: bool,
}

/// How far a delete has got, sent to the page while it runs.
#[derive(Serialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
pub struct DeleteProgress {
    /// `counting` while a folder is being walked, `deleting` after.
    pub phase: &'static str,
    /// Which of the items asked for is being worked on.
    pub item: usize,
    pub files_done: u64,
    pub files_total: u64,
    pub bytes_done: u64,
    pub bytes_total: u64,
    /// The file being deleted, or the folder being counted.
    pub current: String,
}

/// What became of one item: no error when it is gone.
#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct DeleteResult {
    pub path: String,
    pub error: Option<String>,
    /// Windows refused for lack of rights: run again as administrator, it
    /// would likely go.
    pub needs_admin: bool,
}

/// A link or junction is deleted as itself, never walked into: what it
/// points at belongs somewhere else.
fn is_link(meta: &std::fs::Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x400;
        meta.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0 || meta.file_type().is_symlink()
    }
    #[cfg(not(windows))]
    {
        meta.file_type().is_symlink()
    }
}

/// Removes one file, or one link as itself. A read-only file is made
/// writable and tried again, which is what Explorer's delete does too.
#[allow(clippy::permissions_set_readonly_false)]
fn remove_leaf(path: &Path, meta: &std::fs::Metadata) -> std::io::Result<()> {
    let remove = || {
        if meta.is_dir() {
            std::fs::remove_dir(path)
        } else {
            std::fs::remove_file(path)
        }
    };
    match remove() {
        Err(error)
            if error.kind() == std::io::ErrorKind::PermissionDenied
                && meta.permissions().readonly() =>
        {
            let mut permissions = meta.permissions();
            permissions.set_readonly(false);
            std::fs::set_permissions(path, permissions)?;
            remove()
        }
        other => other,
    }
}

/// Deletes `items` one at a time and says how it is going.
///
/// A permanent delete walks each folder itself - counting first, so there is
/// a total to report against - and then deletes file by file, which is what
/// lets the page show `1,240 / 3,910 files` and the file under way. A file
/// that will not go is noted and the rest carry on; whatever is left at the
/// end is handed to the shell once, as Explorer's own Shift+Delete would.
///
/// The Recycle Bin is a single shell call per item: Windows moves a folder
/// there whole and says nothing from inside it.
///
/// Answers what became of each item, and whether the run was stopped.
pub fn delete_with_progress(
    items: Vec<DeleteItem>,
    stop: &AtomicBool,
    mut report: impl FnMut(&DeleteProgress),
) -> (Vec<DeleteResult>, bool) {
    const EVERY: std::time::Duration = std::time::Duration::from_millis(120);
    let stopped = || stop.load(Ordering::Relaxed);
    let mut results = Vec::with_capacity(items.len());
    let mut last;

    for (index, item) in items.into_iter().enumerate() {
        if stopped() {
            results.push(DeleteResult {
                path: item.path,
                error: Some("Stopped before it started.".into()),
                needs_admin: false,
            });
            continue;
        }
        let mut progress = DeleteProgress {
            phase: "deleting",
            item: index,
            ..Default::default()
        };
        report(&progress);
        last = std::time::Instant::now();

        if item.recycle {
            let error = delete(vec![item.path.clone()], true).err();
            results.push(DeleteResult {
                path: item.path,
                error,
                needs_admin: false,
            });
            continue;
        }
        let one = std::slice::from_ref(&item.path);
        if let Err(error) = refuse_roots(one).and_then(|()| refuse_zip(one, "deleted")) {
            results.push(DeleteResult {
                path: item.path,
                error: Some(error),
                needs_admin: false,
            });
            continue;
        }
        let root = PathBuf::from(&item.path);
        let Ok(root_meta) = std::fs::symlink_metadata(&root) else {
            // Already gone is what was asked for.
            results.push(DeleteResult {
                path: item.path,
                error: None,
                needs_admin: false,
            });
            continue;
        };

        // Count. Files and links go in `leaves`; folders go in `dirs` in the
        // order they are met, so walking `dirs` backwards empties the deepest
        // first.
        let mut leaves: Vec<(PathBuf, std::fs::Metadata)> = Vec::new();
        let mut dirs: Vec<PathBuf> = Vec::new();
        let mut stack = Vec::new();
        if root_meta.is_dir() && !is_link(&root_meta) {
            stack.push(root.clone());
        } else {
            progress.files_total = 1;
            progress.bytes_total = root_meta.len();
            leaves.push((root.clone(), root_meta));
        }
        progress.phase = "counting";
        while let Some(dir) = stack.pop() {
            if stopped() {
                break;
            }
            if last.elapsed() >= EVERY {
                progress.current = dir.to_string_lossy().into_owned();
                report(&progress);
                last = std::time::Instant::now();
            }
            if let Ok(read) = std::fs::read_dir(&dir) {
                for entry in read.flatten() {
                    let Ok(meta) = entry.metadata() else { continue };
                    if meta.is_dir() && !is_link(&meta) {
                        stack.push(entry.path());
                    } else {
                        progress.files_total += 1;
                        if !meta.is_dir() {
                            progress.bytes_total += meta.len();
                        }
                        leaves.push((entry.path(), meta));
                    }
                }
            }
            dirs.push(dir);
        }

        // Delete, file by file.
        progress.phase = "deleting";
        progress.current.clear();
        report(&progress);
        let mut first_error: Option<String> = None;
        let mut denied = false;
        for (path, meta) in &leaves {
            if stopped() {
                break;
            }
            if last.elapsed() >= EVERY {
                progress.current = path.to_string_lossy().into_owned();
                report(&progress);
                last = std::time::Instant::now();
            }
            match remove_leaf(path, meta) {
                Ok(()) => {
                    progress.files_done += 1;
                    if !meta.is_dir() {
                        progress.bytes_done += meta.len();
                    }
                }
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                    progress.files_done += 1
                }
                Err(error) => {
                    denied |= error.kind() == std::io::ErrorKind::PermissionDenied;
                    if first_error.is_none() {
                        first_error = Some(not_deleted(&path.to_string_lossy(), error));
                    }
                }
            }
        }
        for dir in dirs.iter().rev() {
            let _ = std::fs::remove_dir(dir);
        }
        progress.current.clear();
        report(&progress);
        if stopped() && root.exists() {
            results.push(DeleteResult {
                path: item.path,
                error: Some(format!(
                    "Stopped after {} of {} files.",
                    progress.files_done, progress.files_total
                )),
                needs_admin: false,
            });
            continue;
        }
        // Whatever would not go one at a time gets one try from the shell,
        // which knows tricks `std::fs` does not. If that fails too, the error
        // worth reading is the first one met, which names the file.
        let error = if root.exists() {
            delete(vec![item.path.clone()], false)
                .err()
                .map(|shell| first_error.clone().unwrap_or(shell))
        } else {
            None
        };
        results.push(DeleteResult {
            path: item.path,
            needs_admin: denied && error.is_some(),
            error,
        });
    }
    (results, stopped())
}

/// Why one file would not go, in words that say what to do about it.
fn not_deleted(path: &str, error: std::io::Error) -> String {
    match error.kind() {
        std::io::ErrorKind::PermissionDenied => format!(
            "Windows would not let WinT delete {path}. It needs administrator rights, or a program has it open."
        ),
        _ => format!("{path} could not be deleted. {error}"),
    }
}

/// Deletes `path` and everything in it as an administrator, through one UAC
/// prompt. WinT itself never runs elevated; a hidden PowerShell does this one
/// job and exits. Files a running program holds open stay, and say so.
#[cfg(windows)]
pub fn delete_elevated(path: &str) -> Result<(), String> {
    use windows::core::{w, HSTRING, PCWSTR};
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Threading::{WaitForSingleObject, INFINITE};
    use windows::Win32::UI::Shell::{ShellExecuteExW, SEE_MASK_NOCLOSEPROCESS, SHELLEXECUTEINFOW};
    use windows::Win32::UI::WindowsAndMessaging::SW_HIDE;

    let one = [path.to_string()];
    refuse_roots(&one)?;
    refuse_zip(&one, "deleted")?;
    if std::fs::symlink_metadata(path).is_err() {
        return Ok(());
    }
    // Single quotes make PowerShell take the path literally; a quote inside
    // it is doubled.
    let literal = path.replace('\'', "''");
    let params = HSTRING::from(format!(
        "-NoProfile -NonInteractive -ExecutionPolicy Bypass -Command \"Remove-Item -LiteralPath '{literal}' -Recurse -Force -ErrorAction SilentlyContinue\""
    ));
    let _apartment = crate::com::Apartment::single_threaded();
    let mut info = SHELLEXECUTEINFOW {
        cbSize: std::mem::size_of::<SHELLEXECUTEINFOW>() as u32,
        fMask: SEE_MASK_NOCLOSEPROCESS,
        lpVerb: w!("runas"),
        lpFile: w!("powershell.exe"),
        lpParameters: PCWSTR(params.as_ptr()),
        nShow: SW_HIDE.0,
        ..Default::default()
    };
    unsafe {
        ShellExecuteExW(&mut info).map_err(|_| "The administrator prompt was dismissed. Nothing more was deleted.".to_string())?;
        if info.hProcess.is_invalid() {
            return Err("Windows did not start the delete as administrator.".into());
        }
        WaitForSingleObject(info.hProcess, INFINITE);
        let _ = CloseHandle(info.hProcess);
    }
    if std::fs::symlink_metadata(path).is_ok() {
        return Err(format!(
            "Some of {path} is still there as administrator too. A running program or service most likely has those files open; stop it and try again."
        ));
    }
    Ok(())
}

#[cfg(not(windows))]
pub fn delete_elevated(_path: &str) -> Result<(), String> {
    Err("Deleting as administrator needs Windows.".into())
}

fn refuse_zip(paths: &[String], what: &str) -> Result<(), String> {
    match paths.iter().find(|path| inside_zip(path)) {
        Some(path) => Err(format!(
            "{} is inside a zip — files in an archive cannot be {what} here.",
            name_of(Path::new(path.as_str()))
        )),
        None => Ok(()),
    }
}

/// Renames one file or folder in place and returns its new path. A new name
/// is a name, not a path: anything that would move the item elsewhere is
/// refused instead of quietly obeyed.
pub fn rename(path: String, new_name: String) -> Result<String, String> {
    refuse_zip(std::slice::from_ref(&path), "renamed")?;
    let name = new_name.trim().trim_end_matches(['.', ' ']);
    if name.is_empty() || name == "." || name == ".." {
        return Err("A name cannot be empty.".into());
    }
    if let Some(bad) = name
        .chars()
        .find(|c| "\\/:*?\"<>|".contains(*c) || c.is_control())
    {
        return Err(format!("A name cannot contain {bad}"));
    }
    let from = PathBuf::from(&path);
    let parent = from
        .parent()
        .ok_or("The top of a drive cannot be renamed.")?;
    let to = parent.join(name);
    // A change of case only is the same item to Windows, so it must not be
    // mistaken for a clash with itself.
    let same_item = to
        .to_string_lossy()
        .eq_ignore_ascii_case(&from.to_string_lossy());
    if to.exists() && !same_item {
        return Err(format!("{name} already exists here."));
    }
    std::fs::rename(&from, &to).map_err(|error| readable(&path, error))?;
    Ok(to.to_string_lossy().into_owned())
}

/// Explorer-style batch rename. The first selected item takes `base`; later
/// items take `base (2)`, `base (3)` and so on. File extensions are preserved.
/// Every destination is checked before the first rename so a clash cannot
/// leave half of the selection renamed.
pub fn rename_many(paths: Vec<String>, base: String) -> Result<Vec<String>, String> {
    refuse_zip(&paths, "renamed")?;
    if paths.len() < 2 {
        return Err("Select at least two items for a batch rename.".into());
    }
    let stem = base.trim().trim_end_matches(['.', ' ']);
    if stem.is_empty() || stem == "." || stem == ".." {
        return Err("A name cannot be empty.".into());
    }
    if let Some(bad) = stem
        .chars()
        .find(|c| "\\/:*?\"<>|".contains(*c) || c.is_control())
    {
        return Err(format!("A name cannot contain {bad}"));
    }
    let mut moves = Vec::with_capacity(paths.len());
    for (index, raw) in paths.iter().enumerate() {
        let from = PathBuf::from(raw);
        let parent = from
            .parent()
            .ok_or("The top of a drive cannot be renamed.")?;
        let suffix = if index == 0 {
            String::new()
        } else {
            format!(" ({})", index + 1)
        };
        let extension = if from.is_file() {
            from.extension()
                .map(|value| format!(".{}", value.to_string_lossy()))
                .unwrap_or_default()
        } else {
            String::new()
        };
        let to = parent.join(format!("{stem}{suffix}{extension}"));
        let belongs_to_batch = paths.iter().any(|candidate| {
            Path::new(candidate)
                .to_string_lossy()
                .eq_ignore_ascii_case(&to.to_string_lossy())
        });
        if to.exists() && !belongs_to_batch {
            return Err(format!("{} already exists here.", name_of(&to)));
        }
        moves.push((from, to));
    }
    // First move to unique temporary names so swaps and case-only changes are
    // safe. If a final move fails, make a best effort to restore every source.
    let nonce = format!(
        "wint-rename-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos()
    );
    let staged: Vec<(PathBuf, PathBuf, PathBuf)> = moves
        .into_iter()
        .enumerate()
        .map(|(index, (from, to))| {
            let temp = from
                .parent()
                .unwrap_or_else(|| Path::new("."))
                .join(format!(".{nonce}-{index}.tmp"));
            (from, temp, to)
        })
        .collect();
    for (index, (from, temp, _)) in staged.iter().enumerate() {
        if let Err(error) = std::fs::rename(from, temp) {
            for (restore, staged_path, _) in staged[..index].iter().rev() {
                let _ = std::fs::rename(staged_path, restore);
            }
            return Err(format!("{} could not be renamed. {error}", name_of(from)));
        }
    }
    for (_, temp, to) in &staged {
        if let Err(error) = std::fs::rename(temp, to) {
            for (from, staged_path, final_path) in staged.iter() {
                if staged_path.exists() {
                    let _ = std::fs::rename(staged_path, from);
                } else if final_path.exists() {
                    let _ = std::fs::rename(final_path, from);
                }
            }
            return Err(format!("{} could not be renamed. {error}", name_of(to)));
        }
    }
    Ok(staged
        .into_iter()
        .map(|(_, _, to)| to.to_string_lossy().into_owned())
        .collect())
}

/// Makes "New folder" - or "New folder (2)" and so on when that is taken -
/// and returns its path so the list can put it straight into rename.
pub fn new_folder(dir: String) -> Result<String, String> {
    refuse_zip(std::slice::from_ref(&dir), "changed")?;
    let base = PathBuf::from(&dir);
    for n in 1..1000 {
        let name = if n == 1 {
            "New folder".to_string()
        } else {
            format!("New folder ({n})")
        };
        let path = base.join(name);
        if path.exists() {
            continue;
        }
        std::fs::create_dir(&path).map_err(|error| readable(&dir, error))?;
        return Ok(path.to_string_lossy().into_owned());
    }
    Err("Could not find a free name for a new folder.".into())
}

/// Copies or moves items into a folder through the shell, which is what gives
/// the familiar progress window, the "replace or skip" question and Ctrl+Z in
/// Windows Explorer afterwards. Copying into the folder the items already sit
/// in makes "- Copy" duplicates, the way Explorer does.
#[cfg(windows)]
pub fn transfer(paths: Vec<String>, dest: String, copy: bool) -> Result<(), String> {
    use windows::core::PCWSTR;
    use windows::Win32::UI::Shell::{
        SHFileOperationW, FOF_ALLOWUNDO, FOF_NOCONFIRMMKDIR, FOF_RENAMEONCOLLISION, FO_COPY,
        FO_MOVE, SHFILEOPSTRUCTW,
    };

    refuse_zip(&paths, if copy { "copied" } else { "moved" })?;
    refuse_zip(std::slice::from_ref(&dest), "changed")?;
    let dest_dir = PathBuf::from(&dest);
    if !dest_dir.is_dir() {
        return Err(format!("{} is not a folder.", name_of(&dest_dir)));
    }
    let same = |a: &Path, b: &Path| {
        a.to_string_lossy()
            .eq_ignore_ascii_case(&b.to_string_lossy())
    };
    let sources: Vec<&String> = paths
        .iter()
        .filter(|path| {
            let item = Path::new(path.as_str());
            // Moving an item to where it already is, or a folder into itself,
            // is nothing to do rather than an error to show.
            let already_there = item.parent().is_some_and(|parent| same(parent, &dest_dir));
            item.exists() && !dest_dir.starts_with(item) && (copy || !already_there)
        })
        .collect();
    if sources.is_empty() {
        return Ok(());
    }
    let into_own_folder = sources.iter().any(|path| {
        Path::new(path.as_str())
            .parent()
            .is_some_and(|parent| same(parent, &dest_dir))
    });
    let wide = |items: &[&String]| {
        let mut buffer: Vec<u16> = Vec::new();
        for item in items {
            buffer.extend(std::ffi::OsStr::new(item.as_str()).encode_wide());
            buffer.push(0);
        }
        buffer.push(0);
        buffer
    };
    let from = wide(&sources);
    let to = wide(&[&dest]);
    let mut flags = FOF_ALLOWUNDO | FOF_NOCONFIRMMKDIR;
    if into_own_folder {
        flags |= FOF_RENAMEONCOLLISION;
    }
    let mut op = SHFILEOPSTRUCTW {
        wFunc: if copy { FO_COPY } else { FO_MOVE },
        pFrom: PCWSTR(from.as_ptr()),
        pTo: PCWSTR(to.as_ptr()),
        fFlags: flags.0 as u16,
        ..Default::default()
    };
    let code = unsafe { SHFileOperationW(std::ptr::addr_of_mut!(op)) };
    if code != 0 && !op.fAnyOperationsAborted.as_bool() {
        return Err(format!(
            "Windows could not {} the items (error {code}).",
            if copy { "copy" } else { "move" }
        ));
    }
    Ok(())
}

#[cfg(not(windows))]
pub fn transfer(_paths: Vec<String>, _dest: String, _copy: bool) -> Result<(), String> {
    Err("Copying and moving is only available on Windows.".into())
}

#[derive(Serialize)]
pub struct Clip {
    pub paths: Vec<String>,
    pub cut: bool,
}

#[cfg(windows)]
fn preferred_effect_format() -> u32 {
    use windows::core::w;
    unsafe {
        windows::Win32::System::DataExchange::RegisterClipboardFormatW(w!("Preferred DropEffect"))
    }
}

/// The Windows clipboard, opened with a few retries: another program holding
/// it for a moment is normal, not a failure.
#[cfg(windows)]
fn with_clipboard<T>(work: impl FnOnce() -> Result<T, String>) -> Result<T, String> {
    use windows::Win32::System::DataExchange::{CloseClipboard, OpenClipboard};
    let mut opened = false;
    for _ in 0..10 {
        if unsafe { OpenClipboard(None) }.is_ok() {
            opened = true;
            break;
        }
        std::thread::sleep(std::time::Duration::from_millis(20));
    }
    if !opened {
        return Err("Another program is holding the clipboard.".into());
    }
    let result = work();
    let _ = unsafe { CloseClipboard() };
    result
}

/// Puts plain text on the Windows clipboard.
///
/// The webview has a clipboard of its own, and it is the right one to use
/// when it works. It frequently does not: `navigator.clipboard` needs a
/// secure context and refuses outright, with NotAllowedError, whenever the
/// document is not focused — which is the ordinary condition of a page hosted
/// inside another window. The old `execCommand` path is refused in the same
/// circumstances. Neither failure is recoverable from inside the page, so
/// there has to be a way out through the process that owns the window.
#[cfg(windows)]
pub fn clipboard_set_text(text: &str) -> Result<(), String> {
    use windows::Win32::Foundation::HANDLE;
    use windows::Win32::System::DataExchange::{EmptyClipboard, SetClipboardData};
    use windows::Win32::System::Memory::{GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE};

    // UTF-16 with a terminator, which is what CF_UNICODETEXT is.
    let wide: Vec<u16> = std::ffi::OsStr::new(text)
        .encode_wide()
        .chain([0])
        .collect();
    let bytes = std::mem::size_of_val(wide.as_slice());
    // SAFETY: the handle is allocated movable and filled exactly to its own
    // size; ownership passes to the clipboard on a successful SetClipboardData
    // and it is not touched afterwards.
    let handle = unsafe {
        let handle = GlobalAlloc(GMEM_MOVEABLE, bytes).map_err(|e| e.to_string())?;
        let target = GlobalLock(handle) as *mut u8;
        std::ptr::copy_nonoverlapping(wide.as_ptr().cast::<u8>(), target, bytes);
        let _ = GlobalUnlock(handle);
        handle
    };
    with_clipboard(|| unsafe {
        EmptyClipboard().map_err(|e| e.to_string())?;
        // CF_UNICODETEXT
        SetClipboardData(13, Some(HANDLE(handle.0))).map_err(|e| e.to_string())?;
        Ok(())
    })
}

#[cfg(not(windows))]
pub fn clipboard_set_text(_text: &str) -> Result<(), String> {
    Err("The clipboard is only available on Windows.".into())
}

/// Puts files on the Windows clipboard the way Explorer does - a file list
/// plus "cut" or "copy" - so they paste into Explorer, another Files window or
/// anything else that takes files.
#[cfg(windows)]
pub fn clipboard_set(paths: Vec<String>, cut: bool) -> Result<(), String> {
    use windows::Win32::Foundation::{HANDLE, HGLOBAL};
    use windows::Win32::System::DataExchange::{EmptyClipboard, SetClipboardData};
    use windows::Win32::System::Memory::{GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE};
    use windows::Win32::UI::Shell::DROPFILES;

    refuse_zip(&paths, if cut { "cut" } else { "copied" })?;
    let global = |bytes: &[u8]| -> Result<HGLOBAL, String> {
        unsafe {
            let handle = GlobalAlloc(GMEM_MOVEABLE, bytes.len()).map_err(|e| e.to_string())?;
            let target = GlobalLock(handle) as *mut u8;
            std::ptr::copy_nonoverlapping(bytes.as_ptr(), target, bytes.len());
            let _ = GlobalUnlock(handle);
            Ok(handle)
        }
    };
    let header = std::mem::size_of::<DROPFILES>();
    let mut drop = vec![0u8; header];
    drop[0..4].copy_from_slice(&(header as u32).to_le_bytes());
    // fWide is the last field of the header.
    drop[header - 4..header].copy_from_slice(&1u32.to_le_bytes());
    for path in &paths {
        for unit in std::ffi::OsStr::new(path.as_str()).encode_wide().chain([0]) {
            drop.extend(unit.to_le_bytes());
        }
    }
    drop.extend([0, 0]);
    let effect: u32 = if cut { 2 } else { 1 };
    let files = global(&drop)?;
    let mode = global(&effect.to_le_bytes())?;
    with_clipboard(|| unsafe {
        EmptyClipboard().map_err(|e| e.to_string())?;
        // CF_HDROP
        SetClipboardData(15, Some(HANDLE(files.0))).map_err(|e| e.to_string())?;
        SetClipboardData(preferred_effect_format(), Some(HANDLE(mode.0)))
            .map_err(|e| e.to_string())?;
        Ok(())
    })
}

/// The files on the Windows clipboard, if it holds any - whoever put them there.
#[cfg(windows)]
pub fn clipboard_get() -> Result<Option<Clip>, String> {
    use windows::Win32::Foundation::HGLOBAL;
    use windows::Win32::System::DataExchange::GetClipboardData;
    use windows::Win32::System::Memory::{GlobalLock, GlobalUnlock};
    use windows::Win32::UI::Shell::{DragQueryFileW, HDROP};

    with_clipboard(|| unsafe {
        let Ok(handle) = GetClipboardData(15) else {
            return Ok(None);
        };
        let drop = HDROP(handle.0);
        let count = DragQueryFileW(drop, u32::MAX, None);
        let mut paths = Vec::new();
        for index in 0..count {
            let len = DragQueryFileW(drop, index, None) as usize;
            let mut buffer = vec![0u16; len + 1];
            DragQueryFileW(drop, index, Some(&mut buffer));
            paths.push(String::from_utf16_lossy(&buffer[..len]));
        }
        let cut = match GetClipboardData(preferred_effect_format()) {
            Ok(mode) => {
                let global = HGLOBAL(mode.0);
                let data = GlobalLock(global) as *const u32;
                let value = if data.is_null() {
                    1
                } else {
                    data.read_unaligned()
                };
                let _ = GlobalUnlock(global);
                value & 2 != 0
            }
            Err(_) => false,
        };
        Ok((!paths.is_empty()).then_some(Clip { paths, cut }))
    })
}

#[cfg(not(windows))]
pub fn clipboard_set(_paths: Vec<String>, _cut: bool) -> Result<(), String> {
    Err("The file clipboard is only available on Windows.".into())
}

#[cfg(not(windows))]
pub fn clipboard_get() -> Result<Option<Clip>, String> {
    Ok(None)
}

/// Everything a drag needs that can be built away from the window's thread.
///
/// A PIDL is plain process heap, not a COM interface: making one parses the
/// path through the shell namespace, which is the part that touches the disk,
/// and moving one between threads costs nothing. The shell item array and the
/// data object are apartment-bound and cannot be handed anywhere, so they stay
/// on the window's thread where `DoDragDrop` needs them.
#[cfg(windows)]
pub struct DragItems {
    pidls: Vec<*const windows::Win32::UI::Shell::Common::ITEMIDLIST>,
}

// The only thing in here is a list of pointers into this process's own heap,
// owned by nothing else and freed by this type alone.
#[cfg(windows)]
unsafe impl Send for DragItems {}

#[cfg(windows)]
impl Drop for DragItems {
    fn drop(&mut self) {
        for pidl in self.pidls.drain(..) {
            unsafe { windows::Win32::UI::Shell::ILFree(Some(pidl)) };
        }
    }
}

/// The half of a drag that must not run on the window's thread: refusing what
/// cannot be dragged, making sure the drive is still there, and turning the
/// paths into shell items.
#[cfg(windows)]
pub fn drag_prepare(paths: &[String]) -> Result<DragItems, String> {
    use windows::core::PCWSTR;
    use windows::Win32::UI::Shell::ILCreateFromPathW;

    refuse_zip(paths, "dragged out")?;
    // A drag off a volume that has stopped answering does not fail, it blocks,
    // on the one thread that draws the window. See `crate::volume`.
    crate::volume::all_answer(paths)
        .map_err(|why| format!("{why} Dragging from it would freeze the window."))?;
    // ILCreateFromPathW goes through the shell namespace, so this thread needs
    // an apartment of its own.
    let _apartment = crate::com::Apartment::single_threaded();
    let mut items = DragItems { pidls: Vec::new() };
    for path in paths {
        let wide: Vec<u16> = std::ffi::OsStr::new(path.as_str())
            .encode_wide()
            .chain([0])
            .collect();
        let pidl = unsafe { ILCreateFromPathW(PCWSTR(wide.as_ptr())) };
        if !pidl.is_null() {
            items.pidls.push(pidl);
        }
    }
    if items.pidls.is_empty() {
        // Windows could not turn a single one of these into an item it knows.
        // Saying which one it choked on is the difference between a bug report
        // and a guess.
        return Err(format!(
            "Windows does not recognise any of the {} item(s) asked for. First: {:?}",
            paths.len(),
            paths
                .first()
                .map(String::as_str)
                .unwrap_or("<the list was empty>")
        ));
    }
    Ok(items)
}

/// Hands files to Windows as a real drag, so they can be dropped on Windows
/// Explorer, the desktop, another Files window or any program that takes
/// files. Returns once the drop lands. Takes what `drag_prepare` built,
/// because everything in here that could have touched the disk already has.
///
/// **Must run on the window's own thread — the one the mouse button is held
/// on.** This was once moved to a thread of its own to stop a slow drop target
/// holding the window, on the reasoning that `DoDragDrop` takes its own
/// capture and pumps its own messages so it does not care where it runs. It
/// cares. `DoDragDrop`'s modal loop reads the key state from the calling
/// thread's input queue, and a thread that was spawned for the drag has an
/// input queue that never saw the button go down. `QueryContinueDrag` is
/// therefore handed a key state with no `MK_LBUTTON` in it on the very first
/// callback, answers `DRAGDROP_S_DROP` — the button is up, so the drag is
/// over — and the whole thing ends before it starts. Nothing picks up, no
/// cursor changes, and no error is returned, because as far as Windows is
/// concerned the drag ran and completed.
///
/// A drag does block this thread for as long as the drop target takes. That is
/// what `DoDragDrop` is, and Explorer does the same thing: the loop pumps its
/// own messages throughout — but it is running inside the event loop's own
/// callback, so nothing else the window needs gets a turn while it lasts. A
/// drop target that blocks on a drive which has stopped answering therefore
/// takes the window down with it, which is what `drag_prepare` and
/// `cancel_drag` are for: the first keeps a dead volume out of the drag, the
/// second ends one that is already in the air.
#[cfg(windows)]
pub fn drag_run(items: DragItems, copy_only: bool) -> Result<&'static str, String> {
    use windows::core::{implement, BOOL, HRESULT};
    use windows::Win32::Foundation::{
        DRAGDROP_S_CANCEL, DRAGDROP_S_DROP, DRAGDROP_S_USEDEFAULTCURSORS, RPC_E_CHANGED_MODE, S_OK,
    };
    use windows::Win32::System::Com::IDataObject;
    use windows::Win32::System::Ole::{
        DoDragDrop, IDropSource, IDropSource_Impl, OleInitialize, DROPEFFECT, DROPEFFECT_COPY,
        DROPEFFECT_MOVE, DROPEFFECT_NONE,
    };
    use windows::Win32::System::SystemServices::{MK_LBUTTON, MODIFIERKEYS_FLAGS};
    use windows::Win32::UI::Shell::{BHID_DataObject, SHCreateShellItemArrayFromIDLists};

    #[implement(IDropSource)]
    struct Source;
    impl IDropSource_Impl for Source_Impl {
        fn QueryContinueDrag(&self, escape: BOOL, keys: MODIFIERKEYS_FLAGS) -> HRESULT {
            // The watchdog's way out. It only lands when the drag loop gets a
            // turn, so it cannot interrupt a drop target that is still inside
            // a blocking call — but it ends the drag the moment that call
            // returns, instead of leaving the window to the next one.
            if escape.as_bool() || DRAG_CANCEL.load(Ordering::SeqCst) {
                DRAGDROP_S_CANCEL
            } else if keys.0 & MK_LBUTTON.0 == 0 {
                DRAGDROP_S_DROP
            } else {
                S_OK
            }
        }
        fn GiveFeedback(&self, _effect: DROPEFFECT) -> HRESULT {
            DRAGDROP_S_USEDEFAULTCURSORS
        }
    }

    // DoDragDrop refuses to run on a thread that has not been put into an OLE
    // apartment, and it says so only through its return value - which is why a
    // missing OleInitialize looks exactly like a drag nobody completed: no
    // cursor, no error, nothing. This is the main thread and it stays
    // initialised for the life of the process, so it is done once. It is never
    // uninitialised: the apartment belongs to the window, not to one drag.
    static OLE: std::sync::OnceLock<i32> = std::sync::OnceLock::new();
    let ole = HRESULT(*OLE.get_or_init(|| {
        unsafe { OleInitialize(None) }
            .err()
            .map(|error| error.code().0)
            .unwrap_or(S_OK.0)
    }));
    if ole == RPC_E_CHANGED_MODE {
        return Err(
            "This thread is not in a single-threaded apartment, so Windows will not start a drag."
                .into(),
        );
    }
    // Marks the drag as in the air for `cancel_drag`, and clears both flags
    // however this returns.
    DRAG_CANCEL.store(false, Ordering::SeqCst);
    DRAG_THREAD.store(
        unsafe { windows::Win32::System::Threading::GetCurrentThreadId() },
        Ordering::SeqCst,
    );
    // While the drag is in the air, every hover over another program's window
    // is a COM call into that program, and this thread waits for the answer.
    // A program that never answers holds the window until it is killed — the
    // mouse button going up is never seen, because the wait does not read
    // input. Turning on call cancellation lets `cancel_drag` abort that one
    // call from the watchdog's thread; without it CoCancelCall does nothing.
    let cancellable = unsafe { windows::Win32::System::Com::CoEnableCallCancellation(None) }.is_ok();
    DRAG_IN_FLIGHT.store(true, Ordering::SeqCst);
    let _in_flight = DragInFlight { cancellable };
    let result = (|| {
        let array =
            unsafe { SHCreateShellItemArrayFromIDLists(&items.pidls) }.map_err(|e| e.to_string())?;
        let data: IDataObject =
            unsafe { array.BindToHandler(None, &BHID_DataObject) }.map_err(|e| e.to_string())?;
        let source: IDropSource = Source.into();
        let mut effect = DROPEFFECT_NONE;
        // The drag either ends in a drop or is cancelled. Anything else is
        // Windows declining to start it at all, and swallowing that is what
        // made this fail in silence.
        let hr = unsafe {
            DoDragDrop(
                &data,
                &source,
                if copy_only {
                    DROPEFFECT_COPY
                } else {
                    DROPEFFECT_COPY | DROPEFFECT_MOVE
                },
                &mut effect,
            )
        };
        if hr != DRAGDROP_S_DROP && hr != DRAGDROP_S_CANCEL {
            return Err(format!(
                "Windows would not start the drag (0x{:08X}).",
                hr.0 as u32
            ));
        }
        if DRAG_CANCEL.load(Ordering::SeqCst) {
            return Err(
                "The drag was stopped: the program under the mouse stopped answering, and \
                 WinT would have frozen waiting for it. Try dropping somewhere else."
                    .into(),
            );
        }
        Ok(if effect.0 & DROPEFFECT_MOVE.0 != 0 {
            "move"
        } else if effect.0 & DROPEFFECT_COPY.0 != 0 {
            "copy"
        } else {
            "none"
        })
    })();
    drop(items);
    result
}

/// Whether a drag is in Windows' hands right now, and whether it has been
/// asked to stop. Two flags rather than a lock: `QueryContinueDrag` reads one
/// of them from inside the drag loop, and the watchdog sets it from a thread
/// of its own while the window is not answering.
#[cfg(windows)]
static DRAG_IN_FLIGHT: AtomicBool = AtomicBool::new(false);
#[cfg(windows)]
static DRAG_CANCEL: AtomicBool = AtomicBool::new(false);
/// The thread the drag runs on, for `CoCancelCall`.
#[cfg(windows)]
static DRAG_THREAD: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);

#[cfg(windows)]
struct DragInFlight {
    /// Whether `CoEnableCallCancellation` took, so it is undone exactly once.
    cancellable: bool,
}

#[cfg(windows)]
impl Drop for DragInFlight {
    fn drop(&mut self) {
        DRAG_IN_FLIGHT.store(false, Ordering::SeqCst);
        if self.cancellable {
            // Runs on the drag's own thread, which is where it was enabled.
            let _ = unsafe { windows::Win32::System::Com::CoDisableCallCancellation(None) };
        }
    }
}

/// Ask a drag that is in the air to end at the first opportunity. Answers
/// whether there was one, so the caller can say what it did.
///
/// This is the watchdog's lever: a drag holds the thread that draws the
/// window, and a drop target in another program that never answers holds it
/// for as long as that program takes — which, seen in the health log, can be
/// until the user kills WinT. Two levers, in order:
///
/// - The flag is read by `QueryContinueDrag`, so the drag ends on the loop's
///   next turn instead of walking into the next drop target.
/// - `CoCancelCall` aborts the cross-process call the drag thread is waiting
///   in right now, which is what gives the loop that next turn. The drop
///   target's answer is simply never waited for; DoDragDrop treats the failed
///   call as a target that refused, and the flag ends it from there.
#[cfg(windows)]
pub fn cancel_drag() -> bool {
    if !DRAG_IN_FLIGHT.load(Ordering::SeqCst) {
        return false;
    }
    DRAG_CANCEL.store(true, Ordering::SeqCst);
    let thread = DRAG_THREAD.load(Ordering::SeqCst);
    if thread != 0 {
        // Fails harmlessly (CO_E_CANCEL_DISABLED, or no call pending) when the
        // drag is stuck somewhere that is not a COM call.
        let _ = unsafe { windows::Win32::System::Com::CoCancelCall(thread, 0) };
    }
    true
}

#[cfg(not(windows))]
pub fn cancel_drag() -> bool {
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn name_query_words_and_wildcards() {
        let words = NameQuery::new("invoice 2024");
        assert!(words.matches("Invoice March 2024.pdf"));
        assert!(!words.matches("Invoice March 2023.pdf"));
        assert!(NameQuery::new("xasan").matches("Xasan"));
        let pdf = NameQuery::new("*.pdf");
        assert!(pdf.matches("report.PDF"));
        assert!(!pdf.matches("report.pdf.bak"));
        assert!(NameQuery::new("r?port*").matches("Report final.docx"));
        assert!(NameQuery::new("   ").is_empty());
    }

    #[test]
    fn search_walks_below_and_streams_matches() {
        let root = std::env::temp_dir().join(format!("wint-search-{}", std::process::id()));
        let deep = root.join("a").join("b").join("Xasan");
        std::fs::create_dir_all(&deep).unwrap();
        std::fs::write(deep.join("notes.txt"), "x").unwrap();
        std::fs::write(root.join("a").join("xasan.txt"), "x").unwrap();
        let stop = AtomicBool::new(false);
        let mut found = Vec::new();
        let summary = search(
            vec![root.to_string_lossy().into_owned()],
            "xasan",
            false,
            false,
            &stop,
            |batch, _, _| found.extend(batch),
        );
        std::fs::remove_dir_all(&root).ok();
        assert_eq!(summary.matches, 2);
        assert!(found.iter().any(|entry| entry.name == "Xasan" && entry.is_dir));
        assert!(found.iter().any(|entry| entry.name == "xasan.txt" && !entry.is_dir));
        assert!(!summary.capped && !summary.cancelled && summary.error.is_none());
    }

    /// The whole GDI path in one go: a real PNG on disk must come back as a
    /// data URL that decodes to a PNG. It is the only way to check the
    /// bitmap conversion without opening the app.
    #[test]
    #[cfg(windows)]
    fn thumbnails_a_real_image() {
        let icon = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .unwrap()
            .join("src")
            .join("wint-icon.png");
        assert!(icon.is_file(), "test fixture missing: {}", icon.display());
        let made = thumbnail(icon.to_string_lossy().into_owned(), 64)
            .expect("the thumbnail call itself failed");
        let url = made.expect("Windows returned no thumbnail for a PNG");
        assert!(url.starts_with("data:image/png;base64,"));
        assert!(
            url.len() > 200,
            "suspiciously small thumbnail: {}",
            url.len()
        );
    }

    #[test]
    fn thumbnail_of_a_folder_is_none() {
        let dir = std::env::temp_dir().to_string_lossy().into_owned();
        assert!(thumbnail(dir, 64).expect("call failed").is_none());
    }

    #[test]
    fn delete_removes_a_file_outright() {
        let file =
            std::env::temp_dir().join(format!("wint-explorer-test-{}.txt", std::process::id()));
        std::fs::write(&file, b"delete me").unwrap();
        delete(vec![file.to_string_lossy().into_owned()], false).unwrap();
        assert!(!file.exists());
    }

    #[test]
    fn deleting_something_already_gone_is_not_an_error() {
        let missing = std::env::temp_dir().join("wint-explorer-does-not-exist-xyz");
        delete(vec![missing.to_string_lossy().into_owned()], true).unwrap();
    }

    #[test]
    fn batch_rename_numbers_items_and_preserves_extensions() {
        let dir = tempfile::tempdir().unwrap();
        let first = dir.path().join("one.txt");
        let second = dir.path().join("two.png");
        std::fs::write(&first, b"one").unwrap();
        std::fs::write(&second, b"two").unwrap();
        let renamed = rename_many(
            vec![
                first.to_string_lossy().into_owned(),
                second.to_string_lossy().into_owned(),
            ],
            "report".into(),
        )
        .unwrap();
        assert_eq!(Path::new(&renamed[0]).file_name().unwrap(), "report.txt");
        assert_eq!(
            Path::new(&renamed[1]).file_name().unwrap(),
            "report (2).png"
        );
        assert!(Path::new(&renamed[0]).is_file());
        assert!(Path::new(&renamed[1]).is_file());
    }

    #[test]
    fn batch_rename_checks_every_destination_before_moving() {
        let dir = tempfile::tempdir().unwrap();
        let first = dir.path().join("one.txt");
        let second = dir.path().join("two.txt");
        let collision = dir.path().join("report (2).txt");
        for path in [&first, &second, &collision] {
            std::fs::write(path, b"x").unwrap();
        }
        assert!(rename_many(
            vec![
                first.to_string_lossy().into_owned(),
                second.to_string_lossy().into_owned()
            ],
            "report".into(),
        )
        .is_err());
        assert!(first.is_file());
        assert!(second.is_file());
    }
}
