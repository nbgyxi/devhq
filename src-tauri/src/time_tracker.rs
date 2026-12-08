//! Active-window time tracking.
//!
//! The tracker belongs to the backend, like Keep Awake and Input Stall Watch:
//! it samples from the moment it is switched on until it is switched off,
//! whether the tool is open, the window is minimised or every window has been
//! popped out, and a tracker left on starts again with WinT.
//!
//! It used to live in the webview - a `setInterval` writing to that webview's
//! IndexedDB. That gave every window its own idea of whether tracking was on
//! and its own copy of the history, and a popped-out tool could not sample at
//! all while still drawing a "Tracking" button. There is one sampler now, one
//! history, and one answer to "is it on", which every window reads.
//!
//! One thread, only while enabled. Each tick reads the foreground window and
//! how long the user has been idle; a tick that lands on the same application
//! and title as the last one extends that session rather than starting a new
//! one, so a morning in one editor is a session, not seven hundred rows.

use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter};

/// How often the foreground window is read.
const SAMPLE_MS: u64 = 5_000;
/// No input for this long and the time stops counting.
const IDLE_MS: u64 = 5 * 60 * 1000;
/// A tick this soon after the last one may extend its session.
const JOIN_MS: u64 = SAMPLE_MS * 5 / 2;
/// Sessions older than this are dropped.
const KEEP_DAYS: u64 = 90;
/// A ceiling for the file, whatever the age cutoff lets through.
const MAX_SESSIONS: usize = 50_000;
/// The history is rewritten at most this often while sampling; a session being
/// extended every five seconds is not worth a disk write every five seconds.
const FLUSH_MS: u64 = 30_000;

#[derive(Serialize, Deserialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
pub struct Session {
    pub id: u64,
    /// Unix ms.
    pub start: u64,
    pub end: u64,
    pub title: String,
    pub process: String,
    pub path: String,
    pub pid: u32,
}

/// What every window draws the tracker from.
#[derive(Serialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    pub enabled: bool,
    /// When sampling last started, Unix ms. Zero while off.
    pub started_at: u64,
    /// Idle time at the last tick; `IDLE_MS` or more means nothing is counting.
    pub idle_ms: u64,
    pub idle_after_ms: u64,
    pub sample_ms: u64,
    pub total: usize,
    /// The session the last tick landed in, if it was counting.
    pub live: Option<Session>,
}

#[derive(Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct Saved {
    enabled: bool,
    sessions: Vec<Session>,
}

#[derive(Default)]
struct State {
    app: Option<AppHandle>,
    enabled: bool,
    /// Bumped to retire the running sampler; a tick from an older generation
    /// stops instead of recording.
    generation: u64,
    started_at: u64,
    idle_ms: u64,
    /// Newest first, the order the tool draws them in.
    sessions: Vec<Session>,
    dirty: bool,
    last_flush: u64,
}

static NEXT_ID: AtomicU64 = AtomicU64::new(1);

fn state() -> &'static Mutex<State> {
    static STATE: OnceLock<Mutex<State>> = OnceLock::new();
    STATE.get_or_init(|| {
        let mut st = State::default();
        if let Some(saved) = read_saved() {
            st.enabled = saved.enabled;
            st.sessions = saved.sessions;
            prune(&mut st.sessions);
            let next = st.sessions.iter().map(|row| row.id).max().unwrap_or(0) + 1;
            NEXT_ID.store(next, Ordering::Relaxed);
        }
        Mutex::new(st)
    })
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|elapsed| elapsed.as_millis() as u64)
        .unwrap_or(0)
}

fn saved_file() -> Option<PathBuf> {
    std::env::var_os("LOCALAPPDATA")
        .map(|root| PathBuf::from(root).join("WinT").join("time-tracker.json"))
}

fn read_saved() -> Option<Saved> {
    serde_json::from_str(&std::fs::read_to_string(saved_file()?).ok()?).ok()
}

/// Drops what is past the age cutoff, then whatever is left over the ceiling.
fn prune(sessions: &mut Vec<Session>) {
    let cutoff = now_ms().saturating_sub(KEEP_DAYS * 86_400_000);
    sessions.retain(|row| row.end >= cutoff);
    sessions.truncate(MAX_SESSIONS);
}

/// The history as it stands, serialised under the lock and written outside
/// it. Fifty thousand sessions is several megabytes of JSON, and a disk can
/// take its time over that; holding the state lock for the write meant every
/// status read, every tick and the toggle in the tool waited on the disk too.
struct Pending {
    sequence: u64,
    text: String,
}

/// Which snapshot was last written, behind the lock writes are made under, so
/// two writes racing out of their order can never leave the older history on
/// disk: a snapshot older than what is already there is simply dropped.
fn written() -> &'static Mutex<u64> {
    static WRITTEN: Mutex<u64> = Mutex::new(0);
    &WRITTEN
}

static SEQUENCE: AtomicU64 = AtomicU64::new(1);

/// Marks the state flushed and hands back what to write. Call `write` with the
/// result once the state lock is let go.
fn save(st: &mut State) -> Option<Pending> {
    st.dirty = false;
    st.last_flush = now_ms();
    let saved = SavedRef {
        enabled: st.enabled,
        sessions: &st.sessions,
    };
    let text = serde_json::to_string(&saved).ok()?;
    Some(Pending {
        sequence: SEQUENCE.fetch_add(1, Ordering::Relaxed),
        text,
    })
}

/// Writes one snapshot through a temporary file, so a WinT killed part-way
/// through - the exit deadline running out on a slow disk is exactly that -
/// leaves the previous history whole rather than ninety days cut off
/// mid-session.
fn write(pending: Option<Pending>) {
    let Some(pending) = pending else { return };
    let Some(path) = saved_file() else { return };
    let mut last = written().lock().unwrap_or_else(|e| e.into_inner());
    if pending.sequence <= *last {
        return;
    }
    if let Some(parent) = path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    let temporary = path.with_extension("json.tmp");
    if std::fs::write(&temporary, pending.text).is_ok()
        && std::fs::rename(&temporary, &path).is_ok()
    {
        *last = pending.sequence;
        return;
    }
    // Not written - a full disk, or antivirus holding the file at the moment
    // of the rename. `save` has already called the history clean, and left so
    // the next flush would skip it and shutdown would not write it at all, so
    // it is put back to dirty: the next tick past `FLUSH_MS`, or shutdown,
    // tries again with whatever is newest by then.
    let _ = std::fs::remove_file(&temporary);
    drop(last);
    lock().dirty = true;
}

/// `Saved`, borrowing the sessions rather than cloning fifty thousand of them
/// just to serialise them once.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SavedRef<'a> {
    enabled: bool,
    sessions: &'a [Session],
}

/// The state, whoever last held it. Every field is valid on its own, so a
/// panic in one tick must not switch the tracker - and its saving - off for
/// the rest of the session.
fn lock() -> std::sync::MutexGuard<'static, State> {
    state().lock().unwrap_or_else(|e| e.into_inner())
}

fn status(st: &State) -> Status {
    Status {
        enabled: st.enabled,
        started_at: st.started_at,
        idle_ms: st.idle_ms,
        idle_after_ms: IDLE_MS,
        sample_ms: SAMPLE_MS,
        total: st.sessions.len(),
        live: if st.enabled && st.idle_ms < IDLE_MS {
            st.sessions.first().cloned()
        } else {
            None
        },
    }
}

fn snapshot() -> Status {
    status(&lock())
}

fn app_handle() -> Option<AppHandle> {
    lock().app.clone()
}

fn emit(event: &str, payload: Status) {
    if let Some(app) = app_handle() {
        let _ = app.emit(event, payload);
    }
}

#[cfg(windows)]
fn foreground() -> Result<crate::windows_tools::ActiveWindow, String> {
    crate::windows_tools::active_window()
}

#[cfg(not(windows))]
fn foreground() -> Result<crate::windows_tools::ActiveWindow, String> {
    Err("Active-window tracking needs Windows.".into())
}

/// One tick: read the foreground window, then either extend the newest session
/// or start one. Returns what every window should be told about this tick.
fn tick() -> Option<Status> {
    let shot = foreground().ok()?;
    let now = now_ms();
    let mut st = lock();
    st.idle_ms = shot.idle_ms;
    // A locked desktop has no title to attribute the time to, and an idle one
    // is time the user was not there for.
    if shot.title.is_empty() || shot.idle_ms >= IDLE_MS {
        return Some(status(&st));
    }
    let active_at = now.saturating_sub(shot.idle_ms);
    let process = if shot.process.is_empty() {
        "Unknown".to_string()
    } else {
        shot.process.clone()
    };
    let joins = st.sessions.first().is_some_and(|last| {
        last.process == process
            && last.title == shot.title
            && active_at.saturating_sub(last.end) < JOIN_MS
    });
    if joins {
        if let Some(last) = st.sessions.first_mut() {
            last.end = last.end.max(active_at);
        }
    } else {
        let id = NEXT_ID.fetch_add(1, Ordering::Relaxed);
        st.sessions.insert(
            0,
            Session {
                id,
                start: active_at,
                end: active_at + SAMPLE_MS,
                title: shot.title,
                process,
                path: shot.path,
                pid: shot.pid,
            },
        );
        prune(&mut st.sessions);
    }
    st.dirty = true;
    let pending = if now.saturating_sub(st.last_flush) >= FLUSH_MS {
        save(&mut st)
    } else {
        None
    };
    let answer = status(&st);
    drop(st);
    write(pending);
    Some(answer)
}

fn start() {
    let generation = {
        let mut st = lock();
        st.generation += 1;
        st.enabled = true;
        st.started_at = now_ms();
        st.idle_ms = 0;
        st.last_flush = now_ms();
        st.generation
    };
    std::thread::Builder::new()
        .name("time-tracker".into())
        .spawn(move || sampler(generation))
        .ok();
}

fn sampler(generation: u64) {
    loop {
        if lock().generation != generation {
            return;
        }
        if let Some(status) = tick() {
            emit("time-tracker:sample", status);
        }
        std::thread::sleep(Duration::from_millis(SAMPLE_MS));
    }
}

fn stop() {
    let pending = {
        let mut st = lock();
        st.enabled = false;
        st.generation += 1;
        st.started_at = 0;
        st.idle_ms = 0;
        save(&mut st)
    };
    write(pending);
}

/// Called once at startup: remembers the app for events and resumes a tracker
/// that was left on.
///
/// Setup calls this on the main thread before the first frame, and the first
/// touch of the state reads and parses the saved history - up to fifty
/// thousand sessions - so all of it happens on a thread of its own. A tool
/// that asks for the status meanwhile waits for the read on its own worker
/// thread, never on the window's.
pub fn resume(app: AppHandle) {
    // Should no thread be had, the tracker stays off until it is switched on by
    // hand, which reads the history from a command's worker thread instead.
    std::thread::Builder::new()
        .name("time-tracker-resume".into())
        .spawn(move || {
            let resume = {
                let mut st = lock();
                st.app = Some(app);
                st.enabled
            };
            if resume {
                start();
            }
        })
        .ok();
}

/// Anything the last flush did not cover has to be written down before the
/// process goes. A few megabytes at most and no waits on anything but the two
/// locks here, each held only for in-memory work or one write - but still a
/// disk write, so the caller runs it off the main thread.
pub fn shutdown() {
    let pending = {
        let mut st = lock();
        if st.dirty {
            save(&mut st)
        } else {
            None
        }
    };
    write(pending);
    // One more try if that did not land: on the way out there is no later
    // flush to leave it to.
    let retry = {
        let mut st = lock();
        if st.dirty {
            save(&mut st)
        } else {
            None
        }
    };
    write(retry);
}

#[tauri::command]
pub async fn time_tracker_status() -> Status {
    tauri::async_runtime::spawn_blocking(snapshot)
        .await
        .unwrap_or_default()
}

/// The history, newest first. `since` is a Unix-ms floor on a session's end,
/// so the tool asks only for the range it is drawing.
#[tauri::command]
pub async fn time_tracker_sessions(since: u64) -> Vec<Session> {
    tauri::async_runtime::spawn_blocking(move || {
        lock()
            .sessions
            .iter()
            .filter(|row| row.end >= since)
            .cloned()
            .collect()
    })
    .await
    .unwrap_or_default()
}

/// Switches tracking on or off and tells every window, so a toggle in the tool
/// and the switch on Home can never disagree.
#[tauri::command]
pub async fn time_tracker_set(enabled: bool) -> Status {
    tauri::async_runtime::spawn_blocking(move || {
        let begin = enabled && !lock().enabled;
        if begin {
            start();
            let pending = save(&mut lock());
            write(pending);
        } else if !enabled {
            stop();
        }
        let status = snapshot();
        emit("time-tracker:changed", status.clone());
        status
    })
    .await
    .unwrap_or_default()
}

#[tauri::command]
pub async fn time_tracker_clear() -> Status {
    tauri::async_runtime::spawn_blocking(|| {
        let pending = {
            let mut st = lock();
            st.sessions.clear();
            save(&mut st)
        };
        write(pending);
        let status = snapshot();
        emit("time-tracker:changed", status.clone());
        status
    })
    .await
    .unwrap_or_default()
}
