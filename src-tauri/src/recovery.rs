//! Getting back up after something went wrong.
//!
//! `health` writes down why the app stopped answering; this puts it back.
//! Each kind of failure is caught at the layer it happens in:
//!
//! - **A panic off the main thread** is survived. Release builds unwind (see
//!   `Cargo.toml`), so the thread that panicked ends, `off_thread` hands its
//!   caller `None`, and the rest of the app carries on.
//! - **A panic on the main thread** cannot be survived: it unwinds out of the
//!   window procedure and takes the process with it. The panic hook starts a
//!   fresh WinT on its way down, which waits for this one to be gone before it
//!   claims the single-instance lock.
//! - **A webview whose renderer died or hung** is reloaded in place. The page
//!   goes white when WebView2 loses its renderer and would stay white for good.
//! - **The WebView2 engine itself going away** leaves every window dead, so
//!   the whole app restarts.
//! - **Anything else that kills the process** (a native crash, a hang Windows
//!   gives up on) is handed to Windows: `RegisterApplicationRestart` asks it to
//!   start WinT again.
//!
//! A WinT that dies again within a minute of coming back is left down: a
//! crash on every start is not one the app can fix, and restarting it forever
//! would hide it.

use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager, Runtime};

/// The command line flag a recovered start carries: `--recovered` from
/// Windows, `--recovered=<pid>` from our own panic hook.
pub const FLAG: &str = "--recovered";

/// A recovered start that dies again within this is not restarted again.
const SETTLE: Duration = Duration::from_secs(60);
/// How many times one webview is reloaded inside `RELOAD_WINDOW` before it is
/// left alone: a page that kills its renderer on load would otherwise loop.
const MAX_RELOADS: usize = 3;
const RELOAD_WINDOW: Duration = Duration::from_secs(60);

static MAIN_THREAD: AtomicU32 = AtomicU32::new(0);
static RECOVERED: AtomicBool = AtomicBool::new(false);
static ARMED: AtomicBool = AtomicBool::new(false);
/// Recovery was armed at start: a normal WinT, not the one-shot administrator
/// terminal, whose crashes are not WinT's to announce.
static ARMED_ONCE: AtomicBool = AtomicBool::new(false);
static STARTED: Mutex<Option<Instant>> = Mutex::new(None);

/// Whether this run is the one that came back after a crash.
pub fn recovered() -> bool {
    RECOVERED.load(Ordering::SeqCst)
}

/// Called first thing in `run`, before the single-instance lock is asked for.
/// A recovered start waits for the WinT it replaces to be gone; otherwise that
/// one would still hold the lock, and this one would forward its arguments to
/// a dying process and exit.
pub fn before_start(argv: &[String]) {
    let Some(flag) = argv.iter().find(|arg| arg.starts_with(FLAG)) else {
        return;
    };
    RECOVERED.store(true, Ordering::SeqCst);
    #[cfg(windows)]
    if let Some(pid) = flag
        .strip_prefix(FLAG)
        .and_then(|rest| rest.strip_prefix('='))
        .and_then(|pid| pid.parse::<u32>().ok())
    {
        use windows::Win32::Foundation::CloseHandle;
        use windows::Win32::System::Threading::{
            OpenProcess, WaitForSingleObject, PROCESS_SYNCHRONIZE,
        };
        unsafe {
            if let Ok(handle) = OpenProcess(PROCESS_SYNCHRONIZE, false, pid) {
                // Bounded: if the old one somehow lingers, the single-instance
                // lock decides, which at worst means this copy exits.
                WaitForSingleObject(handle, 15_000);
                let _ = CloseHandle(handle);
            }
        }
    }
    #[cfg(not(windows))]
    let _ = flag;
}

/// Arm recovery for a normal WinT (never the one-shot administrator terminal).
/// Runs in `setup`, on the main thread, after `health::start` so its panic
/// hook is the outer one and the log line is written before the relaunch.
pub fn start() {
    #[cfg(windows)]
    unsafe {
        MAIN_THREAD.store(
            windows::Win32::System::Threading::GetCurrentThreadId(),
            Ordering::SeqCst,
        );
    }
    *STARTED.lock().unwrap_or_else(|e| e.into_inner()) = Some(Instant::now());
    ARMED.store(true, Ordering::SeqCst);
    ARMED_ONCE.store(true, Ordering::SeqCst);
    if recovered() {
        crate::health::record("recovered", "started again after a crash");
    }
    // Whatever the run before left about why it ended is shown in the fault
    // dialog once a window can show it.
    crate::faults::announce_restart(recovered());

    #[cfg(windows)]
    unsafe {
        use windows::core::PCWSTR;
        use windows::Win32::System::Recovery::{
            RegisterApplicationRestart, RESTART_NO_PATCH, RESTART_NO_REBOOT,
        };
        // Windows only restarts a process that had been running for a minute,
        // which is the crash-loop guard on that path.
        let flag: Vec<u16> = FLAG.encode_utf16().chain(Some(0)).collect();
        let _ = RegisterApplicationRestart(
            PCWSTR(flag.as_ptr()),
            RESTART_NO_PATCH | RESTART_NO_REBOOT,
        );
    }

    let previous = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        previous(info);
        if on_main_thread() {
            let what = info
                .payload()
                .downcast_ref::<&str>()
                .map(|s| (*s).to_string())
                .or_else(|| info.payload().downcast_ref::<String>().cloned())
                .unwrap_or_else(|| "a panic with no message".into());
            let at = info
                .location()
                .map(|at| format!("{}:{}", at.file(), at.line()))
                .unwrap_or_else(|| "unknown".into());
            let detail = format!("panic on the main thread: {what}\n    at {at}");
            // The note says what happened, and only claims a fresh copy when
            // one was really started: a crash on the way out, or one straight
            // after recovering, is left down, and the next start the user makes
            // must not say WinT brought itself back.
            if relaunch("a panic on the main thread") {
                crate::faults::write_restart_note(
                    "WinT crashed and was started again",
                    "An internal error stopped the window, so WinT replaced itself with a fresh copy. Anything you had not saved in the old window is gone.",
                    &detail,
                );
            } else if ARMED_ONCE.load(Ordering::SeqCst) {
                crate::faults::write_restart_note(
                    "WinT crashed",
                    "An internal error stopped the window, and WinT did not start again by itself.",
                    &detail,
                );
            }
        }
    }));
}

/// WinT is leaving on purpose: a panic from here on is not a crash to come
/// back from.
pub fn disarm() {
    ARMED.store(false, Ordering::SeqCst);
}

fn on_main_thread() -> bool {
    #[cfg(windows)]
    unsafe {
        let main = MAIN_THREAD.load(Ordering::SeqCst);
        main != 0 && windows::Win32::System::Threading::GetCurrentThreadId() == main
    }
    #[cfg(not(windows))]
    false
}

/// The user chose Restart when asked about a window that stopped answering:
/// start a fresh WinT and end this one at once. Not guarded like a crash is -
/// the user asked for it - and ended with `TerminateProcess`, because the
/// orderly way out goes through the very thread that is stuck.
///
/// False when no new WinT could be started: this one is then left running,
/// because ending it would leave the user with nothing at all.
pub fn restart_after_hang(stuck_secs: u64) -> bool {
    // A panic on the way out must not start a second successor.
    ARMED.store(false, Ordering::SeqCst);
    if !spawn_successor(&format!("the window was stuck for {stuck_secs} s and the user chose Restart")) {
        crate::health::record("recovery", "could not start a new WinT — leaving this one running");
        return false;
    }
    // The successor waits for this process to be gone before it reads this.
    crate::faults::write_restart_note(
        "WinT stopped responding and was restarted",
        &format!("The window did not respond for {stuck_secs} seconds, and you chose to restart it. Anything you had not saved in the old window is gone."),
        &format!("main thread stuck for {stuck_secs} s; details are in App health"),
    );
    #[cfg(windows)]
    unsafe {
        use windows::Win32::System::Threading::{GetCurrentProcess, TerminateProcess};
        let _ = TerminateProcess(GetCurrentProcess(), 1);
    }
    true
}

/// Start a new WinT that takes over once this one is gone. Only once per run,
/// and not when this run is itself a recovery that has not stayed up.
/// Answers whether one was started.
fn relaunch(why: &str) -> bool {
    if !ARMED.swap(false, Ordering::SeqCst) {
        return false;
    }
    let settled = STARTED
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .map(|at| at.elapsed() >= SETTLE)
        .unwrap_or(false);
    if recovered() && !settled {
        crate::health::record(
            "recovery",
            format!("{why} again right after recovering — not restarting"),
        );
        return false;
    }
    spawn_successor(why)
}

/// Start the WinT that replaces this one. It waits for this process to be
/// gone before it takes the single-instance lock (see `before_start`).
fn spawn_successor(why: &str) -> bool {
    let Ok(exe) = std::env::current_exe() else {
        crate::health::record("recovery", format!("{why} — but WinT could not find its own exe"));
        return false;
    };
    crate::health::record("recovery", format!("{why} — starting WinT again"));
    let mut command = std::process::Command::new(exe);
    command.arg(format!("{FLAG}={}", std::process::id()));
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // Not a child of the dying process's job or console.
        const DETACHED_PROCESS: u32 = 0x0000_0008;
        const CREATE_BREAKAWAY_FROM_JOB: u32 = 0x0100_0000;
        command.creation_flags(DETACHED_PROCESS | CREATE_BREAKAWAY_FROM_JOB);
    }
    if command.spawn().is_ok() {
        return true;
    }
    // Not allowed to break away from the job: try again inside it.
    std::env::current_exe()
        .and_then(|exe| {
            std::process::Command::new(exe)
                .arg(format!("{FLAG}={}", std::process::id()))
                .spawn()
        })
        .is_ok()
}

/// A plugin that watches every webview the app creates for its renderer
/// dying, so no individual window has to remember to.
pub fn plugin<R: Runtime>() -> tauri::plugin::TauriPlugin<R> {
    tauri::plugin::Builder::new("wint-recovery")
        .on_webview_ready(|webview| {
            #[cfg(windows)]
            {
                let webview = webview.clone();
                // `with_webview` runs inline when called on the main thread,
                // before this webview is in the runtime's map; from another
                // thread it is queued behind the creation that is under way.
                std::thread::spawn(move || watch(webview));
            }
            #[cfg(not(windows))]
            let _ = webview;
        })
        .build()
}

#[cfg(windows)]
fn watch<R: Runtime>(webview: tauri::Webview<R>) {
    let label = webview.label().to_string();
    let app = webview.app_handle().clone();
    let _ = webview.with_webview(move |platform| unsafe {
        use webview2_com::Microsoft::Web::WebView2::Win32::*;
        use webview2_com::ProcessFailedEventHandler;
        let Ok(core) = platform.controller().CoreWebView2() else {
            return;
        };
        let handler = ProcessFailedEventHandler::create(Box::new(move |sender, args| {
            let (Some(sender), Some(args)) = (sender, args) else {
                return Ok(());
            };
            let mut kind = COREWEBVIEW2_PROCESS_FAILED_KIND::default();
            args.ProcessFailedKind(&mut kind)?;
            if kind == COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED {
                restart_after_engine_loss(&app, &label);
            } else if kind == COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED
                || kind == COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_UNRESPONSIVE
            {
                let what = if kind == COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED {
                    "its page crashed"
                } else {
                    "its page stopped responding"
                };
                match may_reload(&label) {
                    Reload::Capped => crate::health::record(
                        "recovery",
                        format!("{label}: {what} again — left alone after {MAX_RELOADS} reloads"),
                    ),
                    Reload::JustDone => crate::health::record(
                        "recovery",
                        format!("{label}: {what} — already reloaded a moment ago"),
                    ),
                    Reload::Go => {
                    crate::health::record("recovery", format!("{label}: {what} — reloading it"));
                    let _ = sender.Reload();
                    // Shown by the reloaded page itself once it is back.
                    crate::faults::raise(
                        if kind == COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED {
                            "This window crashed and was reloaded"
                        } else {
                            "This window stopped responding and was reloaded"
                        },
                        "WinT reloaded it so you can carry on. Anything you had typed into it and not saved is gone.",
                        format!("{label}: {what}"),
                        Some(label.clone()),
                    );
                    }
                }
            } else {
                // GPU, utility and iframe processes: WebView2 brings those back
                // by itself, so they are only worth a line.
                crate::health::record(
                    "recovery",
                    format!("{label}: a WebView2 helper process exited (kind {})", kind.0),
                );
            }
            Ok(())
        }));
        let mut token = 0i64;
        let _ = core.add_ProcessFailed(&handler, &mut token);
    });
}

enum Reload {
    Go,
    /// Reloaded moments ago, by the other of the two paths that notice a
    /// stuck page: it is coming back already.
    JustDone,
    /// Reloaded `MAX_RELOADS` times inside `RELOAD_WINDOW`: it is not helping.
    Capped,
}
/// Reloads this close together are the same reload.
const RELOAD_SPACING: Duration = Duration::from_secs(10);

/// One record of reloads per page, for both ways a stuck page is noticed:
/// the engine saying its renderer is unresponsive, and the page's own pulse
/// going quiet. Each used to count on its own, so one freeze could be
/// reloaded twice and reported twice, and the cap took twice as long to bite.
fn may_reload(label: &str) -> Reload {
    use std::collections::HashMap;
    static RELOADS: Mutex<Option<HashMap<String, Vec<Instant>>>> = Mutex::new(None);
    let mut guard = RELOADS.lock().unwrap_or_else(|e| e.into_inner());
    let recent = guard.get_or_insert_with(HashMap::new).entry(label.to_string()).or_default();
    recent.retain(|at| at.elapsed() < RELOAD_WINDOW);
    if recent.last().is_some_and(|at| at.elapsed() < RELOAD_SPACING) {
        return Reload::JustDone;
    }
    if recent.len() >= MAX_RELOADS {
        return Reload::Capped;
    }
    recent.push(Instant::now());
    Reload::Go
}

/// A page that stopped pulsing (see `health::check_pages`): reload it, and
/// have it say so once it is back. False when it has been reloaded
/// `MAX_RELOADS` times inside `RELOAD_WINDOW` already, so reloading is not
/// helping and the caller should ask the user instead.
///
/// The reload goes through the engine, not the page's own script - that is
/// what is stuck - and is queued on the drawing thread, which `check_pages`
/// only runs while it is answering.
pub fn reload_stuck_page<R: Runtime>(app: &AppHandle<R>, label: &str, page: &str, secs: u64) -> bool {
    match may_reload(label) {
        Reload::Go => {}
        Reload::JustDone => return true,
        Reload::Capped => {
            crate::health::record(
                "recovery",
                format!("{label} ({page}): stuck again — left alone after {MAX_RELOADS} reloads"),
            );
            return false;
        }
    }
    let Some(webview) = app.get_webview(label) else {
        return true;
    };
    crate::health::record(
        "recovery",
        format!("{label} ({page}): no answer for {secs} s — reloading it"),
    );
    #[cfg(windows)]
    let _ = webview.with_webview(|platform| unsafe {
        if let Ok(core) = platform.controller().CoreWebView2() {
            let _ = core.Reload();
        }
    });
    #[cfg(not(windows))]
    let _ = webview;
    crate::faults::raise(
        "This window stopped responding and was reloaded",
        format!("It did not respond for {secs} seconds, so WinT reloaded it. Anything you had typed into it and not saved is gone."),
        format!("{label} ({page}): no pulse for {secs} s"),
        Some(label.to_string()),
    );
    true
}

/// The engine behind every window is gone; only a new process gets a new one.
/// Every webview reports it, so only the first report acts.
#[cfg(windows)]
fn restart_after_engine_loss<R: Runtime>(app: &AppHandle<R>, label: &str) {
    static ONCE: AtomicBool = AtomicBool::new(false);
    if ONCE.swap(true, Ordering::SeqCst) {
        return;
    }
    crate::health::record(
        "recovery",
        format!("{label}: the WebView2 engine exited — restarting WinT"),
    );
    app.request_restart();
}

/// The tray's "Restart WinT": the way back when something looks wrong and
/// nothing has crashed.
pub fn restart<R: Runtime>(app: &AppHandle<R>) {
    crate::health::record("recovery", "restart asked for from the tray");
    app.request_restart();
}
