//! Small pieces of front-end state that must survive the window closing.
//!
//! The webviews keep their own preferences in `localStorage`, which is the
//! right place for anything whose loss would not be noticed. It is the wrong
//! place for anything the user would call *saved*: WebView2 writes it to disk
//! when it gets round to it, so a change made shortly before the window went
//! away — the last tick of a checkbox, the width a column was just dragged to,
//! the size a window was just given — was simply gone on the next start.
//!
//! Everything here is written through a temporary file and fsynced before the
//! command answers, so the value is on disk by the time the page is told it
//! was stored, whatever happens to WinT a moment later.

use crate::off_thread;
use serde_json::Value;
use std::io::Write;
use std::path::PathBuf;
use tauri::{AppHandle, Manager};

/// One file per key, so a corrupt or half-written value can only ever cost the
/// one thing it holds.
fn path_for(app: &AppHandle, key: &str) -> Result<PathBuf, String> {
    let key = sanitize(key)?;
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Windows did not provide a folder to save in: {e}"))?
        .join("ui-state");
    std::fs::create_dir_all(&dir).map_err(|e| format!("Could not create the save folder: {e}"))?;
    Ok(dir.join(format!("{key}.json")))
}

/// Keys come from the front end, and a key is a file name here. Anything that
/// could climb out of the folder is refused rather than mangled, so a caller
/// never quietly writes somewhere else.
fn sanitize(key: &str) -> Result<String, String> {
    let ok = !key.is_empty()
        && key.len() <= 120
        && key
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
        && !key.contains("..");
    if ok {
        Ok(key.to_ascii_lowercase())
    } else {
        Err(format!("{key} is not a name this can be saved under."))
    }
}

/// Reads one value, on the calling thread. For the window-building path, which
/// is already off the main thread and needs the answer before it can place the
/// window, and for other callers already on a worker thread - never for the
/// main thread, which a slow disk would freeze. A missing or unreadable file reads as nothing: state that cannot be
/// read is state the caller falls back to its default for.
pub fn read(app: &AppHandle, key: &str) -> Option<Value> {
    let path = path_for(app, key).ok()?;
    let text = std::fs::read_to_string(path).ok()?;
    serde_json::from_str(&text).ok()
}

/// Hands out the order writes are meant to land in. Taken when a value is
/// decided, not when its write happens to get a thread: see `write_ordered`.
static SEQUENCE: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(1);

/// A place in the order of writes. Take it at the moment the value is decided -
/// under the same lock the value was changed under, where there is one - and
/// hand it to [`write_ordered`] when the write runs.
pub fn ticket() -> u64 {
    SEQUENCE.fetch_add(1, std::sync::atomic::Ordering::SeqCst)
}

/// Writes one value, on the calling thread, in the order of this call. See
/// the module note on why this goes all the way to the platter - and because
/// it does, an fsync can take a noticeable while on a busy or spun-down disk:
/// never call this from the main thread or inline in an async command; go
/// through `off_thread` / `spawn_blocking`.
pub fn write(app: &AppHandle, key: &str, value: &Value) -> Result<(), String> {
    write_ordered(app, key, value, ticket())
}

/// Writes one value unless a later one for the same key has already landed.
///
/// Writes run on worker threads, so two saves of one key - a switch flipped
/// twice in quick succession, a learned ceiling landing while the user changes
/// the settings - can be in flight at once, and nothing says the threads
/// finish in the order the values were decided. Whichever rename came last
/// used to win, and that could be the older value: the app went on showing the
/// new one and the next start brought the old one back. Now each write carries
/// its `ticket`, the rename happens under a lock that knows the newest ticket
/// landed for each key, and an older write is dropped rather than put over a
/// newer one. The slow part, the fsync, stays outside that lock.
///
/// Each write also gets a temporary file of its own: sharing one `.json.tmp`
/// let the second write truncate the first's file while it was being written.
/// Every way out of here that does not rename it removes it, so a full disk
/// leaves no trail of orphans behind.
pub fn write_ordered(app: &AppHandle, key: &str, value: &Value, ticket: u64) -> Result<(), String> {
    use std::collections::HashMap;
    use std::sync::Mutex;
    static LANDED: Mutex<Option<HashMap<PathBuf, u64>>> = Mutex::new(None);

    let path = path_for(app, key)?;
    let text = serde_json::to_string(value).map_err(|e| e.to_string())?;
    let temporary = path.with_extension(format!("json.{ticket}.tmp"));
    let failed = |e: std::io::Error| {
        let _ = std::fs::remove_file(&temporary);
        format!("Could not save that setting: {e}")
    };
    {
        let mut file = std::fs::File::create(&temporary).map_err(failed)?;
        file.write_all(text.as_bytes()).map_err(failed)?;
        // A rename alone is not enough: the directory entry can land while the
        // contents are still in a cache the machine loses on the way down.
        file.sync_all().map_err(failed)?;
    }
    let mut landed = LANDED.lock().unwrap_or_else(|e| e.into_inner());
    let newest = landed
        .get_or_insert_with(HashMap::new)
        .entry(path.clone())
        .or_insert(0);
    if ticket < *newest {
        // A later value is already on disk; this one is history.
        let _ = std::fs::remove_file(&temporary);
        return Ok(());
    }
    // Rename over the old file, so a WinT killed mid-write leaves the previous
    // value intact rather than half of the new one.
    std::fs::rename(&temporary, &path).map_err(failed)?;
    *newest = ticket;
    Ok(())
}

#[tauri::command]
pub async fn ui_state_get(app: AppHandle, key: String) -> Result<Option<Value>, String> {
    Ok(off_thread(move || read(&app, &key)).await.flatten())
}

#[tauri::command]
pub async fn ui_state_set(app: AppHandle, key: String, value: Value) -> Result<(), String> {
    off_thread(move || write(&app, &key, &value))
        .await
        .unwrap_or_else(|| Err("That setting could not be saved.".into()))
}
