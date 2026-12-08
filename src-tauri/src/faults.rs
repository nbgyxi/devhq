//! Faults the user is told about.
//!
//! WinT does not crash and does not hang, and when something goes wrong that
//! would have been one of those, it says so instead of carrying on quietly.
//! A command whose work panicked used to hand its page an empty list, which
//! reads exactly like an empty list; a page that froze and was reloaded just
//! came back blank; a WinT that had to be started again said so for a minute
//! in the status bar. Each of those is now a fault, held here until a window
//! claims it and shows it in the fault dialog (`error-log.js`).
//!
//! Faults are held, not just emitted, because the moment one happens is often
//! the moment nobody can listen: the page being reloaded, the shell that has
//! not loaded yet after a restart. Every page asks for what is pending when it
//! loads and again whenever `app:fault` says there is something new.
//!
//! A fault can be aimed at one page (the one that was reloaded) or at nobody,
//! in which case the page the user is in takes it - see `claimPending` in
//! `error-log.js` for who goes first. Either way a fault is shown once: the
//! first claim wins.
//!
//! The panic hook calls in here, so `raise` must never block and never panic:
//! it only sends on a channel, and a thread of its own does the rest.

use serde::Serialize;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{channel, Sender};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};

/// Faults kept for windows to claim; older ones are dropped. Nobody needs the
/// twentieth fault of a bad minute in a dialog, and the log has all of them.
const KEEP: usize = 20;
/// The same fault again within this is the same fault: a panic inside a loop
/// that runs on every snapshot would otherwise queue one per snapshot.
const SAME_WITHIN: Duration = Duration::from_secs(60);
/// What a restart leaves for the run that comes after it.
const RESTART_NOTE: &str = "restart-fault.txt";

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Fault {
    pub id: u64,
    pub title: String,
    pub message: String,
    pub detail: String,
    /// When it happened, in the log's own format.
    pub at: String,
    /// Where it happened, for the report: a page name, or "backend".
    pub page: String,
    #[serde(skip)]
    target: Option<String>,
    #[serde(skip)]
    claimed: bool,
    #[serde(skip)]
    raised: Instant,
}

/// What a page is told is waiting: enough to decide whether to claim it.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Pending {
    id: u64,
    /// Aimed at the page that asked, rather than at whoever is in front.
    targeted: bool,
}

static NEXT_ID: AtomicU64 = AtomicU64::new(1);
static FAULTS: Mutex<Vec<Fault>> = Mutex::new(Vec::new());
static SENDER: OnceLock<Sender<Fault>> = OnceLock::new();

/// Start the thread that files faults and tells the windows. Called once from
/// `setup`, right after the health log is open. Anything raised before this is
/// filed directly and found by the first page that loads.
pub fn start(app: AppHandle) {
    let (tx, rx) = channel::<Fault>();
    if SENDER.set(tx).is_err() {
        return;
    }
    let _ = std::thread::Builder::new()
        .name("wint-faults".into())
        .spawn(move || {
            for fault in rx {
                let id = fault.id;
                if file(fault) {
                    let _ = app.emit("app:fault", id);
                }
            }
        });
}

/// Keep a fault for the windows. False when it repeats one still waiting.
fn file(fault: Fault) -> bool {
    let mut faults = FAULTS.lock().unwrap_or_else(|e| e.into_inner());
    // A fault aimed at one page is the same fault whatever words it came
    // with: a page that stopped answering can be reported by the engine and by
    // its missing pulse, and is one reload and one dialog. Otherwise it is the
    // same only if it says the same thing about the same place - every panic
    // shares a title and a message, and is told apart by its first lines.
    let head = |detail: &str| detail.lines().take(2).collect::<Vec<_>>().join("\n");
    let repeat = faults.iter().any(|held| {
        held.target == fault.target
            && held.title == fault.title
            && held.raised.elapsed() < SAME_WITHIN
            && (fault.target.is_some()
                || (held.message == fault.message && head(&held.detail) == head(&fault.detail)))
    });
    if repeat {
        return false;
    }
    faults.push(fault);
    let excess = faults.len().saturating_sub(KEEP);
    faults.drain(..excess);
    true
}

/// Tell the user about a fault. `target` is the webview label it belongs to,
/// or `None` for whichever window the user is in. Never blocks.
pub fn raise(
    title: impl Into<String>,
    message: impl Into<String>,
    detail: impl Into<String>,
    target: Option<String>,
) {
    let fault = Fault {
        id: NEXT_ID.fetch_add(1, Ordering::Relaxed),
        title: title.into(),
        message: message.into(),
        detail: detail.into(),
        at: crate::health::stamp(),
        page: target.clone().unwrap_or_else(|| "backend".into()),
        target,
        claimed: false,
        raised: Instant::now(),
    };
    match SENDER.get() {
        Some(sender) => {
            let _ = sender.send(fault);
        }
        // Before `start`: no thread to hand it to, and nobody listening yet.
        // `try_lock`, because this can be the panic hook on a thread that
        // panicked while holding the lock - unlikely, but a deadlock in the
        // panic hook is the one fault this file must never cause.
        None => {
            if let Ok(mut faults) = FAULTS.try_lock() {
                faults.push(fault);
            }
        }
    }
}

/// A panic off the main thread: the thread ended, WinT carried on, and
/// whatever that work was meant to produce did not arrive.
pub fn panicked(what: &str, at: &str, in_flight: &str) {
    raise(
        "Part of WinT stopped with an internal error",
        "Some background work failed, so what you were looking at may be incomplete or empty. Try it again.",
        format!("panic: {what}\n    at {at}\nin flight: {in_flight}"),
        None,
    );
}

/// Leave a note for the next run before this one is replaced: it is read by
/// `announce_restart` in the WinT that takes over. Written synchronously on
/// purpose - this process is on its way out, and the note is all that is left
/// of why.
pub fn write_restart_note(title: &str, message: &str, detail: &str) {
    let Some(dir) = crate::health::log_dir() else { return };
    let _ = std::fs::create_dir_all(&dir);
    let _ = std::fs::write(
        dir.join(RESTART_NOTE),
        format!("{title}\n{message}\n{}\n{detail}", crate::health::stamp()),
    );
}

/// Read what the run before this one left, if anything, and raise it. Off the
/// main thread: it is a file.
pub fn announce_restart(recovered: bool) {
    std::thread::spawn(move || {
        let note = crate::health::log_dir()
            .map(|dir| dir.join(RESTART_NOTE))
            .and_then(|path| {
                let text = std::fs::read_to_string(&path).ok();
                let _ = std::fs::remove_file(&path);
                text
            });
        match note {
            Some(note) => {
                let mut lines = note.splitn(4, '\n');
                let title = lines.next().unwrap_or_default().to_string();
                let message = lines.next().unwrap_or_default().to_string();
                let when = lines.next().unwrap_or_default().to_string();
                let detail = lines.next().unwrap_or_default().to_string();
                let message = if recovered {
                    format!("{message} WinT was started again and is ready to use.")
                } else {
                    format!("This happened the last time WinT ran ({when}). {message}")
                };
                raise(title, message, format!("{detail}\nat {when}"), None);
            }
            // Windows brought WinT back (`RegisterApplicationRestart`) and the
            // run before had no chance to say why: a native crash, or a hang
            // Windows ended.
            None if recovered => raise(
                "WinT stopped unexpectedly and was started again",
                "Windows ended the previous WinT, and WinT started again by itself. The cause, if WinT saw it, is in App health.",
                "",
                None,
            ),
            None => {}
        }
    });
}

/// The faults this page may claim: those aimed at it, and those aimed at
/// nobody.
#[tauri::command]
pub async fn faults_pending(webview: tauri::Webview) -> Vec<Pending> {
    let label = webview.label().to_string();
    FAULTS
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .iter()
        .filter(|fault| !fault.claimed)
        .filter(|fault| fault.target.as_deref().map_or(true, |target| target == label))
        .map(|fault| Pending {
            id: fault.id,
            targeted: fault.target.is_some(),
        })
        .collect()
}

/// Take a fault to show it. `None` when another page took it first, or it was
/// meant for a different page.
#[tauri::command]
pub async fn fault_claim(webview: tauri::Webview, id: u64) -> Option<Fault> {
    let label = webview.label().to_string();
    let mut faults = FAULTS.lock().unwrap_or_else(|e| e.into_inner());
    let fault = faults.iter_mut().find(|fault| {
        fault.id == id
            && !fault.claimed
            && fault.target.as_deref().map_or(true, |target| target == label)
    })?;
    fault.claimed = true;
    Some(fault.clone())
}
