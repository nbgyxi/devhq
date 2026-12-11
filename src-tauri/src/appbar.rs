//! The docked sidebar.
//!
//! A shell AppBar: the same Windows API Explorer's own taskbar uses. Docking
//! with `SHAppBarMessage` is what makes this more than a topmost window —
//! Windows shrinks the work area, so maximizing an application stops at the
//! sidebar instead of disappearing under it.
//!
//! The subclass that hears the shell's notifications belongs to the thread that
//! owns the window, so it is set and removed on the main thread. Nothing else
//! about the appbar has to be: the shell knows the bar by its handle, not by
//! the thread that asked. Every `SHAppBarMessage` is a blocking round trip into
//! Explorer with no timeout, so every one of them — registering, negotiating
//! the edge, removing, reading and setting the taskbar's auto-hide state — is
//! made on one appbar thread of its own (`on_appbar_thread`), in the order it
//! was asked for. The window thread only asks, and moves the window to the
//! rectangle the shell settled on when the answer is posted back
//! (`APPLY_PLACE`). An Explorer that is busy or hung then stalls that one
//! thread, not the rail. Building the webview goes off-thread like every other
//! window in the app.
//!
//! Two things must always be undone, or they outlive the process and leave a
//! broken desktop behind until the user logs out: the reserved work area
//! (`ABM_REMOVE`) and the taskbar's auto-hide state. `undock` does both, and
//! `teardown` is called from every path that ends the app.

use std::ffi::c_void;
use std::sync::atomic::{AtomicBool, AtomicI32, AtomicIsize, AtomicU32, AtomicU64, Ordering};
use std::sync::OnceLock;

use serde::Serialize;
use tauri::{AppHandle, LogicalPosition, LogicalSize, Manager, WebviewUrl, WebviewWindowBuilder};

use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, RECT, WPARAM};
use windows::Win32::Graphics::Gdi::{
    GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTOPRIMARY,
};
use windows::Win32::System::RemoteDesktop::{
    WTSRegisterSessionNotification, WTSUnRegisterSessionNotification, NOTIFY_FOR_THIS_SESSION,
};
use windows::Win32::UI::Accessibility::{SetWinEventHook, UnhookWinEvent, HWINEVENTHOOK};
use windows::Win32::UI::HiDpi::GetDpiForWindow;
use windows::Win32::UI::Shell::{
    DefSubclassProc, RemoveWindowSubclass, SHAppBarMessage, SetWindowSubclass, ABE_LEFT, ABE_RIGHT,
    ABM_GETSTATE, ABM_NEW, ABM_QUERYPOS, ABM_REMOVE, ABM_SETPOS, ABM_SETSTATE,
    ABM_WINDOWPOSCHANGED, ABN_FULLSCREENAPP, ABN_POSCHANGED, ABN_STATECHANGE, ABN_WINDOWARRANGE,
    ABS_ALWAYSONTOP, ABS_AUTOHIDE, APPBARDATA,
};
use windows::Win32::UI::WindowsAndMessaging::{
    ChangeWindowMessageFilterEx, FindWindowExW, FindWindowW, GetWindowLongW,
    GetWindowThreadProcessId, IsWindowVisible, PostMessageW, RegisterWindowMessageW, SetWindowPos,
    ShowWindowAsync, EVENT_OBJECT_SHOW, GWL_EXSTYLE, HWND_BOTTOM, HWND_TOPMOST, MSGFLT_ALLOW,
    OBJID_WINDOW, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER, SW_HIDE, SW_SHOWNA,
    WINEVENT_OUTOFCONTEXT, WM_APP, WM_DESTROY, WM_DISPLAYCHANGE, WM_DPICHANGED, WM_ENTERMENULOOP,
    WM_EXITMENULOOP, WM_WINDOWPOSCHANGED, WM_WTSSESSION_CHANGE, WS_EX_TOPMOST, WTS_SESSION_UNLOCK,
};

use windows::Win32::System::Threading::GetCurrentThreadId;

use crate::off_thread;

pub(crate) const SIDEBAR_LABEL: &str = "sidebar";

/// The private message the shell posts our appbar notifications to. It only
/// has to be unique within this window, and the window is ours alone.
const APPBAR_CALLBACK: u32 = WM_APP + 0x40;
const RECHECK_TASKBAR: u32 = WM_APP + 0x41;
/// Posted when the rail is found somewhere other than where `place` put it.
const REPLACE_RAIL: u32 = WM_APP + 0x42;
/// Posted by the appbar thread when the shell has agreed a rectangle for the
/// rail: the window thread moves it there (`apply_place`).
const APPLY_PLACE: u32 = WM_APP + 0x43;
const SUBCLASS_ID: usize = 0x5744;

/// Width in device-independent pixels, before the monitor's scaling.
const MIN_WIDTH: u32 = 48;
const MAX_WIDTH: u32 = 480;
const DEFAULT_WIDTH: u32 = 200;

/// The docked window, or 0 when nothing is docked. This is the single source
/// of truth for "are we an appbar right now", because the appbar registration
/// lives in the shell, not in this process.
static HOST: AtomicIsize = AtomicIsize::new(0);
static EDGE: AtomicU32 = AtomicU32::new(ABE_LEFT);
static WIDTH: AtomicU32 = AtomicU32::new(DEFAULT_WIDTH);
/// The taskbar's auto-hide state as we found it, so undocking can put it back.
/// `u32::MAX` means we have not touched it.
static TASKBAR_WAS: AtomicU32 = AtomicU32::new(u32::MAX);

/// True while the window thread is inside a menu's modal loop.
///
/// `SHAppBarMessage` is not a message — it is a blocking round trip into
/// Explorer, and it may only be made from a thread that is free to answer
/// Explorer back. A tracking menu is exactly when the window thread is not: it
/// has the mouse captured and the shell is busy with its own notification
/// area, so a call made from it went out and never returned, and the window
/// was dead for good. The calls are made on the appbar thread now, so the
/// window thread no longer waits on one; this is still kept because moving the
/// rail out from under an open menu is not something to do anyway.
///
/// So while a menu is up, the rail is not placed. What the shell asked for is
/// remembered and done when the menu closes.
static IN_MENU: AtomicBool = AtomicBool::new(false);
/// A shell notification that arrived while a menu was up.
static PLACE_DEFERRED: AtomicBool = AtomicBool::new(false);

/// True when the last `place` was pushed off the screen edge by the shell.
/// See `place`: a new push gets one re-registration, a lasting one is left be.
static PUSHED: AtomicBool = AtomicBool::new(false);

/// Where `place` last put the rail, left and right edge, in physical pixels.
static PLACED_LEFT: AtomicI32 = AtomicI32::new(i32::MIN);
static PLACED_RIGHT: AtomicI32 = AtomicI32::new(i32::MIN);
/// When the rail was last moved back (ms since start), so two parties that
/// both insist on a position cannot spin the window thread.
static LAST_REPLACE_MS: AtomicU64 = AtomicU64::new(0);

/// Whether the real taskbar should be auto-hidden while we hold the edge, as
/// the last dock or configure asked for. Remembered because a shell that has
/// just restarted brings its taskbar back visible, and the sidebar has to ask
/// again for what the user already chose.
static HIDE_TASKBAR: AtomicBool = AtomicBool::new(true);

/// Whether hiding the taskbar means hiding its own windows as well.
///
/// Auto-hide leaves the taskbar on screen, only slid off the edge, and
/// Explorer slides it straight back in for a pointer at the edge, the Windows
/// key — and any taskbar button asking for attention. That last one is why
/// this exists: a notification from Teams or Outlook pops the bar out over the
/// rail, and no appbar state can tell Explorer not to. A window hidden with
/// `SW_HIDE` cannot slide in at all.
///
/// The cost is that nothing reveals the bar while this is on, which is why the
/// tool page asks for it by name and says how to get the taskbar back.
static HIDE_COMPLETELY: AtomicBool = AtomicBool::new(false);

/// True while we are the ones holding the taskbar's windows hidden, so showing
/// them again never touches a taskbar somebody else hid.
static TRAY_HIDDEN: AtomicBool = AtomicBool::new(false);

/// The `EVENT_OBJECT_SHOW` hook that keeps the taskbar hidden, or 0.
///
/// Hiding the taskbar's window once is not enough, and this is why. Auto-hide
/// is not implemented by hiding anything: Explorer keeps the window visible and
/// slides it off the edge, and it decides to slide it back from a mouse hook of
/// its own that never asked whether the window was visible. The reveal is a
/// `SetWindowPos` with `SWP_SHOWWINDOW`, which undoes our `SW_HIDE` — so the
/// first time the pointer touched the old edge, the taskbar came back and
/// stayed back.
///
/// Nothing can stop Explorer from showing it. What this hook does is hear about
/// it the instant it happens and hide it again, which is the difference between
/// a taskbar that is gone and one that is gone until you brush the edge.
static TRAY_HOOK: AtomicIsize = AtomicIsize::new(0);

/// True while the slow re-check behind the hook is running.
static TRAY_WATCHDOG: AtomicBool = AtomicBool::new(false);

/// `TaskbarCreated`: the message a newly started Explorer broadcasts to every
/// top-level window. It is the only announcement that a new shell exists, and
/// registering the string is how a window gets to recognise it.
fn taskbar_created() -> u32 {
    static MSG: OnceLock<u32> = OnceLock::new();
    *MSG.get_or_init(|| unsafe { RegisterWindowMessageW(windows::core::w!("TaskbarCreated")) })
}

/// A broadcast from Explorer, which runs unelevated, is filtered out of an
/// elevated process unless the window asks for it by name. WinT can be run as
/// administrator, and a sidebar that silently never came back after a shell
/// restart would be the same bug either way.
unsafe fn allow_taskbar_created(hwnd: HWND) {
    let _ = ChangeWindowMessageFilterEx(hwnd, taskbar_created(), MSGFLT_ALLOW, None);
}

/// A new shell is up: whatever Explorer knew about this appbar died with the
/// old one. Registering again is the only way back — nothing is inherited,
/// and until it happens the reserved edge is gone and maximized windows run
/// underneath the rail.
///
/// This runs for any restart, not only the one the Clean Shell repair asks
/// for: an Explorer that crashed on its own leaves exactly the same hole.
unsafe fn reclaim(hwnd: HWND) {
    if HOST.load(Ordering::SeqCst) == 0 {
        return;
    }
    // The old registration is not removed first. `ABM_REMOVE` is a round trip
    // into the shell, and the shell it would be asking is the one that just
    // died or is still hanging — which is the call this file already warns
    // never comes back. The new Explorer has no record of us to clear.
    //
    // Registering is a round trip into the new Explorer, which is slowest to
    // answer right after it has started: it goes to the appbar thread, with
    // the placement that has to follow it.
    register_and_place(hwnd, "SHAppBarMessage ABM_NEW (shell restarted)");
    // The new shell's taskbar windows are new, and visible: hidden is not a
    // state Explorer inherits, so it has to be asked for again.
    if HIDE_TASKBAR.load(Ordering::SeqCst) {
        // The hook was set on the Explorer that has just died; it has to be
        // set again, on the new one.
        disarm_tray_watch();
        hide_taskbar_now(hwnd);
    }
}

#[derive(Serialize, serde::Deserialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
pub struct SidebarState {
    pub docked: bool,
    pub edge: String,
    pub width: u32,
    /// True while the real taskbar is auto-hidden, whoever set it that way.
    pub taskbar_auto_hidden: bool,
    /// True while the taskbar's own windows are hidden, so nothing — not even a
    /// notification — can slide it back in.
    pub taskbar_windows_hidden: bool,
}

fn state() -> SidebarState {
    SidebarState {
        docked: HOST.load(Ordering::SeqCst) != 0,
        edge: if EDGE.load(Ordering::SeqCst) == ABE_RIGHT {
            "right".into()
        } else {
            "left".into()
        },
        width: WIDTH.load(Ordering::SeqCst),
        // Read from the shell, not from what we remember doing: a taskbar the
        // user (or a crashed run) had already set to auto-hide is hidden too.
        taskbar_auto_hidden: unsafe { taskbar_state() } & ABS_AUTOHIDE != 0,
        taskbar_windows_hidden: unsafe {
            tray_windows()
                .first()
                .is_some_and(|hwnd| !IsWindowVisible(*hwnd).as_bool())
        },
    }
}

/// Every `SHAppBarMessage` in this file goes through here.
///
/// It is a blocking round trip into Explorer, and when it does not come back
/// the window is dead with nothing in flight to explain it. Naming the call
/// and the thread that made it is what turns that into a line in the log.
unsafe fn shell(message: u32, what: &'static str, data: &mut APPBARDATA) -> usize {
    let on_main = MAIN_THREAD.load(Ordering::SeqCst) == GetCurrentThreadId();
    let tracked = crate::health::native_started(what, on_main);
    let result = SHAppBarMessage(message, data);
    crate::health::native_finished(tracked);
    result
}

/// The thread that draws the window, noted the first time it docks, so a
/// blocking call can say which side of the rule it is on.
static MAIN_THREAD: AtomicU32 = AtomicU32::new(0);

/// A piece of work for the appbar thread.
type AppbarJob = Box<dyn FnOnce() + Send>;

/// Run `job` on the appbar thread, after everything asked of it before.
///
/// One thread, not one per call, because the order matters: registering has
/// to land before the first placement, a placement before the removal that
/// follows it, and setting the taskbar's state must not overtake putting it
/// back. A queue gives that for free; a thread per call would race.
///
/// The thread is started on first use and lives as long as the process. A job
/// that panics is caught, so one bad answer from the shell cannot take the
/// thread — and every later dock and undock with it — down. Returns false
/// only if the thread could not be started at all.
fn on_appbar_thread(job: impl FnOnce() + Send + 'static) -> bool {
    static QUEUE: OnceLock<Option<std::sync::mpsc::Sender<AppbarJob>>> = OnceLock::new();
    let queue = QUEUE.get_or_init(|| {
        let (send, receive) = std::sync::mpsc::channel::<AppbarJob>();
        std::thread::Builder::new()
            .name("wint-appbar".into())
            .spawn(move || {
                for job in receive {
                    let _ = std::panic::catch_unwind(std::panic::AssertUnwindSafe(job));
                }
            })
            .ok()
            .map(|_| send)
    });
    queue
        .as_ref()
        .is_some_and(|queue| queue.send(Box::new(job)).is_ok())
}

/// Run `job` on the appbar thread and wait for it, but never past `deadline`.
///
/// Only for the moments when waiting is the point: the app is exiting and the
/// taskbar and work area should still be given back if Explorer can take
/// them, or a command off the window thread wants to report the state after
/// the change it asked for. Returns whether the job finished in time.
fn on_appbar_thread_within(
    job: impl FnOnce() + Send + 'static,
    deadline: std::time::Duration,
) -> bool {
    let (done, finished) = std::sync::mpsc::channel();
    let queued = on_appbar_thread(move || {
        job();
        let _ = done.send(());
    });
    queued && finished.recv_timeout(deadline).is_ok()
}

/// How long the app waits, on its way out, for Explorer to take back the work
/// area and the taskbar. Long enough for a busy shell; short enough that a
/// hung one does not hold the exit hostage.
const EXIT_DEADLINE: std::time::Duration = std::time::Duration::from_millis(1500);

/// Register the bar with the shell, then place it — both on the appbar thread,
/// as one job so no other placement can slip in between.
unsafe fn register_and_place(hwnd: HWND, what: &'static str) {
    let raw = hwnd.0 as isize;
    on_appbar_thread(move || unsafe {
        if HOST.load(Ordering::SeqCst) != raw {
            return;
        }
        let hwnd = HWND(raw as *mut c_void);
        let mut data = appbar_data(hwnd);
        shell(ABM_NEW, what, &mut data);
        negotiate(hwnd);
    });
}

fn appbar_data(hwnd: HWND) -> APPBARDATA {
    APPBARDATA {
        cbSize: std::mem::size_of::<APPBARDATA>() as u32,
        hWnd: hwnd,
        uCallbackMessage: APPBAR_CALLBACK,
        ..Default::default()
    }
}

/// Tell the shell the bar has moved, without waiting for it to answer.
///
/// This one is only a nudge — nothing is read back — so it does not need
/// the drawing thread, and that thread must not be the one to block on it.
/// A drag or a resize sends a burst of these, so they settle into one call.
fn notify_pos_changed(hwnd: HWND) {
    static PENDING: AtomicBool = AtomicBool::new(false);
    if PENDING.swap(true, Ordering::SeqCst) {
        return;
    }
    let raw = hwnd.0 as isize;
    std::thread::Builder::new()
        .name("wint-appbar-pos".into())
        .spawn(move || {
            std::thread::sleep(std::time::Duration::from_millis(50));
            PENDING.store(false, Ordering::SeqCst);
            unsafe {
                use windows::Win32::UI::WindowsAndMessaging::IsWindow;
                let hwnd = HWND(raw as *mut c_void);
                if !IsWindow(Some(hwnd)).as_bool() {
                    return;
                }
                let mut data = appbar_data(hwnd);
                shell(
                    ABM_WINDOWPOSCHANGED,
                    "SHAppBarMessage ABM_WINDOWPOSCHANGED",
                    &mut data,
                );
            }
        })
        .ok();
}

/// Claim the edge and move the window onto it.
///
/// Called on the window thread, and returns at once: the negotiation with the
/// shell runs on the appbar thread (`negotiate`), and the window is moved when
/// its answer is posted back (`apply_place`). The shell sends these
/// notifications in bursts — a monitor change brings several at once — so a
/// request made while another is still waiting its turn is folded into it:
/// the one that runs reads the edge and width as they are by then.
unsafe fn place(hwnd: HWND) {
    if PLACE_QUEUED.swap(true, Ordering::SeqCst) {
        return;
    }
    let raw = hwnd.0 as isize;
    let queued = on_appbar_thread(move || {
        // Cleared before the work, not after: a request that arrives while
        // the shell is answering may carry a change this run did not see,
        // and has to get a run of its own.
        PLACE_QUEUED.store(false, Ordering::SeqCst);
        unsafe { negotiate(HWND(raw as *mut c_void)) };
    });
    if !queued {
        PLACE_QUEUED.store(false, Ordering::SeqCst);
    }
}

/// True while a placement is queued on the appbar thread and not yet started.
static PLACE_QUEUED: AtomicBool = AtomicBool::new(false);

/// The rectangle the shell last agreed to, waiting for the window thread to
/// move the rail onto it. Only ever held for the copy in or out.
static PLACE_RESULT: std::sync::Mutex<Option<RECT>> = std::sync::Mutex::new(None);

/// How many times `apply_place` has moved the rail, so `sidebar_open` can wait
/// — off the window thread — for the first placement before showing it.
static PLACED_COUNT: std::sync::Mutex<u64> = std::sync::Mutex::new(0);
static PLACED_SIGNAL: std::sync::Condvar = std::sync::Condvar::new();

/// Ask the shell for our edge: the appbar thread's half of `place`.
///
/// `ABM_QUERYPOS` lets the shell push us aside for appbars that were there
/// first; it is allowed to move the rectangle along the docking axis, so the
/// thickness is reapplied afterwards before `ABM_SETPOS` makes it final.
///
/// Blocks on Explorer: only ever run on the appbar thread.
unsafe fn negotiate(hwnd: HWND) {
    use windows::Win32::UI::WindowsAndMessaging::IsWindow;
    // Undocked, or docked again as another window, while this waited its
    // turn: the removal queued behind it is what counts now.
    if HOST.load(Ordering::SeqCst) != hwnd.0 as isize || !IsWindow(Some(hwnd)).as_bool() {
        return;
    }
    let edge = EDGE.load(Ordering::SeqCst);
    let dpi = match GetDpiForWindow(hwnd) {
        0 => 96,
        dpi => dpi,
    };
    let thickness = (WIDTH.load(Ordering::SeqCst) * dpi / 96) as i32;

    let mut monitor = MONITORINFO {
        cbSize: std::mem::size_of::<MONITORINFO>() as u32,
        ..Default::default()
    };
    if !GetMonitorInfoW(
        MonitorFromWindow(hwnd, MONITOR_DEFAULTTOPRIMARY),
        &mut monitor,
    )
    .as_bool()
    {
        return;
    }
    let screen = monitor.rcMonitor;

    let mut data = appbar_data(hwnd);
    data.uEdge = edge;
    data.rc = if edge == ABE_RIGHT {
        RECT {
            left: screen.right - thickness,
            top: screen.top,
            right: screen.right,
            bottom: screen.bottom,
        }
    } else {
        RECT {
            left: screen.left,
            top: screen.top,
            right: screen.left + thickness,
            bottom: screen.bottom,
        }
    };
    let wanted = data.rc;
    // QUERYPOS may move the rectangle along the docking axis to make room for
    // appbars that were there first; the thickness is reapplied before SETPOS,
    // which may move it again. Both answers count.
    let ask = |data: &mut APPBARDATA| -> (RECT, RECT) {
        data.rc = wanted;
        shell(ABM_QUERYPOS, "SHAppBarMessage ABM_QUERYPOS", data);
        let queried = data.rc;
        if edge == ABE_RIGHT {
            data.rc.left = data.rc.right - thickness;
        } else {
            data.rc.right = data.rc.left + thickness;
        }
        shell(ABM_SETPOS, "SHAppBarMessage ABM_SETPOS", data);
        (queried, data.rc)
    };
    let pushed = |rc: &RECT| {
        if edge == ABE_RIGHT {
            rc.right < wanted.right
        } else {
            rc.left > wanted.left
        }
    };
    // Explorer can keep a stale record of this bar and answer as if the strip
    // it already holds belonged to someone else. It happens when the taskbar
    // comes back from auto-hide: the rail moved in by its own width and left
    // an empty strip at the edge. A push that was not there last time gets
    // one fresh registration, which drops the stale record, and is asked
    // again. If the push survives that, another appbar really is at the edge
    // and the rail sits beside it - and later calls leave it alone, so two
    // appbars never trade re-registrations back and forth.
    let (queried, set) = ask(&mut data);
    if (pushed(&queried) || pushed(&set)) && !PUSHED.load(Ordering::SeqCst) {
        let mut fresh = appbar_data(hwnd);
        shell(ABM_REMOVE, "SHAppBarMessage ABM_REMOVE (stale position)", &mut fresh);
        shell(ABM_NEW, "SHAppBarMessage ABM_NEW (stale position)", &mut fresh);
        let (again_q, again_s) = ask(&mut data);
        let line = format!(
            "Explorer moved the rail off the screen edge: wanted {}..{}, QUERYPOS gave {}..{}, SETPOS {}..{}; after registering again {}..{} / {}..{}",
            wanted.left, wanted.right, queried.left, queried.right, set.left, set.right,
            again_q.left, again_q.right, again_s.left, again_s.right,
        );
        // Written from a thread of its own, so the next negotiation in the
        // queue does not wait on the log file.
        std::thread::spawn(move || crate::health::record("appbar", line));
    }
    PUSHED.store(pushed(&data.rc), Ordering::SeqCst);

    // The window itself is moved by the thread that owns it. Only the newest
    // answer matters, so a burst of them leaves one rectangle to apply.
    *PLACE_RESULT.lock().unwrap_or_else(|e| e.into_inner()) = Some(data.rc);
    let _ = PostMessageW(Some(hwnd), APPLY_PLACE, WPARAM(0), LPARAM(0));
}

/// Move the rail onto the rectangle the shell agreed to: the window thread's
/// half of `place`. Only user32 calls on our own window, nothing that waits.
unsafe fn apply_place(hwnd: HWND) {
    if HOST.load(Ordering::SeqCst) != hwnd.0 as isize {
        return;
    }
    // The answer came back while a menu opened: the rail stays put under it,
    // and is asked for afresh when the menu closes.
    if IN_MENU.load(Ordering::SeqCst) {
        PLACE_DEFERRED.store(true, Ordering::SeqCst);
        return;
    }
    let Some(rc) = PLACE_RESULT
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .take()
    else {
        return;
    };
    PLACED_LEFT.store(rc.left, Ordering::SeqCst);
    PLACED_RIGHT.store(rc.right, Ordering::SeqCst);
    // Asking for HWND_TOPMOST again does not just keep the rail topmost, it
    // raises it to the front of the topmost band — over the rail's own popup
    // menus, which are topmost windows too. The shell sends these
    // notifications every few seconds, so a menu would sink behind the bar
    // while it was still open. The z-order only needs setting when the window
    // is not topmost already.
    let topmost = GetWindowLongW(hwnd, GWL_EXSTYLE) as u32 & WS_EX_TOPMOST.0 != 0;
    let _ = SetWindowPos(
        hwnd,
        if topmost { None } else { Some(HWND_TOPMOST) },
        rc.left,
        rc.top,
        rc.right - rc.left,
        rc.bottom - rc.top,
        if topmost {
            SWP_NOACTIVATE | SWP_NOZORDER
        } else {
            SWP_NOACTIVATE
        },
    );
    *PLACED_COUNT.lock().unwrap_or_else(|e| e.into_inner()) += 1;
    PLACED_SIGNAL.notify_all();
}

/// How many placements have been applied so far; see `wait_for_placement`.
fn placements() -> u64 {
    *PLACED_COUNT.lock().unwrap_or_else(|e| e.into_inner())
}

/// Block until a placement after `seen` has been applied, or `deadline` has
/// passed. Never on the window thread: it is the one that applies them.
fn wait_for_placement(seen: u64, deadline: std::time::Duration) {
    let count = PLACED_COUNT.lock().unwrap_or_else(|e| e.into_inner());
    let _ = PLACED_SIGNAL.wait_timeout_while(count, deadline, |count| *count == seen);
}

/// Put a window of ours back somewhere it can actually be seen, and say
/// whether it had to be moved.
///
/// Showing a window is not the same as being able to see it. A window left on
/// a monitor that was then unplugged - a laptop undocked, a second screen
/// switched off, a remote session resized - keeps the coordinates it had, and
/// those coordinates belong to no screen any more. Windows does not correct
/// them, and neither does restarting Explorer: the position is the window's
/// own. The result is a WinT that shows and hides and takes focus exactly as
/// it is told while never appearing anywhere.
///
/// Two things count as lost: no monitor covers any part of the window, or what
/// does overlap one is too small a sliver to grab with the mouse. A maximized
/// window is restored first, because `SetWindowPos` on a maximized window
/// leaves it in a half-maximized state.
///
/// A window shrunk below `min_wide` x `min_tall` counts as lost as well, and
/// comes back at `wide` x `tall` - all four in logical pixels, scaled by the
/// window's own DPI here. A minimized window is left alone: its rectangle is
/// the parked stub Windows keeps for it, not the box it will restore to, and
/// "rescuing" that is what used to bring WinT back the size of a stamp.
pub(crate) unsafe fn ensure_on_screen(
    hwnd: HWND,
    wide: i32,
    tall: i32,
    min_wide: i32,
    min_tall: i32,
) -> bool {
    use windows::Win32::Graphics::Gdi::{
        MonitorFromRect, MONITOR_DEFAULTTONEAREST, MONITOR_DEFAULTTONULL,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        GetWindowRect, IsIconic, IsZoomed, ShowWindow, SW_RESTORE,
    };

    if IsIconic(hwnd).as_bool() {
        return false;
    }
    let dpi = match GetDpiForWindow(hwnd) {
        0 => 96,
        dpi => dpi as i32,
    };
    let scaled = |logical: i32| logical * dpi / 96;
    let mut rect = RECT::default();
    if GetWindowRect(hwnd, &mut rect).is_err() {
        return false;
    }
    let mut info = MONITORINFO {
        cbSize: std::mem::size_of::<MONITORINFO>() as u32,
        ..Default::default()
    };
    let nearest = MonitorFromRect(&rect, MONITOR_DEFAULTTONEAREST);
    if !GetMonitorInfoW(nearest, &mut info).as_bool() {
        return false;
    }
    let work = info.rcWork;
    let seen_wide = rect.right.min(work.right) - rect.left.max(work.left);
    let seen_tall = rect.bottom.min(work.bottom) - rect.top.max(work.top);
    let zoomed = IsZoomed(hwnd).as_bool();
    let shrunk = !zoomed
        && (rect.right - rect.left < scaled(min_wide) || rect.bottom - rect.top < scaled(min_tall));
    let lost = MonitorFromRect(&rect, MONITOR_DEFAULTTONULL).is_invalid()
        || seen_wide < 120
        || seen_tall < 48
        || shrunk;
    if !lost {
        return false;
    }
    if zoomed {
        let _ = ShowWindow(hwnd, SW_RESTORE);
        if GetWindowRect(hwnd, &mut rect).is_err() {
            return false;
        }
    }
    let (room_wide, room_tall) = (work.right - work.left, work.bottom - work.top);
    // Too small to be the size anybody left it at: start over at the default.
    let (mut width, mut height) = (rect.right - rect.left, rect.bottom - rect.top);
    if width < scaled(min_wide) || height < scaled(min_tall) {
        (width, height) = (scaled(wide), scaled(tall));
    }
    let width = width.min(room_wide).max(1);
    let height = height.min(room_tall).max(1);
    let _ = SetWindowPos(
        hwnd,
        None,
        work.left + ((room_wide - width) / 2).max(0),
        work.top + ((room_tall - height) / 2).max(0),
        width,
        height,
        SWP_NOZORDER,
    );
    true
}

/// Read the real taskbar's auto-hide / always-on-top state.
///
/// Blocks on Explorer, and has been seen to for 7.9 s: only on the appbar
/// thread or another thread of its own, never the window thread.
unsafe fn taskbar_state() -> u32 {
    let mut data = APPBARDATA {
        cbSize: std::mem::size_of::<APPBARDATA>() as u32,
        ..Default::default()
    };
    shell(ABM_GETSTATE, "SHAppBarMessage ABM_GETSTATE", &mut data) as u32
}

/// Set it. Blocks on Explorer exactly as reading it does.
unsafe fn set_taskbar_state(value: u32) {
    let mut data = APPBARDATA {
        cbSize: std::mem::size_of::<APPBARDATA>() as u32,
        lParam: LPARAM(value as isize),
        ..Default::default()
    };
    shell(ABM_SETSTATE, "SHAppBarMessage ABM_SETSTATE", &mut data);
}

/// Make sure the real taskbar is auto-hidden, from the appbar thread.
///
/// Reading and setting the taskbar's state are `SHAppBarMessage` round trips
/// into Explorer with no timeout, and neither needs our window: the taskbar
/// is addressed, not the appbar. They were made from the drawing thread on
/// every `ABN_STATECHANGE`, every unlock and every two-second re-check, so a
/// moment of Explorer being busy froze the rail for as long as Explorer took
/// (7.9 s in one health log, stuck in `ABM_GETSTATE`).
///
/// They share the appbar thread with everything else that talks to the shell,
/// so a re-check can never overtake an undock putting the taskbar back. Only
/// one waits its turn at a time: if Explorer is hung, the re-checks that follow
/// are folded into the one already queued rather than piling up behind it.
fn reassert_auto_hide() {
    static QUEUED: AtomicBool = AtomicBool::new(false);
    if QUEUED.swap(true, Ordering::SeqCst) {
        return;
    }
    let queued = on_appbar_thread(|| {
        QUEUED.store(false, Ordering::SeqCst);
        // Docking may have ended, or the setting changed, while this waited
        // its turn. Undocking queues putting the taskbar back behind this;
        // hiding it again would undo that.
        if HOST.load(Ordering::SeqCst) != 0 && HIDE_TASKBAR.load(Ordering::SeqCst) {
            unsafe { auto_hide_taskbar() };
        }
    });
    if !queued {
        QUEUED.store(false, Ordering::SeqCst);
    }
}

/// Ask the real taskbar to auto-hide, remembering what it was so undocking can
/// put it back. A taskbar that is already auto-hidden is left alone.
///
/// Blocks on Explorer: never call this from the drawing thread — go through
/// `reassert_auto_hide`, or run it on the appbar thread.
unsafe fn auto_hide_taskbar() {
    let now = taskbar_state();
    if now & ABS_AUTOHIDE != 0 {
        return;
    }
    remember_original(now);
    set_taskbar_state(now | ABS_AUTOHIDE | ABS_ALWAYSONTOP);
}

/// Every window the shell draws a taskbar in: the primary one, then one
/// `Shell_SecondaryTrayWnd` per additional monitor. Looked up every time
/// rather than remembered, because Explorer destroys and recreates the lot
/// whenever it restarts or a monitor is added.
unsafe fn tray_windows() -> Vec<HWND> {
    let mut found = Vec::new();
    if let Ok(primary) = FindWindowW(windows::core::w!("Shell_TrayWnd"), None) {
        found.push(primary);
    }
    let mut previous = None;
    while let Ok(next) = FindWindowExW(
        None,
        previous,
        windows::core::w!("Shell_SecondaryTrayWnd"),
        None,
    ) {
        found.push(next);
        previous = Some(next);
    }
    found
}

/// Hide the taskbar's own windows, so no notification can slide it back in.
///
/// `ShowWindowAsync`, never `ShowWindow`: these windows belong to Explorer,
/// and showing another process's window sends it messages and waits — the one
/// thing this file exists to keep off the drawing thread. The async form only
/// posts.
unsafe fn hide_tray_windows() {
    if !TRAY_HIDDEN.swap(true, Ordering::SeqCst) {
        remember_tray_hidden(true);
    }
    for hwnd in tray_windows() {
        if IsWindowVisible(hwnd).as_bool() {
            let _ = ShowWindowAsync(hwnd, SW_HIDE);
        }
    }
}

/// Hear about the taskbar being shown, and hide it again.
///
/// Out-of-context, so this runs on the thread that set the hook as an ordinary
/// dispatched message, and `ShowWindowAsync` only posts: nothing here waits on
/// Explorer. The event is filtered to Explorer's process, so this is not woken
/// by every window on the desktop.
unsafe extern "system" fn tray_shown(
    _hook: HWINEVENTHOOK,
    event: u32,
    hwnd: HWND,
    id_object: i32,
    id_child: i32,
    _thread: u32,
    _time: u32,
) {
    if event != EVENT_OBJECT_SHOW || id_object != OBJID_WINDOW.0 || id_child != 0 {
        return;
    }
    if !HIDE_COMPLETELY.load(Ordering::SeqCst) || HOST.load(Ordering::SeqCst) == 0 {
        return;
    }
    if tray_windows().contains(&hwnd) {
        let _ = ShowWindowAsync(hwnd, SW_HIDE);
    }
}

/// Start listening, from the thread that owns the window and therefore the
/// message loop the hook is delivered through.
unsafe fn arm_tray_watch(hwnd: HWND) {
    if TRAY_HOOK.load(Ordering::SeqCst) != 0 {
        return;
    }
    let mut explorer = 0;
    let Some(tray) = tray_windows().first().copied() else {
        return;
    };
    GetWindowThreadProcessId(tray, Some(&mut explorer));
    if explorer == 0 {
        return;
    }
    let hook = SetWinEventHook(
        EVENT_OBJECT_SHOW,
        EVENT_OBJECT_SHOW,
        None,
        Some(tray_shown),
        explorer,
        0,
        WINEVENT_OUTOFCONTEXT,
    );
    TRAY_HOOK.store(hook.0 as isize, Ordering::SeqCst);
    start_tray_watchdog(hwnd);
}

/// Stop listening. Must run on the thread that armed it.
unsafe fn disarm_tray_watch() {
    let hook = TRAY_HOOK.swap(0, Ordering::SeqCst);
    if hook != 0 {
        let _ = UnhookWinEvent(HWINEVENTHOOK(hook as *mut c_void));
    }
}

/// The belt to the hook's braces: a slow re-check, in case a show event is
/// missed or Explorer was replaced between the restart and the re-arm. It only
/// posts `RECHECK_TASKBAR` — every decision stays on the window thread, and
/// the thread ends as soon as the taskbar is no longer ours to hide.
fn start_tray_watchdog(hwnd: HWND) {
    if TRAY_WATCHDOG.swap(true, Ordering::SeqCst) {
        return;
    }
    let raw = hwnd.0 as isize;
    std::thread::Builder::new()
        .name("wint-taskbar-watch".into())
        .spawn(move || {
            loop {
                std::thread::sleep(std::time::Duration::from_secs(2));
                if !HIDE_COMPLETELY.load(Ordering::SeqCst) || HOST.load(Ordering::SeqCst) != raw {
                    break;
                }
                unsafe {
                    let _ = PostMessageW(
                        Some(HWND(raw as *mut c_void)),
                        RECHECK_TASKBAR,
                        WPARAM(0),
                        LPARAM(0),
                    );
                }
            }
            TRAY_WATCHDOG.store(false, Ordering::SeqCst);
        })
        .ok();
}

/// Give the taskbar's windows back, if they are hidden because we hid them.
/// `SW_SHOWNA` rather than `SW_SHOW`: the taskbar coming back must not take
/// the focus away from whatever the user is typing into.
unsafe fn show_tray_windows() {
    disarm_tray_watch();
    if !TRAY_HIDDEN.swap(false, Ordering::SeqCst) {
        return;
    }
    for hwnd in tray_windows() {
        let _ = ShowWindowAsync(hwnd, SW_SHOWNA);
    }
    remember_tray_hidden(false);
}

/// Hide the taskbar the way the current setting asks. Auto-hide always, so the
/// work area is ours either way — hiding the window alone would leave the
/// strip it used to occupy reserved and empty — and the windows themselves
/// when the user asked for the complete hide.
unsafe fn hide_taskbar_now(hwnd: HWND) {
    // Off-thread: this also runs when a restarted Explorer announces itself,
    // which is exactly when it is slowest to answer.
    reassert_auto_hide();
    if HIDE_COMPLETELY.load(Ordering::SeqCst) {
        hide_tray_windows();
        // After hiding, not before: the hook would otherwise hear our own
        // window being shown by whatever came before it.
        arm_tray_watch(hwnd);
    } else {
        show_tray_windows();
    }
}

/// Windows can clear auto-hide while restoring Explorer after lock or sleep.
/// Reassert only the state WinT owns; otherwise the user's taskbar preference
/// remains untouched.
unsafe fn ensure_taskbar_hidden(hwnd: HWND) {
    if !HIDE_TASKBAR.load(Ordering::SeqCst) {
        return;
    }
    reassert_auto_hide();
    // Explorer shows its taskbar windows again after an unlock even when
    // nothing cleared auto-hide, so this is checked on its own.
    if HIDE_COMPLETELY.load(Ordering::SeqCst) {
        hide_tray_windows();
        arm_tray_watch(hwnd);
    }
}

/// Explorer may apply its saved taskbar state just after the unlock message,
/// so check after that restore has had a moment to settle.
fn recheck_taskbar_after_unlock(hwnd: HWND) {
    let raw = hwnd.0 as isize;
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(750));
        unsafe {
            let _ = PostMessageW(
                Some(HWND(raw as *mut c_void)),
                RECHECK_TASKBAR,
                WPARAM(0),
                LPARAM(0),
            );
        }
    });
}

/// Bring the real taskbar back now, even if it was auto-hidden before we came
/// along. What it was is remembered, so undocking still puts it back.
///
/// The taskbar's windows are shown here, on the window thread that hid them
/// (the hook that keeps them hidden is unhooked from that thread). Its
/// auto-hide state is read and set on the appbar thread.
unsafe fn show_taskbar() {
    show_tray_windows();
    on_appbar_thread(|| unsafe {
        let now = taskbar_state();
        if now & ABS_AUTOHIDE == 0 {
            return;
        }
        remember_original(now);
        set_taskbar_state(now & !ABS_AUTOHIDE);
    });
}

/// The first change we make records the user's own state; later ones keep it.
fn remember_original(now: u32) {
    if TASKBAR_WAS
        .compare_exchange(u32::MAX, now, Ordering::SeqCst, Ordering::SeqCst)
        .is_ok()
    {
        remember_taskbar(now);
    }
}

/// Put the taskbar back the way the user had it before we touched it.
///
/// The windows come back here, on the window thread that hid them. The
/// auto-hide state goes back on the appbar thread, and what it was is read
/// there too: queued behind any check that was still waiting its turn, so a
/// hide that was asked for earlier can neither undo this afterwards nor slip
/// its "what it was" past it. A caller on its way out waits for the appbar
/// thread to drain (`on_appbar_thread_within`), which includes this.
unsafe fn restore_taskbar() {
    show_tray_windows();
    on_appbar_thread(|| unsafe {
        let was = TASKBAR_WAS.swap(u32::MAX, Ordering::SeqCst);
        if was == u32::MAX {
            return;
        }
        set_taskbar_state(was);
        // The note is cleared only once the state is really back, so an exit
        // that cuts this short leaves it for the next start to recover from.
        if let Some(note) = taskbar_note() {
            let _ = std::fs::remove_file(note);
        }
    });
}

/// Where the taskbar's original state is written down while we have it hidden.
/// Memory alone is not enough: a crash, a kill from Task Manager or a dev
/// rebuild ends the process without undocking, the taskbar stays auto-hidden,
/// and the next dock would take that for the user's own choice and never undo
/// it. With the note on disk, the next start puts the taskbar back.
fn taskbar_note() -> Option<std::path::PathBuf> {
    let local = std::env::var_os("LOCALAPPDATA")?;
    Some(
        std::path::PathBuf::from(local)
            .join("WinT")
            .join("runtime")
            .join("sidebar-taskbar"),
    )
}

/// Write the note. Called from the appbar thread — the only place the
/// taskbar's state is changed — so the file is written in place, before the
/// state it protects is set.
fn remember_taskbar(was: u32) {
    let Some(note) = taskbar_note() else { return };
    if let Some(dir) = note.parent() {
        let _ = std::fs::create_dir_all(dir);
    }
    let _ = std::fs::write(&note, was.to_string());
}

/// Where the note that we hid the taskbar's windows is written down.
///
/// The state note above exists because auto-hide outlives the process. This one
/// exists for the opposite reason: hidden windows do *not* outlive a shell
/// restart or a sign-out, so a user whose WinT died with the taskbar hidden can
/// always get it back with Ctrl+Shift+Esc → restart Windows Explorer, or a
/// reboot. This note closes the gap in between — a crash the user answers by
/// starting WinT again, which then puts the taskbar back before anything else.
fn tray_note() -> Option<std::path::PathBuf> {
    let local = std::env::var_os("LOCALAPPDATA")?;
    Some(
        std::path::PathBuf::from(local)
            .join("WinT")
            .join("runtime")
            .join("sidebar-taskbar-hidden"),
    )
}

/// Write or clear the note, off the window thread like its sibling.
fn remember_tray_hidden(hidden: bool) {
    std::thread::spawn(move || {
        let Some(note) = tray_note() else { return };
        if hidden {
            if let Some(dir) = note.parent() {
                let _ = std::fs::create_dir_all(dir);
            }
            let _ = std::fs::write(&note, "1");
        } else {
            let _ = std::fs::remove_file(&note);
        }
    });
}

/// Run once at startup, off the main thread: if a previous run hid the taskbar
/// and never got to put it back, put it back now — both the auto-hide state it
/// changed and any taskbar window it left hidden.
pub(crate) fn recover_taskbar() {
    recover_taskbar_state();
    recover_tray_windows();
}

fn recover_taskbar_state() {
    let Some(note) = taskbar_note() else { return };
    let Ok(text) = std::fs::read_to_string(&note) else {
        return;
    };
    if let Ok(was) = text.trim().parse::<u32>() {
        if HOST.load(Ordering::SeqCst) == 0 && TASKBAR_WAS.load(Ordering::SeqCst) == u32::MAX {
            unsafe { set_taskbar_state(was) };
        }
    }
    let _ = std::fs::remove_file(&note);
}

/// A taskbar left hidden by a run that crashed. Shown unconditionally: the note
/// is only ever written while WinT holds it hidden, and this run does not hold
/// it yet.
fn recover_tray_windows() {
    let Some(note) = tray_note() else { return };
    if !note.exists() {
        return;
    }
    if HOST.load(Ordering::SeqCst) == 0 && !TRAY_HIDDEN.load(Ordering::SeqCst) {
        unsafe {
            for hwnd in tray_windows() {
                let _ = ShowWindowAsync(hwnd, SW_SHOWNA);
            }
        }
    }
    let _ = std::fs::remove_file(&note);
}

/// Save JSON so that losing power halfway through cannot lose the settings.
///
/// A plain `fs::write` truncates the file first and leaves the contents in a
/// cache: a crash, a hard restart or a machine that goes down between the two
/// left `sidebar-settings.json` on disk as zero bytes, which reads back as "no
/// settings" and is how the rail's settings went missing without anyone
/// touching them. The new contents go to a temporary file and all the way to
/// the platter before anything replaces the old file, and the last good copy
/// is kept beside it as `.bak` for the case where the file itself is lost.
fn save_json_durably(file: &std::path::Path, text: &str) -> Result<(), String> {
    use std::io::Write;
    if let Some(dir) = file.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let temporary = file.with_extension("tmp");
    {
        let mut handle = std::fs::File::create(&temporary).map_err(|e| e.to_string())?;
        handle.write_all(text.as_bytes()).map_err(|e| e.to_string())?;
        // The rename can land while the contents are still only in a cache, so
        // the bytes are forced down before the rename is allowed to happen.
        handle.sync_all().map_err(|e| e.to_string())?;
    }
    // Keep the copy that is about to be replaced, but only if it is readable:
    // a half-written file must never become the backup.
    if load_json_file(file).is_some() {
        let _ = std::fs::copy(file, file.with_extension("bak"));
    }
    // Atomic on NTFS, so an interrupted save leaves the previous file whole.
    std::fs::rename(&temporary, file).map_err(|e| e.to_string())
}

/// Read one of those files back, falling back to the `.bak` beside it when the
/// file is missing or does not parse.
fn load_json_durably(file: &std::path::Path) -> Option<serde_json::Value> {
    load_json_file(file).or_else(|| load_json_file(&file.with_extension("bak")))
}

fn load_json_file(file: &std::path::Path) -> Option<serde_json::Value> {
    let text = std::fs::read_to_string(file).ok()?;
    serde_json::from_str(&text).ok()
}

/// Where the last edge and width are kept, so a dock at startup comes back
/// where the user left it.
fn geometry_file() -> Option<std::path::PathBuf> {
    let local = std::env::var_os("LOCALAPPDATA")?;
    Some(
        std::path::PathBuf::from(local)
            .join("WinT")
            .join("sidebar-dock.json"),
    )
}

fn remember_geometry(edge: String, width: u32) {
    std::thread::spawn(move || {
        let Some(file) = geometry_file() else { return };
        let _ = save_json_durably(
            &file,
            &serde_json::json!({ "edge": edge, "width": width }).to_string(),
        );
    });
}

/// Run once at startup, off the main thread: put back the last edge and width,
/// and dock straight away when "Dock when WinT starts" is on. The taskbar is
/// recovered first, so a run that died with it hidden is not mistaken for the
/// user's own choice.
pub(crate) fn dock_at_start(app: AppHandle) {
    std::thread::spawn(move || {
        recover_taskbar();
        if load_settings()["dockOnStart"].as_bool() != Some(true) {
            return;
        }
        dock_with_saved_settings(app);
    });
}

/// Dock again after the rail's process ended while docked. See `rail.rs`.
pub(crate) fn dock_again(app: AppHandle) {
    std::thread::spawn(move || dock_with_saved_settings(app));
}

/// Dock, as the saved settings ask, from a thread that may wait. The edge and
/// width come from the rail's own `restore_geometry`.
fn dock_with_saved_settings(app: AppHandle) {
    let settings = load_settings();
    let hide = settings["hideTaskbar"].as_bool().unwrap_or(true);
    let completely = settings["hideTaskbarCompletely"].as_bool().unwrap_or(false);
    if let Err(error) = tauri::async_runtime::block_on(sidebar_open(
        app,
        None,
        None,
        Some(hide),
        Some(completely),
    )) {
        crate::health::record("rail", format!("could not dock the sidebar: {error}"));
    }
}

/// Put back the edge and width the rail was last left at. Run by the rail's
/// process as it starts.
pub(crate) fn restore_geometry() {
    if let Some(saved) = geometry_file().and_then(|file| load_json_durably(&file)) {
        apply(
            saved["edge"].as_str().map(str::to_string),
            saved["width"].as_u64().map(|width| width as u32),
        );
    }
}

/// Open the Start menu, exactly as pressing the Windows key does.
#[tauri::command]
pub async fn sidebar_start_menu() {
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_KEYUP, VK_LWIN,
    };
    let key = |flags| INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 {
            ki: KEYBDINPUT {
                wVk: VK_LWIN,
                dwFlags: flags,
                ..Default::default()
            },
        },
    };
    let inputs = [key(Default::default()), key(KEYEVENTF_KEYUP)];
    unsafe {
        SendInput(&inputs, std::mem::size_of::<INPUT>() as i32);
    }
}

/// Open the notification area's "Show hidden icons" flyout. Win+B puts the
/// keyboard focus on that chevron, and Enter opens it - the same keys a user
/// would press. The shell needs a moment to move focus before Enter lands, so
/// this runs on a thread of its own rather than holding the caller.
#[tauri::command]
pub async fn sidebar_hidden_icons() {
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_KEYUP, VIRTUAL_KEY, VK_B,
        VK_LWIN, VK_RETURN,
    };
    let key = |vk: VIRTUAL_KEY, up: bool| INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 {
            ki: KEYBDINPUT {
                wVk: vk,
                dwFlags: if up {
                    KEYEVENTF_KEYUP
                } else {
                    Default::default()
                },
                ..Default::default()
            },
        },
    };
    std::thread::spawn(move || unsafe {
        let focus = [
            key(VK_LWIN, false),
            key(VK_B, false),
            key(VK_B, true),
            key(VK_LWIN, true),
        ];
        SendInput(&focus, std::mem::size_of::<INPUT>() as i32);
        std::thread::sleep(std::time::Duration::from_millis(150));
        let open = [key(VK_RETURN, false), key(VK_RETURN, true)];
        SendInput(&open, std::mem::size_of::<INPUT>() as i32);
    });
}

/// Everything the shell tells an appbar about, and nothing else. This runs on
/// the thread that draws the window, so it may only send messages — never do
/// work, never call back into the webview.
unsafe extern "system" fn sidebar_proc(
    hwnd: HWND,
    msg: u32,
    wparam: WPARAM,
    lparam: LPARAM,
    _id: usize,
    _data: usize,
) -> LRESULT {
    // Registered at run time, so it cannot be a match arm.
    if msg == taskbar_created() {
        reclaim(hwnd);
        return DefSubclassProc(hwnd, msg, wparam, lparam);
    }
    match msg {
        APPBAR_CALLBACK => {
            match wparam.0 as u32 {
                // Another appbar appeared, moved or resized: re-claim our edge.
                // `place` only queues the question for the appbar thread, but
                // while a menu is up it waits for the menu instead: moving the
                // bar out from under an open menu is not something to do.
                ABN_POSCHANGED | ABN_WINDOWARRANGE | ABN_STATECHANGE => {
                    if wparam.0 as u32 == ABN_STATECHANGE {
                        ensure_taskbar_hidden(hwnd);
                    }
                    if IN_MENU.load(Ordering::SeqCst) {
                        PLACE_DEFERRED.store(true, Ordering::SeqCst);
                    } else {
                        place(hwnd);
                    }
                }
                // A game or a video went fullscreen. Staying topmost would draw
                // this bar over it, so drop to the bottom until it comes back.
                ABN_FULLSCREENAPP => {
                    let insert_after = if lparam.0 == 0 {
                        HWND_TOPMOST
                    } else {
                        HWND_BOTTOM
                    };
                    let _ = SetWindowPos(
                        hwnd,
                        Some(insert_after),
                        0,
                        0,
                        0,
                        0,
                        SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
                    );
                }
                _ => {}
            }
            return LRESULT(0);
        }
        // A monitor was added, removed, rescaled or re-resolutioned; the edge
        // we are docked to has moved underneath us.
        WM_DISPLAYCHANGE | WM_DPICHANGED => {
            if IN_MENU.load(Ordering::SeqCst) {
                PLACE_DEFERRED.store(true, Ordering::SeqCst);
            } else {
                place(hwnd);
            }
        }
        WM_WTSSESSION_CHANGE if wparam.0 as u32 == WTS_SESSION_UNLOCK => {
            recheck_taskbar_after_unlock(hwnd);
        }
        RECHECK_TASKBAR => ensure_taskbar_hidden(hwnd),
        WM_WINDOWPOSCHANGED => {
            notify_pos_changed(hwnd);
            moved_by_someone_else(hwnd);
        }
        REPLACE_RAIL => {
            if IN_MENU.load(Ordering::SeqCst) {
                PLACE_DEFERRED.store(true, Ordering::SeqCst);
            } else {
                place(hwnd);
            }
        }
        // The appbar thread has the shell's answer: move the rail onto it.
        APPLY_PLACE => {
            apply_place(hwnd);
            return LRESULT(0);
        }
        // A menu is opening. Every menu on the rail goes through here,
        // including the one a right-click on a tray icon opens, which is
        // where this thread and Explorer used to meet head on.
        WM_ENTERMENULOOP => IN_MENU.store(true, Ordering::SeqCst),
        WM_EXITMENULOOP => {
            IN_MENU.store(false, Ordering::SeqCst);
            if PLACE_DEFERRED.swap(false, Ordering::SeqCst) {
                place(hwnd);
            }
        }
        // The window is going away without anyone calling `sidebar_close` —
        // the app is exiting, or the webview died. Give the work area back,
        // and wait a moment for Explorer to take it: a process that exits
        // first leaves the edge reserved until the user logs out.
        WM_DESTROY => undock(hwnd, Some(EXIT_DEADLINE)),
        _ => {}
    }
    DefSubclassProc(hwnd, msg, wparam, lparam)
}

/// The rail is docked, so nothing but `place` should move it. When it turns
/// up somewhere else anyway - showing the taskbar again has done this, leaving
/// an empty strip at the screen edge - say so in the log and put it back. At
/// most once a second, so a second party that keeps moving it cannot turn this
/// into a loop.
unsafe fn moved_by_someone_else(hwnd: HWND) {
    use windows::Win32::UI::WindowsAndMessaging::GetWindowRect;
    let (left, right) = (PLACED_LEFT.load(Ordering::SeqCst), PLACED_RIGHT.load(Ordering::SeqCst));
    if HOST.load(Ordering::SeqCst) == 0 || left == i32::MIN {
        return;
    }
    let mut rect = RECT::default();
    if GetWindowRect(hwnd, &mut rect).is_err() || (rect.left == left && rect.right == right) {
        return;
    }
    static START: OnceLock<std::time::Instant> = OnceLock::new();
    let now = START.get_or_init(std::time::Instant::now).elapsed().as_millis() as u64 + 1;
    let last = LAST_REPLACE_MS.load(Ordering::SeqCst);
    if last != 0 && now - last < 1000 {
        return;
    }
    LAST_REPLACE_MS.store(now, Ordering::SeqCst);
    let line = format!(
        "the rail was moved to {}..{} after it was placed at {}..{}; placing it again",
        rect.left, rect.right, left, right
    );
    std::thread::spawn(move || crate::health::record("appbar", line));
    let _ = PostMessageW(Some(hwnd), REPLACE_RAIL, WPARAM(0), LPARAM(0));
}

/// Stop being an appbar: give the edge back and put the taskbar back.
///
/// The subclass and the session notification are undone here, on the window
/// thread that set them. Telling the shell — `ABM_REMOVE`, then the taskbar's
/// old state — is queued on the appbar thread, behind any placement still
/// waiting there, so nothing queued earlier can claim the edge again after it
/// was given back. `wait` is for the ways out of the app: the window thread
/// then waits for Explorer, but no longer than that, so the taskbar and the
/// work area still come back when the shell can take them and a hung shell
/// cannot hold the exit.
unsafe fn undock(hwnd: HWND, wait: Option<std::time::Duration>) {
    if HOST.swap(0, Ordering::SeqCst) == 0 {
        return;
    }
    let _ = WTSUnRegisterSessionNotification(hwnd);
    let _ = RemoveWindowSubclass(hwnd, Some(sidebar_proc), SUBCLASS_ID);
    let raw = hwnd.0 as isize;
    on_appbar_thread(move || unsafe {
        let mut data = appbar_data(HWND(raw as *mut c_void));
        shell(ABM_REMOVE, "SHAppBarMessage ABM_REMOVE", &mut data);
    });
    restore_taskbar();
    if let Some(deadline) = wait {
        // Everything above is queued in order; an empty job behind it
        // finishes when they have.
        on_appbar_thread_within(|| {}, deadline);
    }
}

/// Register as an appbar (once) and take the edge. Must run on the main thread:
/// the subclass belongs to the thread that owns the window. Everything said to
/// the shell is only queued for the appbar thread, so this returns at once;
/// the window moves onto the edge when the shell has answered.
unsafe fn dock(hwnd: HWND, hide_taskbar: bool, hide_completely: bool) {
    MAIN_THREAD.store(GetCurrentThreadId(), Ordering::SeqCst);
    HIDE_TASKBAR.store(hide_taskbar, Ordering::SeqCst);
    HIDE_COMPLETELY.store(hide_completely, Ordering::SeqCst);
    let raw = hwnd.0 as isize;
    let registering = HOST.swap(raw, Ordering::SeqCst) != raw;
    if registering {
        let _ = SetWindowSubclass(hwnd, Some(sidebar_proc), SUBCLASS_ID, 0);
        let _ = WTSRegisterSessionNotification(hwnd, NOTIFY_FOR_THIS_SESSION);
        allow_taskbar_created(hwnd);
    }
    if hide_taskbar {
        hide_taskbar_now(hwnd);
    } else {
        restore_taskbar();
    }
    if registering {
        register_and_place(hwnd, "SHAppBarMessage ABM_NEW");
    } else {
        place(hwnd);
    }
}

/// Called from the main thread while the app is shutting down. Anything left
/// registered here would keep the work area shrunk until the user logs out.
///
/// The shell is told on the appbar thread like everywhere else, and waited for
/// with a deadline: long enough that a busy Explorer still gets the taskbar
/// back, short enough that a hung one cannot keep the app from closing.
pub(crate) fn teardown() {
    let raw = HOST.load(Ordering::SeqCst);
    unsafe {
        if raw != 0 {
            undock(HWND(raw as *mut c_void), None);
        }
        restore_taskbar();
    }
    on_appbar_thread_within(|| {}, EXIT_DEADLINE);
}

/// Run `work` on the thread that owns the window, with the window's handle,
/// and wait until it has run. `run_on_main_thread` only posts the work: a
/// command that answered straight after it would report the state from before
/// the dock or undock, which is why the tool page used to need two presses.
/// The wait happens off the async runtime. `HWND` is a raw pointer and not
/// `Send`, so it travels as an integer.
async fn on_window_thread<F>(app: &AppHandle, raw: isize, work: F) -> Result<(), String>
where
    F: FnOnce(HWND) + Send + 'static,
{
    let (done, finished) = std::sync::mpsc::channel();
    app.run_on_main_thread(move || {
        work(HWND(raw as *mut c_void));
        let _ = done.send(());
    })
    .map_err(|e| e.to_string())?;
    off_thread(move || finished.recv().is_ok())
        .await
        .filter(|ran| *ran)
        .map(|_| ())
        .ok_or_else(|| "The window thread did not answer.".to_string())
}

fn apply(edge: Option<String>, width: Option<u32>) {
    if let Some(edge) = edge {
        EDGE.store(
            if edge == "right" { ABE_RIGHT } else { ABE_LEFT },
            Ordering::SeqCst,
        );
    }
    if let Some(width) = width {
        WIDTH.store(width.clamp(MIN_WIDTH, MAX_WIDTH), Ordering::SeqCst);
    }
}

// The rail is drawn by a process of its own (see `rail.rs`), and the dock
// belongs to that process. In WinT each of the four dock commands below asks
// the rail; in the rail the `_here` version beside it does the work.

#[tauri::command]
pub async fn sidebar_state(app: AppHandle) -> SidebarState {
    if !crate::rail::is_rail() {
        if let Ok(Some(state)) = crate::rail::ask(&app, "state", serde_json::json!({}), false).await {
            return state;
        }
    }
    state_here().await
}

pub(crate) async fn state_here() -> SidebarState {
    // `state` asks Explorer for the taskbar's state, which can take seconds.
    off_thread(state).await.unwrap_or_default()
}

/// The same, from a thread that may wait.
pub(crate) fn state_here_now() -> SidebarState {
    state()
}

/// Rail and WinT each keep the settings they last saw; the other side's
/// changes arrive as events.
pub(crate) fn adopt_settings(settings: serde_json::Value) {
    *SETTINGS.lock().unwrap_or_else(|e| e.into_inner()) = Some(settings);
}

/// The rail's windows use a WebView2 browser of their own, so nothing WinT's
/// browser is busy with can hold the rail up.
fn rail_webview_dir(app: &AppHandle) -> Option<std::path::PathBuf> {
    app.path()
        .app_local_data_dir()
        .ok()
        .map(|dir| dir.join("RailWebView"))
}

/// Draw a cheap, click-through outline at the width a sidebar drag would use.
/// This is a separate window because the useful part of a wider preview lies
/// outside the appbar's current bounds. It never registers with Explorer and
/// therefore never moves the work area or any maximized windows.
#[tauri::command]
pub async fn sidebar_resize_preview(app: AppHandle, width: Option<u32>) -> Result<(), String> {
    const LABEL: &str = "sidebar-resize-preview";
    let Some(width) = width else {
        if let Some(preview) = app.get_webview_window(LABEL) {
            let _ = preview.hide();
        }
        return Ok(());
    };

    let sidebar = app
        .get_webview_window(SIDEBAR_LABEL)
        .ok_or_else(|| "The sidebar is not open.".to_string())?;
    let scale = sidebar.scale_factor().map_err(|e| e.to_string())?;
    let position = sidebar
        .outer_position()
        .map_err(|e| e.to_string())?
        .to_logical::<f64>(scale);
    let size = sidebar
        .outer_size()
        .map_err(|e| e.to_string())?
        .to_logical::<f64>(scale);
    let width = f64::from(width.clamp(MIN_WIDTH, MAX_WIDTH));
    let x = if EDGE.load(Ordering::SeqCst) == ABE_RIGHT {
        position.x + size.width - width
    } else {
        position.x
    };

    let preview = match app.get_webview_window(LABEL) {
        Some(preview) => preview,
        None => with_rail_webview(
            &app,
            WebviewWindowBuilder::new(
                &app,
                LABEL,
                WebviewUrl::App("sidebar-resize-preview.html".into()),
            ),
        )
        .title("Sidebar size preview")
        .inner_size(width, size.height)
        .position(x, position.y)
        .decorations(false)
        .resizable(false)
        .transparent(true)
        .always_on_top(true)
        .skip_taskbar(true)
        .focused(false)
        .visible(false)
        .shadow(true)
        .build()
        .map_err(|e| format!("Could not show the sidebar preview: {e}"))?,
    };
    preview
        .set_ignore_cursor_events(true)
        .map_err(|e| e.to_string())?;
    preview
        .set_size(LogicalSize::new(width, size.height))
        .map_err(|e| e.to_string())?;
    preview
        .set_position(LogicalPosition::new(x, position.y))
        .map_err(|e| e.to_string())?;
    preview.show().map_err(|e| e.to_string())
}

fn with_rail_webview<'a>(
    app: &AppHandle,
    builder: WebviewWindowBuilder<'a, tauri::Wry, AppHandle>,
) -> WebviewWindowBuilder<'a, tauri::Wry, AppHandle> {
    match rail_webview_dir(app) {
        Some(dir) => builder.data_directory(dir),
        None => builder,
    }
}

fn dock_args(
    edge: Option<String>,
    width: Option<u32>,
    hide_taskbar: Option<bool>,
    hide_completely: Option<bool>,
) -> serde_json::Value {
    serde_json::json!({
        "edge": edge,
        "width": width,
        "hideTaskbar": hide_taskbar,
        "hideCompletely": hide_completely,
    })
}

/// Dock the sidebar to a screen edge, starting the rail's process first.
#[tauri::command]
pub async fn sidebar_open(
    app: AppHandle,
    edge: Option<String>,
    width: Option<u32>,
    hide_taskbar: Option<bool>,
    hide_completely: Option<bool>,
) -> Result<SidebarState, String> {
    if crate::rail::is_rail() {
        return open_here(app, edge, width, hide_taskbar, hide_completely).await;
    }
    let args = dock_args(edge, width, hide_taskbar, hide_completely);
    crate::rail::ask(&app, "open", args, true)
        .await?
        .ok_or_else(|| "The sidebar did not start.".to_string())
}

/// Dock the sidebar to a screen edge, building its window the first time.
pub(crate) async fn open_here(
    app: AppHandle,
    edge: Option<String>,
    width: Option<u32>,
    hide_taskbar: Option<bool>,
    hide_completely: Option<bool>,
) -> Result<SidebarState, String> {
    apply(edge, width);
    let hide_taskbar = hide_taskbar.unwrap_or(true);
    let hide_completely = hide_completely.unwrap_or(false);

    let window = match app.get_webview_window(SIDEBAR_LABEL) {
        Some(window) => window,
        None => {
            let build = app.clone();
            off_thread(move || {
                with_rail_webview(
                    &build,
                    WebviewWindowBuilder::new(
                        &build,
                        SIDEBAR_LABEL,
                        WebviewUrl::App("sidebar.html".into()),
                    ),
                )
                .title("WinT Sidebar")
                .inner_size(f64::from(WIDTH.load(Ordering::SeqCst)), 720.0)
                .decorations(false)
                .resizable(false)
                .always_on_top(true)
                .skip_taskbar(true)
                .focused(false)
                .visible(false)
                .shadow(false)
                .background_color(tauri::webview::Color(18, 18, 17, 255))
                .build()
                .map(|_| ())
                .map_err(|e| format!("Could not open the sidebar: {e}"))
            })
            .await
            .unwrap_or_else(|| Err("Could not open the sidebar.".into()))?;
            app.get_webview_window(SIDEBAR_LABEL)
                .ok_or_else(|| "The sidebar was built without a window.".to_string())?
        }
    };

    let hwnd = window.hwnd().map_err(|e| e.to_string())?.0 as isize;
    crate::rail::announce_window(hwnd);
    // Dock before showing: a window that appears centred and then jumps to the
    // edge is the flash this ordering exists to avoid. Docking only queues the
    // shell's side, so the wait for the window to reach the edge is here, off
    // the window thread, and bounded: a hung Explorer shows the rail late in
    // the wrong place rather than not at all.
    let seen = placements();
    on_window_thread(&app, hwnd, move |hwnd| unsafe {
        dock(hwnd, hide_taskbar, hide_completely)
    })
    .await?;
    off_thread(move || wait_for_placement(seen, std::time::Duration::from_secs(2))).await;
    window.show().map_err(|e| e.to_string())?;
    Ok(changed(&app).await)
}

/// Change the edge, the width or the taskbar setting of a sidebar that is
/// already docked. `hide_taskbar` hides the real taskbar, or puts it back the
/// way it was, straight away; `hide_completely` chooses whether hiding it means
/// hiding the taskbar's own windows too. Either one may be sent on its own.
#[tauri::command]
pub async fn sidebar_configure(
    app: AppHandle,
    edge: Option<String>,
    width: Option<u32>,
    hide_taskbar: Option<bool>,
    hide_completely: Option<bool>,
) -> Result<SidebarState, String> {
    if crate::rail::is_rail() {
        return configure_here(app, edge, width, hide_taskbar, hide_completely).await;
    }
    let args = dock_args(edge, width, hide_taskbar, hide_completely);
    match crate::rail::ask(&app, "configure", args, false).await? {
        Some(state) => Ok(state),
        // Not docked: there is nothing to change until it is.
        None => Ok(state_here().await),
    }
}

pub(crate) async fn configure_here(
    app: AppHandle,
    edge: Option<String>,
    width: Option<u32>,
    hide_taskbar: Option<bool>,
    hide_completely: Option<bool>,
) -> Result<SidebarState, String> {
    apply(edge, width);
    if let Some(window) = app.get_webview_window(SIDEBAR_LABEL) {
        if HOST.load(Ordering::SeqCst) != 0 {
            let hwnd = window.hwnd().map_err(|e| e.to_string())?.0 as isize;
            on_window_thread(&app, hwnd, move |hwnd| unsafe {
                if hide_taskbar.is_some() || hide_completely.is_some() {
                    if let Some(hide) = hide_taskbar {
                        HIDE_TASKBAR.store(hide, Ordering::SeqCst);
                    }
                    if let Some(completely) = hide_completely {
                        HIDE_COMPLETELY.store(completely, Ordering::SeqCst);
                    }
                    if HIDE_TASKBAR.load(Ordering::SeqCst) {
                        hide_taskbar_now(hwnd);
                    } else {
                        show_taskbar();
                    }
                }
                place(hwnd)
            })
            .await?;
        }
    }
    Ok(changed(&app).await)
}

/// Give the work area back, put the taskbar the way we found it, and close the
/// window. The window is destroyed rather than hidden so nothing is left
/// holding an edge the shell still believes in.
#[tauri::command]
pub async fn sidebar_close(app: AppHandle) -> Result<SidebarState, String> {
    if crate::rail::is_rail() {
        return close_here(app).await;
    }
    match crate::rail::ask(&app, "close", serde_json::json!({}), false).await {
        Ok(Some(state)) => Ok(state),
        // Not running: nothing is docked.
        Ok(None) => Ok(state_here().await),
        // It ends its process as it answers; a reply that lost that race is
        // still a close.
        Err(_) if !crate::rail::running() => Ok(state_here().await),
        Err(error) => Err(error),
    }
}

/// Undock and close the rail. Its process ends with its window (see
/// `rail::closed`).
pub(crate) async fn close_here(app: AppHandle) -> Result<SidebarState, String> {
    if let Some(preview) = app.get_webview_window("sidebar-resize-preview") {
        let _ = preview.destroy();
    }
    if let Some(window) = app.get_webview_window(SIDEBAR_LABEL) {
        let hwnd = window.hwnd().map_err(|e| e.to_string())?.0 as isize;
        on_window_thread(&app, hwnd, |hwnd| unsafe { undock(hwnd, None) }).await?;
        // The removal is queued on the appbar thread with this window's
        // handle. Let it reach the shell before the handle is destroyed —
        // waited for here, off the window thread, and only so long.
        off_thread(|| on_appbar_thread_within(|| {}, EXIT_DEADLINE)).await;
        let _ = window.destroy();
    } else {
        // `teardown` waits on the shell, so not on the async runtime.
        off_thread(teardown).await;
    }
    Ok(changed(&app).await)
}

/// Tell every page what the sidebar looks like now. The rail and the Docked
/// Sidebar tool page can each change it, and each must follow what the other
/// did without asking.
///
/// Hiding the taskbar is no longer done on the window thread, so it may still
/// be under way. It is asked for here as well, on the appbar thread behind
/// whatever the change queued, and waited for, so what this reports is the
/// taskbar after the change rather than before it. Asking twice is harmless:
/// a taskbar already auto-hidden is left alone.
async fn changed(app: &AppHandle) -> SidebarState {
    use tauri::Emitter;
    let now = off_thread(|| {
        let (send, receive) = std::sync::mpsc::channel();
        let queued = on_appbar_thread(move || {
            if HOST.load(Ordering::SeqCst) != 0 && HIDE_TASKBAR.load(Ordering::SeqCst) {
                unsafe { auto_hide_taskbar() };
            }
            let _ = send.send(state());
        });
        // The appbar thread is gone only if it could never be started; the
        // state is then read here, as it was before there was one.
        if queued {
            receive.recv().unwrap_or_default()
        } else {
            state()
        }
    })
    .await
    .unwrap_or_default();
    remember_geometry(now.edge.clone(), now.width);
    let _ = app.emit("sidebar:state", now.clone());
    now
}

/// Bring a window to the front from a click on the rail, and report whether
/// Windows let it. Keep this best-effort and asynchronous: attaching input
/// queues to an app that is stalled while restoring can stall the sidebar's
/// drawing thread as well.
unsafe fn bring_forward(hwnd: HWND) -> bool {
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYBD_EVENT_FLAGS, KEYEVENTF_KEYUP,
        VIRTUAL_KEY, VK_MENU,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        BringWindowToTop, GetForegroundWindow, GetWindowLongW, IsIconic, SetForegroundWindow,
        SetWindowPos, ShowWindowAsync, SwitchToThisWindow, GWL_EXSTYLE, HWND_NOTOPMOST,
        HWND_TOPMOST, SWP_ASYNCWINDOWPOS, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SW_RESTORE,
        SW_SHOW, WS_EX_TOPMOST,
    };
    // A tray-hidden target can be busy or hung while restoring. Never attach
    // its input queue to ours: that makes its wait the sidebar's wait too and
    // wedges the rail even though this function is running off-thread.
    let _ = ShowWindowAsync(
        hwnd,
        if IsIconic(hwnd).as_bool() {
            SW_RESTORE
        } else {
            SW_SHOW
        },
    );
    let _ = BringWindowToTop(hwnd);
    let mut forward = SetForegroundWindow(hwnd).as_bool() && GetForegroundWindow() == hwnd;

    // Windows refuses the foreground to a process that did not receive the
    // last input — and the rail's click lands in WebView2's own process, so
    // the sidebar often does not count. Refused, it activates the window
    // *behind* the others, or only flashes its taskbar button. An Alt tap
    // makes this process the last to receive input, which is what the
    // foreground lock asks for (the same thing PowerToys does).
    //
    // The tap is masked: an unassigned key goes down and up between Alt's
    // press and release. A bare Alt released lands in whichever window has
    // the keyboard - often WinT's own, when the target is elevated and refuses
    // - and Windows reads it as "open the window menu". A window with no menu
    // bar then sits in an invisible system-menu loop until the next click or
    // key, and WinT's event loop does not turn for as long: the 66-second
    // freeze during an administrator PC Detective scan. Alt followed by another
    // key is a chord, not a menu request (the same mask AutoHotkey uses).
    if !forward {
        const MASK: VIRTUAL_KEY = VIRTUAL_KEY(0xE8);
        let key = |vk: VIRTUAL_KEY, flags: KEYBD_EVENT_FLAGS| INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 {
                ki: KEYBDINPUT {
                    wVk: vk,
                    wScan: 0,
                    dwFlags: flags,
                    time: 0,
                    dwExtraInfo: 0,
                },
            },
        };
        let tap = [
            key(VK_MENU, KEYBD_EVENT_FLAGS(0)),
            key(MASK, KEYBD_EVENT_FLAGS(0)),
            key(MASK, KEYEVENTF_KEYUP),
            key(VK_MENU, KEYEVENTF_KEYUP),
        ];
        let _ = SendInput(&tap, std::mem::size_of::<INPUT>() as i32);
        let _ = BringWindowToTop(hwnd);
        forward = SetForegroundWindow(hwnd).as_bool() && GetForegroundWindow() == hwnd;
    }

    // A window running as administrator ignores restore and z-order requests
    // from a normal process (UIPI), so it stays minimized or underneath. The
    // shell's own Alt+Tab switch is carried out by Windows itself, restores a
    // minimized window, and works on elevated windows too.
    if !forward || IsIconic(hwnd).as_bool() {
        SwitchToThisWindow(hwnd, true);
        forward = GetForegroundWindow() == hwnd;
    }

    // Active is not the same as on top: a window can take the focus and still
    // be drawn under the one it replaced. Lift it through the topmost band and
    // straight back, which leaves it first among ordinary windows. Async, so a
    // target that is hung cannot hold this thread; skipped for a window that
    // is pinned on top already, so its pin is not taken away.
    if GetWindowLongW(hwnd, GWL_EXSTYLE) as u32 & WS_EX_TOPMOST.0 == 0 {
        let flags = SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_ASYNCWINDOWPOS;
        let _ = SetWindowPos(hwnd, Some(HWND_TOPMOST), 0, 0, 0, 0, flags);
        let _ = SetWindowPos(hwnd, Some(HWND_NOTOPMOST), 0, 0, 0, 0, flags);
    }
    forward
}

/// The last window other than the sidebar that had the foreground. Clicking
/// the rail activates the sidebar itself, so "is this the active window?" has
/// to be answered from before the click — which is what lets a second click
/// on the active window minimize it, the way the taskbar does.
static LAST_FOREGROUND: AtomicIsize = AtomicIsize::new(0);

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct OpenWindow {
    /// The HWND as a string: JS numbers cannot hold every pointer exactly.
    pub id: String,
    pub title: String,
    /// Full path of the owning executable, empty when access is denied.
    pub exe: String,
    /// What the window is, stable across runs: the AppUserModelID Windows
    /// groups taskbar buttons by (one per Edge or Chrome profile, one per
    /// installed web app), or the exe when the window sets none.
    pub app: String,
    /// The workspace/folder shown by editors whose windows otherwise share
    /// one app identity. Empty for apps where the app identity is sufficient.
    pub workspace: String,
    pub active: bool,
    pub minimized: bool,
}

/// WinT's main window, which is the one window of ours whose title follows
/// whatever tool is open in it. Set by `sidebar_windows`, read off-thread.
static MAIN_WINDOW: AtomicIsize = AtomicIsize::new(0);

/// A window of ours that is not the main one — a popped-out tool or terminal.
/// Every one of them is this exe under one AppUserModelID, so the title it set
/// for itself is the only thing that tells it from the next.
fn own_tool_identity(raw: isize, exe: &str, title: &str) -> String {
    if raw == MAIN_WINDOW.load(Ordering::SeqCst) {
        return String::new();
    }
    if own_exe().is_some_and(|own| own == exe.to_ascii_lowercase()) {
        return title.trim().to_string();
    }
    String::new()
}

/// This program's own path, lowercased, read once.
fn own_exe() -> Option<&'static str> {
    static OWN: OnceLock<Option<String>> = OnceLock::new();
    OWN.get_or_init(|| {
        std::env::current_exe()
            .ok()
            .map(|path| path.to_string_lossy().to_ascii_lowercase())
    })
    .as_deref()
}

/// The AppUserModelID last read for a window, by handle.
///
/// Reading one goes through a COM property store, and that read can simply
/// fail — the apartment this pool thread is in may be the wrong kind, the app
/// may not have set its ID yet, the store may be busy. The fallback is the
/// exe, which for a browser throws the profile away and for a packaged app is
/// another string entirely: the row's key changes, the rail no longer
/// recognises it, and it is placed — and then saved — somewhere else. That is
/// most of "the sidebar forgot my order". So an ID once read is kept and
/// reused, and a failed read costs nothing. Entries go when their window does,
/// so a handle Windows hands out again starts clean.
static APP_IDS: std::sync::Mutex<Option<std::collections::HashMap<isize, String>>> =
    std::sync::Mutex::new(None);

fn app_ids() -> std::sync::MutexGuard<'static, Option<std::collections::HashMap<isize, String>>> {
    APP_IDS.lock().unwrap_or_else(|error| {
        APP_IDS.clear_poison();
        error.into_inner()
    })
}

/// The window's app identity, preferring the last one read successfully over a
/// fresh failure.
unsafe fn stable_app_id(hwnd: HWND, exe: &str) -> String {
    let raw = hwnd.0 as isize;
    let read = window_app_id(hwnd);
    let mut guard = app_ids();
    let cache = guard.get_or_insert_with(std::collections::HashMap::new);
    match read {
        Some(id) => {
            cache.insert(raw, id.clone());
            id
        }
        None => cache.get(&raw).cloned().unwrap_or_else(|| exe.to_string()),
    }
}

/// Forget the windows that have gone, so the cache cannot answer for a handle
/// that now belongs to something else.
fn forget_closed_app_ids(alive: &[isize]) {
    let mut guard = app_ids();
    if let Some(cache) = guard.as_mut() {
        let alive: std::collections::HashSet<isize> = alive.iter().copied().collect();
        cache.retain(|handle, _| alive.contains(handle));
    }
}

/// VS Code gives every window the same AppUserModelID, so on the rail its
/// windows are one app with nothing to tell them apart — and a window that is
/// only "the second one" moves the moment another is opened or closed. Its
/// default title ends in `<folder or workspace> - Visual Studio Code`, while
/// the part before that may change whenever the active file changes. Keep only
/// the workspace part, so the rail's order follows the project a window holds
/// rather than the order EnumWindows happened to return.
///
/// Its forks — Cursor, Windsurf, VSCodium — are the same program with the same
/// title and the same single ID, and are treated the same way. A browser needs
/// none of this: Edge and Chrome already give every profile an
/// AppUserModelID of its own, which is what `window_app_id` reads.
///
/// WinT's own pop-out tools are the same case: every one of them is this exe
/// under one ID, and what tells them apart is the title the tool sets. Without
/// it, "Torrents" and "Ports" were only "the first" and "the second" WinT
/// window, so they traded places whenever they were opened in another order.
fn editor_workspace(exe: &str, title: &str) -> String {
    let stem = std::path::Path::new(exe)
        .file_stem()
        .and_then(|value| value.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase();
    if !matches!(
        stem.as_str(),
        "code"
            | "code-insiders"
            | "code - insiders"
            | "codium"
            | "vscodium"
            | "cursor"
            | "windsurf"
    ) {
        return String::new();
    }
    // The window title ends with the editor's own name, and that name can
    // contain " - " itself ("devhq - Visual Studio Code - Insiders"), so the
    // tail is matched by name before anything is split off. Whatever is left
    // ends with the folder, with the active file, if any, ahead of it.
    const EDITORS: [&str; 6] = [
        "Visual Studio Code - Insiders",
        "Visual Studio Code",
        "VSCodium",
        "Codium",
        "Cursor",
        "Windsurf",
    ];
    let title = title.trim();
    let rest = EDITORS
        .iter()
        // An empty window is titled with the app name alone, and names no
        // folder — hence the empty head rather than falling through.
        .find_map(|name| {
            title
                .strip_suffix(name)
                .map(|head| head.strip_suffix(" - ").unwrap_or(""))
        })
        // An unknown fork still names itself last; assume one segment for it.
        .or_else(|| title.rsplit_once(" - ").map(|(head, _)| head));
    let Some(rest) = rest else {
        return String::new();
    };
    rest.rsplit(" - ")
        .next()
        .unwrap_or_default()
        .trim_start_matches(['●', '○', '*', ' '])
        .trim()
        .to_string()
}

/// Is this a window the taskbar would show a button for? These are the shell's
/// own rules: visible, not cloaked (a window on another virtual desktop or a
/// suspended UWP app), titled, and either unowned and not a tool window, or
/// explicitly asking for a button with `WS_EX_APPWINDOW`.
unsafe fn is_taskbar_window(hwnd: HWND) -> bool {
    use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED};
    use windows::Win32::UI::WindowsAndMessaging::{
        GetWindow, GetWindowLongW, GetWindowTextLengthW, IsWindowVisible, GWL_EXSTYLE, GW_OWNER,
        WS_EX_APPWINDOW, WS_EX_TOOLWINDOW,
    };
    if !IsWindowVisible(hwnd).as_bool() || GetWindowTextLengthW(hwnd) == 0 {
        return false;
    }
    let ex = GetWindowLongW(hwnd, GWL_EXSTYLE) as u32;
    let app_window = ex & WS_EX_APPWINDOW.0 != 0;
    if !app_window {
        if ex & WS_EX_TOOLWINDOW.0 != 0 {
            return false;
        }
        if GetWindow(hwnd, GW_OWNER).is_ok_and(|owner| !owner.0.is_null()) {
            return false;
        }
    }
    let mut cloaked = 0u32;
    let _ = DwmGetWindowAttribute(
        hwnd,
        DWMWA_CLOAKED,
        std::ptr::addr_of_mut!(cloaked).cast(),
        std::mem::size_of::<u32>() as u32,
    );
    cloaked == 0
}

/// The smallest a restored window can be and still be a window somebody was
/// looking at. Message sinks and the hidden helpers a tray app keeps around
/// are 0x0 or a few pixels square.
const REAL_WINDOW_MIN: i32 = 160;

/// Framework-owned top-level windows that exist only to receive notification
/// area messages. Some of them have a caption and a plausible restored size,
/// so the normal window-shape checks cannot distinguish them from an app's
/// hidden main window.
fn is_tray_message_window(class: &str) -> bool {
    class.eq_ignore_ascii_case("QTrayIconMessageWindow")
}

/// Whether this window is one the user could actually be shown — whether or
/// not it is on screen right now, because a tray app's main window is hidden
/// by definition.
///
/// A title and a caption are not enough on their own. Steam, and most of the
/// older tray apps, keep hidden windows that have both: a broadcast sink, an
/// overlay host, an IPC window, all titled after the app and all with a
/// caption style they never draw. Bringing one of those forward is what put a
/// tiny empty window on screen instead of the app. What separates them from
/// the real thing is that they were never given a size.
unsafe fn showable_window(hwnd: HWND) -> bool {
    use windows::Win32::Foundation::RECT;
    use windows::Win32::UI::WindowsAndMessaging::{
        GetClassNameW, GetWindow, GetWindowLongW, GetWindowPlacement, GetWindowRect,
        GetWindowTextLengthW, IsWindow, GWL_EXSTYLE, GWL_STYLE, GW_OWNER, WINDOWPLACEMENT,
        WS_CAPTION, WS_EX_APPWINDOW, WS_EX_TOOLWINDOW,
    };
    if !IsWindow(Some(hwnd)).as_bool() || GetWindowTextLengthW(hwnd) == 0 {
        return false;
    }
    let mut class = [0u16; 256];
    let class_len = GetClassNameW(hwnd, &mut class).max(0) as usize;
    if is_tray_message_window(&String::from_utf16_lossy(&class[..class_len])) {
        return false;
    }
    if GetWindowLongW(hwnd, GWL_STYLE) as u32 & WS_CAPTION.0 == 0 {
        return false;
    }
    let ex = GetWindowLongW(hwnd, GWL_EXSTYLE) as u32;
    if ex & WS_EX_APPWINDOW.0 == 0 {
        // A tool window is a palette, and an owned window is a dialog or a
        // popup belonging to something else — neither is the app itself.
        if ex & WS_EX_TOOLWINDOW.0 != 0 {
            return false;
        }
        if GetWindow(hwnd, GW_OWNER).is_ok_and(|owner| !owner.0.is_null()) {
            return false;
        }
    }
    // The restored rectangle, not the current one: a window hidden in the tray
    // still remembers the size it had when it was last on screen, while a sink
    // never had one.
    let mut placement = WINDOWPLACEMENT {
        length: std::mem::size_of::<WINDOWPLACEMENT>() as u32,
        ..Default::default()
    };
    let rect = if GetWindowPlacement(hwnd, &mut placement).is_ok() {
        placement.rcNormalPosition
    } else {
        let mut rect = RECT::default();
        if GetWindowRect(hwnd, &mut rect).is_err() {
            return false;
        }
        rect
    };
    rect.right - rect.left >= REAL_WINDOW_MIN && rect.bottom - rect.top >= REAL_WINDOW_MIN
}

pub(crate) unsafe fn window_exe(hwnd: HWND) -> String {
    use windows::core::PWSTR;
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32,
        PROCESS_QUERY_LIMITED_INFORMATION,
    };
    use windows::Win32::UI::WindowsAndMessaging::GetWindowThreadProcessId;
    let mut pid = 0u32;
    GetWindowThreadProcessId(hwnd, Some(&mut pid));
    let Ok(process) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) else {
        return String::new();
    };
    let mut buffer = [0u16; 1024];
    let mut len = buffer.len() as u32;
    let ok = QueryFullProcessImageNameW(
        process,
        PROCESS_NAME_WIN32,
        PWSTR(buffer.as_mut_ptr()),
        &mut len,
    )
    .is_ok();
    let _ = CloseHandle(process);
    if ok {
        String::from_utf16_lossy(&buffer[..len as usize])
    } else {
        String::new()
    }
}

pub(crate) fn list_windows(sidebar: isize) -> Vec<OpenWindow> {
    use windows::core::BOOL;
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetForegroundWindow, GetWindowTextW, IsIconic,
    };

    unsafe extern "system" fn collect(hwnd: HWND, found: LPARAM) -> BOOL {
        let found = &mut *(found.0 as *mut Vec<isize>);
        if is_taskbar_window(hwnd) {
            found.push(hwnd.0 as isize);
        }
        true.into()
    }

    // Reading a window's AppUserModelID goes through a COM property store.
    // The blocking pool's threads may already be in an apartment; a second
    // init is harmless and a failed one only costs us the IDs.
    let _apartment = crate::com::Apartment::multi_threaded();
    let mut handles: Vec<isize> = Vec::new();
    unsafe {
        let foreground = GetForegroundWindow().0 as isize;
        if foreground != 0 && foreground != sidebar {
            LAST_FOREGROUND.store(foreground, Ordering::SeqCst);
        }
        let _ = EnumWindows(
            Some(collect),
            LPARAM(std::ptr::addr_of_mut!(handles) as isize),
        );
    }
    let active = LAST_FOREGROUND.load(Ordering::SeqCst);
    forget_closed_app_ids(&handles);
    handles
        .iter()
        .copied()
        .filter(|&raw| raw != sidebar)
        .map(|raw| unsafe {
            let hwnd = HWND(raw as *mut c_void);
            let mut title = [0u16; 512];
            let len = GetWindowTextW(hwnd, &mut title).max(0) as usize;
            let exe = window_exe(app_window(hwnd));
            let title = String::from_utf16_lossy(&title[..len]);
            let mut workspace = editor_workspace(&exe, &title);
            if workspace.is_empty() {
                workspace = own_tool_identity(raw, &exe, &title);
            }
            OpenWindow {
                id: raw.to_string(),
                workspace,
                title,
                exe: exe.clone(),
                app: stable_app_id(hwnd, &exe),
                active: raw == active,
                minimized: IsIconic(hwnd).as_bool(),
            }
        })
        .collect()
}

#[cfg(test)]
mod sidebar_order_tests {
    use super::{editor_workspace, is_tray_message_window};

    #[test]
    fn vscode_workspace_ignores_the_active_file() {
        let exe = r"C:\Users\me\AppData\Local\Programs\Microsoft VS Code\Code.exe";
        assert_eq!(
            editor_workspace(exe, "app.rs - devhq - Visual Studio Code"),
            "devhq"
        );
        assert_eq!(
            editor_workspace(exe, "README.md - another - Visual Studio Code"),
            "another"
        );
    }

    #[test]
    fn vscode_folder_only_title_is_supported() {
        assert_eq!(
            editor_workspace(r"C:\Code.exe", "devhq - Visual Studio Code"),
            "devhq"
        );
        assert_eq!(
            editor_workspace(
                r"C:\Code - Insiders.exe",
                "devhq - Visual Studio Code - Insiders"
            ),
            "devhq"
        );
    }

    #[test]
    fn the_insiders_suffix_is_not_mistaken_for_the_folder() {
        // " - Insiders" is part of the app's name, so the folder is two
        // segments further back than in a plain Code title.
        assert_eq!(
            editor_workspace(
                r"C:\Code - Insiders.exe",
                "app.rs - devhq - Visual Studio Code - Insiders"
            ),
            "devhq"
        );
    }

    #[test]
    fn a_dirty_marker_and_a_dash_in_the_file_name_are_both_survived() {
        let exe = r"C:\Code.exe";
        assert_eq!(
            editor_workspace(exe, "● app.rs - devhq - Visual Studio Code"),
            "devhq"
        );
        assert_eq!(
            editor_workspace(exe, "read - me.md - devhq - Visual Studio Code"),
            "devhq"
        );
    }

    #[test]
    fn a_title_that_is_only_the_app_name_names_no_folder() {
        assert_eq!(editor_workspace(r"C:\Code.exe", "Visual Studio Code"), "");
        assert_eq!(
            editor_workspace(r"C:\Code - Insiders.exe", "Visual Studio Code - Insiders"),
            ""
        );
    }

    #[test]
    fn vscode_forks_are_told_apart_by_project_too() {
        assert_eq!(
            editor_workspace(
                r"C:\Users\me\AppData\Local\Programs\cursor\Cursor.exe",
                "app.js - devhq - Cursor"
            ),
            "devhq"
        );
        assert_eq!(
            editor_workspace(r"C:\Windsurf.exe", "showdown - Windsurf"),
            "showdown"
        );
    }

    #[test]
    fn other_apps_do_not_get_title_based_identity() {
        assert_eq!(
            editor_workspace(r"C:\notepad.exe", "notes - work - Notepad"),
            ""
        );
    }

    #[test]
    fn qt_tray_message_sink_is_not_a_user_window() {
        assert!(is_tray_message_window("QTrayIconMessageWindow"));
        assert!(is_tray_message_window("qtrayiconmessagewindow"));
        assert!(!is_tray_message_window("Qt5152QWindowIcon"));
    }
}

pub(crate) fn sidebar_window_handle(app: &AppHandle) -> isize {
    sidebar_hwnd(app)
}

/// The docked sidebar's handle, or 0, for code with no `AppHandle` to hand.
pub(crate) fn docked_handle() -> isize {
    if crate::rail::is_rail() {
        HOST.load(Ordering::SeqCst)
    } else {
        // Drawn by the rail's own process, which says which window it is.
        crate::rail::peer_window()
    }
}

/// A window's title and the path of the program behind it, whether or not it
/// is visible.
pub(crate) unsafe fn window_title_and_exe(hwnd: HWND) -> (String, String) {
    use windows::Win32::UI::WindowsAndMessaging::GetWindowTextW;
    let mut title = [0u16; 512];
    let len = GetWindowTextW(hwnd, &mut title).max(0) as usize;
    (
        String::from_utf16_lossy(&title[..len]),
        window_exe(app_window(hwnd)),
    )
}

/// The rail's key for a window - its AppUserModelID, or its exe when it has
/// none, the same string `stable_app_id` hands the sidebar. It is read straight
/// from the window, so it still answers for one Focus mode has hidden and the
/// enumeration no longer sees.
pub(crate) unsafe fn window_app_key(hwnd: HWND) -> String {
    window_app_id(hwnd).unwrap_or_else(|| window_exe(app_window(hwnd)))
}

fn sidebar_hwnd(app: &AppHandle) -> isize {
    if !crate::rail::is_rail() {
        return crate::rail::peer_window();
    }
    app.get_webview_window(SIDEBAR_LABEL)
        .and_then(|window| window.hwnd().ok())
        .map_or(0, |hwnd| hwnd.0 as isize)
}

/// WinT's main window and whether it is on screen. In the rail's process that
/// is another process's window, which WinT named when the rail started.
///
/// `get_window`, never `get_webview_window`: the latter answers with nothing as
/// soon as the main window hosts an embedded tool, because a window only
/// counts as a webview window while every webview on it carries the window's
/// own label.
fn wint_main_window(app: &AppHandle) -> Option<(isize, bool)> {
    if crate::rail::is_rail() {
        let raw = crate::rail::peer_window();
        if raw == 0 {
            return None;
        }
        let visible = unsafe { IsWindowVisible(HWND(raw as *mut c_void)).as_bool() };
        return Some((raw, visible));
    }
    let window = app.get_window("main")?;
    let raw = window.hwnd().ok()?.0 as isize;
    Some((raw, window.is_visible().unwrap_or(true)))
}

/// Every window the taskbar would show, in Z-order (the most recently used
/// first). Cheap, but it opens a process handle per window, so off-thread.
#[tauri::command]
pub async fn sidebar_windows(app: AppHandle) -> Vec<OpenWindow> {
    let sidebar = sidebar_hwnd(&app);
    // `get_webview_window` only answers for a window holding exactly one
    // webview, and the main window stops being one the moment a tool is
    // embedded in it as a child. Asking for the *window* is the question that
    // stays true either way — otherwise the main window went unrecognised for
    // as long as a tool was open in it, was taken for one more popped-out tool,
    // and was filed on the rail under whichever tool it happened to be showing.
    MAIN_WINDOW.store(
        wint_main_window(&app).map_or(0, |(raw, _)| raw),
        Ordering::SeqCst,
    );
    off_thread(move || list_windows(sidebar))
        .await
        .unwrap_or_default()
}

/// Bring a window forward, restoring it if minimized, or minimize it when it
/// was already the active one — the taskbar's own click behaviour.
///
/// Answers what happened: `minimized`, `forward`, or `behind` when Windows
/// would not give the window the foreground, so the rail can say so instead
/// of leaving a click that seemingly did nothing.
#[tauri::command]
pub async fn sidebar_activate(id: String) -> Result<&'static str, String> {
    use windows::Win32::UI::WindowsAndMessaging::{
        IsIconic, IsWindow, ShowWindowAsync, SW_MINIMIZE,
    };
    let raw: isize = id.parse().map_err(|_| "Not a window.".to_string())?;
    off_thread(move || unsafe {
        let hwnd = HWND(raw as *mut c_void);
        if !IsWindow(Some(hwnd)).as_bool() {
            return Err("That window has closed.".to_string());
        }
        if !IsIconic(hwnd).as_bool() && LAST_FOREGROUND.load(Ordering::SeqCst) == raw {
            // Async: a window that is not answering must not hold the answer.
            let _ = ShowWindowAsync(hwnd, SW_MINIMIZE);
            LAST_FOREGROUND.store(0, Ordering::SeqCst);
            return Ok("minimized");
        }
        let forward = bring_forward(hwnd);
        LAST_FOREGROUND.store(raw, Ordering::SeqCst);
        Ok(if forward { "forward" } else { "behind" })
    })
    .await
    .unwrap_or_else(|| Err("Could not switch windows.".into()))
}

/// A Store app's top-level window belongs to `ApplicationFrameHost.exe`; the
/// app itself lives in a `CoreWindow` child owned by another process. Answer
/// with that child when there is one, so the icon and exe are the app's.
unsafe fn app_window(hwnd: HWND) -> HWND {
    use windows::core::BOOL;
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumChildWindows, GetClassNameW, GetWindowThreadProcessId,
    };
    unsafe extern "system" fn find(child: HWND, found: LPARAM) -> BOOL {
        let found = &mut *(found.0 as *mut (u32, isize));
        let mut class = [0u16; 64];
        let len = GetClassNameW(child, &mut class).max(0) as usize;
        let mut pid = 0u32;
        GetWindowThreadProcessId(child, Some(&mut pid));
        if String::from_utf16_lossy(&class[..len]) == "Windows.UI.Core.CoreWindow" && pid != found.0
        {
            found.1 = child.0 as isize;
            return false.into();
        }
        true.into()
    }
    let mut frame_pid = 0u32;
    GetWindowThreadProcessId(hwnd, Some(&mut frame_pid));
    let mut found = (frame_pid, 0isize);
    let _ = EnumChildWindows(
        Some(hwnd),
        Some(find),
        LPARAM(std::ptr::addr_of_mut!(found) as isize),
    );
    if found.1 != 0 {
        HWND(found.1 as *mut c_void)
    } else {
        hwnd
    }
}

/// The icon the window itself shows in its title bar and taskbar button —
/// not its exe's, which is wrong for browsers' PWAs, Explorer folders, every
/// app hosted by another process, and any window that sets its own icon.
unsafe fn window_icon(hwnd: HWND) -> Option<windows::Win32::UI::WindowsAndMessaging::HICON> {
    use windows::Win32::UI::WindowsAndMessaging::{
        GetClassLongPtrW, SendMessageTimeoutW, GCLP_HICON, GCLP_HICONSM, HICON, ICON_BIG,
        ICON_SMALL, ICON_SMALL2, SMTO_ABORTIFHUNG, SMTO_BLOCK, WM_GETICON,
    };
    // A hung window must not hang the list: ask briefly and give up.
    for kind in [ICON_BIG, ICON_SMALL2, ICON_SMALL] {
        let mut result = 0usize;
        let ok = SendMessageTimeoutW(
            hwnd,
            WM_GETICON,
            WPARAM(kind as usize),
            LPARAM(0),
            SMTO_ABORTIFHUNG | SMTO_BLOCK,
            100,
            Some(&mut result),
        );
        if ok.0 != 0 && result != 0 {
            return Some(HICON(result as *mut c_void));
        }
    }
    for index in [GCLP_HICON, GCLP_HICONSM] {
        let icon = GetClassLongPtrW(hwnd, index);
        if icon != 0 {
            return Some(HICON(icon as *mut c_void));
        }
    }
    None
}

/// Draw an icon into a 32-bit buffer and encode it. `DrawIconEx` handles every
/// icon format, old masked ones included, which reading the bitmaps does not.
pub(crate) unsafe fn icon_to_data_url(
    icon: windows::Win32::UI::WindowsAndMessaging::HICON,
) -> Option<String> {
    use windows::Win32::Graphics::Gdi::{
        CreateCompatibleDC, CreateDIBSection, DeleteDC, DeleteObject, SelectObject, BITMAPINFO,
        BITMAPINFOHEADER, DIB_RGB_COLORS,
    };
    use windows::Win32::UI::WindowsAndMessaging::{DrawIconEx, DI_NORMAL};
    const SIZE: i32 = 32;
    let info = BITMAPINFO {
        bmiHeader: BITMAPINFOHEADER {
            biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
            biWidth: SIZE,
            biHeight: -SIZE,
            biPlanes: 1,
            biBitCount: 32,
            ..Default::default()
        },
        ..Default::default()
    };
    let dc = CreateCompatibleDC(None);
    let mut bits: *mut c_void = std::ptr::null_mut();
    let Ok(bitmap) = CreateDIBSection(Some(dc), &info, DIB_RGB_COLORS, &mut bits, None, 0) else {
        let _ = DeleteDC(dc);
        return None;
    };
    let old = SelectObject(dc, bitmap.into());
    let drawn = DrawIconEx(dc, 0, 0, icon, SIZE, SIZE, 0, None, DI_NORMAL).is_ok();
    let mut pixels =
        std::slice::from_raw_parts(bits as *const u8, (SIZE * SIZE * 4) as usize).to_vec();
    SelectObject(dc, old);
    let _ = DeleteObject(bitmap.into());
    let _ = DeleteDC(dc);
    if !drawn {
        return None;
    }
    // BGRA to RGBA. An icon with no alpha channel draws with every alpha byte
    // zero; its opaque pixels are then the ones that are not black.
    let blank_alpha = pixels.iter().skip(3).step_by(4).all(|&alpha| alpha == 0);
    for pixel in pixels.chunks_exact_mut(4) {
        pixel.swap(0, 2);
        if blank_alpha && (pixel[0] | pixel[1] | pixel[2]) != 0 {
            pixel[3] = 255;
        }
    }
    crate::explorer::rgba_to_data_url(SIZE as u32, SIZE as u32, &pixels)
        .ok()
        .flatten()
}

/// The program behind a window, whatever kind of window it is: the owner is
/// followed first, so a tool window or a dialog answers with its application.
pub(crate) unsafe fn window_program(hwnd: HWND) -> String {
    window_exe(app_window(hwnd))
}

/// The icon a program file carries.
///
/// `explorer::thumbnail` cannot answer this and is not meant to: it asks the
/// shell for a real extracted picture and refuses the generic type icon, which
/// for a program is the only thing there is. This reads the icon resource out
/// of the file instead, which is what Explorer draws for an exe.
pub(crate) fn program_icon(exe: &str) -> Option<String> {
    use windows::core::HSTRING;
    use windows::Win32::UI::Shell::ExtractIconExW;
    use windows::Win32::UI::WindowsAndMessaging::{DestroyIcon, HICON};
    if exe.is_empty() {
        return None;
    }
    let path = HSTRING::from(exe);
    let mut large = HICON::default();
    unsafe {
        if ExtractIconExW(&path, 0, Some(&mut large), None, 1) == 0 || large.is_invalid() {
            return None;
        }
        let url = icon_to_data_url(large);
        let _ = DestroyIcon(large);
        url
    }
}

/// What the Start menu calls a packaged app, and the icon it draws for it -
/// read through the shell from the window's AppUserModelID, the only thing
/// that leads back to the package. What such an app is called and what it
/// looks like are both in the package, never in the file: WhatsApp ships as
/// `WhatsApp.Root.exe`, describes itself as "WhatsApp.Root" and carries no
/// icon resource at all. `None` for anything else, so an ordinary program
/// still answers out of its own file.
pub(crate) unsafe fn packaged_identity(hwnd: HWND, exe: &str) -> Option<(String, Option<String>)> {
    if !is_packaged(exe) {
        return None;
    }
    let aumid = window_app_id(hwnd)?;
    // A desktop app's "app id" is often just a path; only a real
    // AppUserModelID means anything to the Apps folder.
    if !aumid.contains('!') || aumid.contains('\\') || aumid.contains('/') {
        return None;
    }
    // The rail asks again every few seconds, and entering the shell's
    // apartment to ask it the same question is the expensive part. What the
    // shell says about a package only changes when the package does.
    if let Some(known) = PACKAGED
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .as_ref()
        .and_then(|cache| cache.get(&aumid))
    {
        return known.clone();
    }
    let found = {
        let _apartment = crate::com::Apartment::single_threaded();
        crate::suggest::shell_item(&aumid)
    };
    PACKAGED
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .get_or_insert_with(std::collections::HashMap::new)
        .insert(aumid, found.clone());
    found
}

/// What the shell said about a package, by AppUserModelID - including that it
/// said nothing, which is just as much worth not asking twice.
type PackagedIdentity = Option<(String, Option<String>)>;
static PACKAGED: std::sync::Mutex<Option<std::collections::HashMap<String, PackagedIdentity>>> =
    std::sync::Mutex::new(None);

/// The icon for one window's button: its own icon when it has one, else the
/// icon of the program behind it.
#[tauri::command]
pub async fn sidebar_window_icon(id: String) -> Option<String> {
    let raw: isize = id.parse().ok()?;
    off_thread(move || unsafe {
        let hwnd = HWND(raw as *mut c_void);
        let app = app_window(hwnd);
        if app == hwnd {
            if let Some(url) = window_icon(hwnd).and_then(|icon| icon_to_data_url(icon)) {
                return Some(url);
            }
        }
        let exe = window_exe(app);
        // A packaged app's picture lives in its package; its exe has none.
        if let Some((_, Some(url))) = packaged_identity(app, &exe) {
            return Some(url);
        }
        // The program's own icon, not a thumbnail of it: the shell's thumbnail
        // call refuses the generic type icon, which for a program is the only
        // picture there is. A tray app whose window carries no icon — it has
        // no window worth the name — would otherwise come back blank.
        program_icon(&exe)
    })
    .await
    .flatten()
}

// ---- settings ------------------------------------------------------------------
// Which buttons the rail shows and how big it draws them. They live here rather
// than in either page's storage: the Docked Sidebar tool runs in an isolated
// webview with a data directory of its own, so the two pages share no storage
// and no `storage` events. The tool writes through this command, and the rail
// hears about it as an event the moment it lands.

static SETTINGS: std::sync::Mutex<Option<serde_json::Value>> = std::sync::Mutex::new(None);

fn settings_file() -> Option<std::path::PathBuf> {
    let local = std::env::var_os("LOCALAPPDATA")?;
    Some(
        std::path::PathBuf::from(local)
            .join("WinT")
            .join("sidebar-settings.json"),
    )
}

/// The settings, read from disk the first time and from memory after that.
///
/// The lock is never held across the read. `sidebar_settings_set` takes it
/// too, and a save that had to wait for a slow disk (or one waking from
/// sleep) behind a first load is a click on the tool page that does nothing
/// for as long. So the file is read with the lock released, and stored only
/// if nothing was saved meanwhile: a save is newer than the file, and wins.
fn load_settings() -> serde_json::Value {
    if let Some(value) = SETTINGS.lock().unwrap_or_else(|e| e.into_inner()).as_ref() {
        return value.clone();
    }
    let read = settings_file()
        .and_then(|file| load_json_durably(&file))
        .unwrap_or_else(|| serde_json::json!({}));
    SETTINGS
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .get_or_insert(read)
        .clone()
}

/// The saved settings, `{}` until something has been changed. Each page fills
/// in its own defaults, so a missing key is never an error.
#[tauri::command]
pub async fn sidebar_settings() -> serde_json::Value {
    off_thread(load_settings)
        .await
        .unwrap_or_else(|| serde_json::json!({}))
}

/// Save the settings and hand them to the rail straight away.
#[tauri::command]
pub async fn sidebar_settings_set(
    app: AppHandle,
    settings: serde_json::Value,
) -> Result<(), String> {
    use tauri::Emitter;
    *SETTINGS.lock().unwrap_or_else(|e| e.into_inner()) = Some(settings.clone());
    // To every page: the rail applies it, and a second copy of the tool page
    // (popped out, say) stays in step.
    let _ = app.emit("sidebar:settings", settings.clone());
    off_thread(move || {
        let file = settings_file().ok_or("Windows did not provide LOCALAPPDATA.")?;
        save_json_durably(&file, &settings.to_string())
    })
    .await
    .unwrap_or_else(|| Err("Could not save the sidebar settings.".into()))
}

/// The window's AppUserModelID, when it sets one of its own. This is what the
/// taskbar groups buttons by, and it is the only reliable way to tell browser
/// profiles apart: Edge and Chrome give every profile its own ID, so a work
/// window and a personal one keep separate places in the rail across runs.
unsafe fn app_id(hwnd: HWND) -> Option<String> {
    use windows::core::GUID;
    use windows::Win32::Foundation::PROPERTYKEY;
    use windows::Win32::System::Com::CoTaskMemFree;
    use windows::Win32::System::Com::StructuredStorage::PropVariantToStringAlloc;
    use windows::Win32::UI::Shell::PropertiesSystem::{
        IPropertyStore, SHGetPropertyStoreForWindow,
    };
    // PKEY_AppUserModel_ID, spelled out so it needs no extra crate feature.
    const APP_ID: PROPERTYKEY = PROPERTYKEY {
        fmtid: GUID::from_u128(0x9F4C2855_9F79_4B39_A8D0_E1D42DE1D5F3),
        pid: 5,
    };
    let store: IPropertyStore = SHGetPropertyStoreForWindow(hwnd).ok()?;
    let value = store.GetValue(&APP_ID).ok()?;
    let text = PropVariantToStringAlloc(&value).ok()?;
    let id = text.to_string().ok();
    CoTaskMemFree(Some(text.0 as *const c_void));
    id.filter(|id| !id.is_empty())
}

/// The AppUserModelID of the *package* a window's process runs under.
///
/// Most packaged apps never set an ID on the window itself — Notepad is one —
/// because the shell reads it off the process instead. Asking the window is
/// still worth doing first: a browser sets a per-profile ID there, which is
/// finer than the one ID its package would give.
unsafe fn process_app_id(hwnd: HWND) -> Option<String> {
    use windows::core::PWSTR;
    use windows::Win32::Foundation::{CloseHandle, ERROR_SUCCESS};
    use windows::Win32::Storage::Packaging::Appx::GetApplicationUserModelId;
    use windows::Win32::System::Threading::{OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION};
    use windows::Win32::UI::WindowsAndMessaging::GetWindowThreadProcessId;
    let mut pid = 0u32;
    GetWindowThreadProcessId(hwnd, Some(&mut pid));
    let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
    let mut buffer = [0u16; 512];
    let mut len = buffer.len() as u32;
    let status = GetApplicationUserModelId(process, &mut len, Some(PWSTR(buffer.as_mut_ptr())));
    let _ = CloseHandle(process);
    if status != ERROR_SUCCESS || len == 0 {
        // Not a packaged process at all, which is the ordinary answer.
        return None;
    }
    // The length counts the terminator.
    let id = String::from_utf16_lossy(&buffer[..(len as usize).saturating_sub(1)]);
    (!id.is_empty()).then_some(id)
}

/// What the shell calls this window's app, however the app says so: the ID the
/// window sets, the one the window inside its frame sets, or the one its
/// package was installed under. This is the one thing the rail identifies an
/// app by — the key its row keeps its place under, and the way back in for a
/// pinned app whose windows have all closed.
pub(crate) unsafe fn window_app_id(hwnd: HWND) -> Option<String> {
    let inner = app_window(hwnd);
    app_id(hwnd)
        .or_else(|| (inner != hwnd).then(|| app_id(inner)).flatten())
        .or_else(|| process_app_id(inner))
        .or_else(|| (inner != hwnd).then(|| process_app_id(hwnd)).flatten())
}

// ---- the right-click menu --------------------------------------------------------
// What the taskbar's jump list offers for every app, without the per-app list
// Windows keeps privately: start another copy of the app, and the window's own
// minimize, restore and close. The menu itself is drawn by the page as a native
// popup, so it can spill past the edge of a narrow rail.

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowMenu {
    /// The app's own name, as its exe describes itself ("Visual Studio Code"),
    /// else the exe's file name. Empty when neither could be read.
    pub name: String,
    /// Whether a new copy can be started at all: an elevated window hides its
    /// exe from us, and a Store app with no AppUserModelID has no way in.
    pub can_launch: bool,
    pub minimized: bool,
    /// What starts this app with no window to go by: its exe, or its
    /// AppUserModelID when the exe cannot be run directly. A pin keeps this,
    /// so a pinned app can still be started once its last window is gone.
    /// Empty when there is no way in.
    pub target: String,
    /// What has to go on the target's command line for it to come back as the
    /// same thing this window is — the browser profile, today. Usually empty.
    pub args: Vec<String>,
}

/// `FileDescription` from the exe's version resource, in its first language.
pub(crate) fn exe_description(exe: &str) -> Option<String> {
    use windows::core::{HSTRING, PCWSTR};
    use windows::Win32::Storage::FileSystem::{
        GetFileVersionInfoSizeW, GetFileVersionInfoW, VerQueryValueW,
    };
    unsafe {
        let path = HSTRING::from(exe);
        let size = GetFileVersionInfoSizeW(&path, None);
        if size == 0 {
            return None;
        }
        let mut data = vec![0u8; size as usize];
        GetFileVersionInfoW(&path, None, size, data.as_mut_ptr().cast()).ok()?;
        let mut ptr: *mut c_void = std::ptr::null_mut();
        let mut len = 0u32;
        let key = HSTRING::from(r"\VarFileInfo\Translation");
        if !VerQueryValueW(
            data.as_ptr().cast(),
            PCWSTR(key.as_ptr()),
            &mut ptr,
            &mut len,
        )
        .as_bool()
            || len < 4
        {
            return None;
        }
        let lang = *(ptr as *const u16);
        let codepage = *(ptr as *const u16).add(1);
        let key = HSTRING::from(format!(
            r"\StringFileInfo\{lang:04x}{codepage:04x}\FileDescription"
        ));
        if !VerQueryValueW(
            data.as_ptr().cast(),
            PCWSTR(key.as_ptr()),
            &mut ptr,
            &mut len,
        )
        .as_bool()
            || len == 0
        {
            return None;
        }
        let text = std::slice::from_raw_parts(ptr as *const u16, len as usize);
        let text = String::from_utf16_lossy(text)
            .trim_end_matches('\0')
            .trim()
            .to_string();
        (!text.is_empty()).then_some(text)
    }
}

/// A Store app runs out of `WindowsApps`, where its exe cannot be started
/// directly; it has to be activated through its AppUserModelID instead.
fn is_packaged(exe: &str) -> bool {
    let lower = exe.to_ascii_lowercase();
    lower.is_empty()
        || lower.contains(r"\windowsapps\")
        || lower.ends_with(r"\applicationframehost.exe")
}

// ---- browser profiles ------------------------------------------------------------
// A Chromium browser gives every profile its own AppUserModelID — Edge's
// second profile is `MSEdge.UserData.Profile1` — so the rail already tells two
// profiles apart and each can be pinned on its own. Its exe, though, is one
// exe: started with no argument it opens whichever profile it feels like, so
// a pin made from the second profile's window opened the first one.
//
// The profile is read back out of the AppUserModelID. Its last part is the
// profile's folder under the browser's user data with everything but letters
// and digits taken out ("Profile 1"), and starting the exe with
// `--profile-directory=Profile 1` opens that profile and no other.

/// The exes this is worth trying at all. Every one of them is Chromium, lays
/// its install out the same way and writes the same kind of AppUserModelID.
pub(crate) const CHROMIUM_EXES: [&str; 6] =
    ["msedge", "chrome", "brave", "vivaldi", "opera", "thorium"];

/// Where a Chromium browser keeps its profiles. It is read off the exe's own
/// path rather than a list of browsers: every one of them installs as
/// `…\<Vendor>\<Product>\Application\<browser>.exe` and keeps its profiles in
/// `%LOCALAPPDATA%\<Vendor>\<Product>\User Data`. Taking the vendor and the
/// product from the path is what makes a side-by-side channel — Chrome Beta,
/// Chrome SxS, Edge Dev — find its own profiles instead of stable's, and what
/// makes a per-user install (Chrome puts itself under Local AppData) work
/// without a second entry. The candidates are tried in order and the first
/// folder that is really there wins.
pub(crate) fn user_data_dirs(exe: &str) -> Vec<std::path::PathBuf> {
    let path = std::path::Path::new(exe);
    let stem = path
        .file_stem()
        .unwrap_or_default()
        .to_string_lossy()
        .to_ascii_lowercase();
    if !CHROMIUM_EXES.contains(&stem.as_str()) {
        return Vec::new();
    }
    let Some(local) = std::env::var_os("LOCALAPPDATA") else {
        return Vec::new();
    };
    let local = std::path::Path::new(&local);
    let mut candidates = Vec::new();
    // `…\Google\Chrome\Application\chrome.exe` → `Google\Chrome`, and the
    // product on its own for the browsers that skip the vendor folder.
    if let Some(product) = path
        .parent()
        .filter(|dir| dir.ends_with("Application"))
        .and_then(std::path::Path::parent)
    {
        if let Some(name) = product.file_name() {
            if let Some(vendor) = product.parent().and_then(std::path::Path::file_name) {
                candidates.push(local.join(vendor).join(name).join("User Data"));
            }
            candidates.push(local.join(name).join("User Data"));
        }
    }
    // An install that is laid out some other way still has the usual home.
    for tail in match stem.as_str() {
        "msedge" => &[r"Microsoft\Edge\User Data"][..],
        "chrome" => &[r"Google\Chrome\User Data"][..],
        "brave" => &[r"BraveSoftware\Brave-Browser\User Data"][..],
        "vivaldi" => &[r"Vivaldi\User Data"][..],
        "opera" => &[r"Opera Software\Opera Stable"][..],
        _ => &[][..],
    } {
        candidates.push(local.join(tail));
    }
    candidates.retain(|dir| dir.is_dir());
    candidates.dedup();
    candidates
}

/// The folder name a profile's part of an AppUserModelID is made from.
fn profile_id(dir: &str) -> String {
    dir.chars()
        .filter(char::is_ascii_alphanumeric)
        .collect::<String>()
        .to_ascii_lowercase()
}

/// The browser profile a window belongs to: the folder to start the browser
/// with, and the name the user gave that profile ("Gyxi"). `None` for anything
/// that is not a Chromium window.
pub(crate) fn browser_profile(exe: &str, aumid: &str) -> Option<(String, Option<String>)> {
    // `MSEdge.UserData.Profile1`: the browser, the user data folder, the
    // profile folder — each with everything but letters and digits taken out.
    let parts: Vec<String> = aumid.split('.').map(profile_id).collect();
    let tail = parts.last().filter(|tail| !tail.is_empty())?;
    let browser = std::path::Path::new(exe)
        .file_stem()
        .map(|stem| profile_id(&stem.to_string_lossy()));
    for data in user_data_dirs(exe) {
        // Chromium omits the user-data and profile suffixes for its original
        // profile: Edge calls it simply `MSEdge`, while its other profiles are
        // `MSEdge.UserData.Profile1`, etc. It still needs an explicit
        // `--profile-directory=Default` when launched from a pin; a plain
        // start may reuse whichever profile was active last.
        if parts.len() == 1 && browser.as_deref() == Some(tail) && data.join("Default").is_dir() {
            return Some(("Default".into(), profile_name(&data, "Default")));
        }
        // The folder the AppUserModelID was built from has to be the folder
        // being read, or this is a different install of the same browser —
        // stable's profiles answering for Canary's, or a browser started
        // against some other `--user-data-dir` altogether.
        let named = data
            .file_name()
            .map(|name| profile_id(&name.to_string_lossy()));
        if parts.len() > 2 && named.as_deref() != parts.get(parts.len() - 2).map(String::as_str) {
            continue;
        }
        let dir = std::fs::read_dir(&data)
            .ok()
            .into_iter()
            .flatten()
            .filter_map(Result::ok)
            .filter(|entry| entry.path().is_dir())
            .map(|entry| entry.file_name().to_string_lossy().into_owned())
            .find(|name| &profile_id(name) == tail);
        if let Some(dir) = dir {
            let name = profile_name(&data, &dir);
            return Some((dir, name));
        }
    }
    None
}

/// What the browser calls a profile, out of its `Local State`. The name the
/// user typed, else nothing — the folder name on its own ("Profile 7") says
/// no more than the row already does.
pub(crate) fn profile_name(data: &std::path::Path, dir: &str) -> Option<String> {
    let text = std::fs::read_to_string(data.join("Local State")).ok()?;
    let state: serde_json::Value = serde_json::from_str(&text).ok()?;
    let info = state.get("profile")?.get("info_cache")?.get(dir)?;
    let name = info
        .get("shortcut_name")
        .and_then(serde_json::Value::as_str)
        .filter(|name| !name.is_empty())
        .or_else(|| info.get("name").and_then(serde_json::Value::as_str))?;
    (!name.is_empty() && name != dir).then(|| name.to_string())
}

/// The arguments that start one window's app as the same profile it is.
unsafe fn profile_args(hwnd: HWND, exe: &str) -> Vec<String> {
    let Some(aumid) = window_app_id(hwnd) else {
        return Vec::new();
    };
    match browser_profile(exe, &aumid) {
        Some((dir, _)) => vec![format!("--profile-directory={dir}")],
        None => Vec::new(),
    }
}

/// What the right-click menu needs to know about one window.
#[tauri::command]
pub async fn sidebar_window_menu(id: String) -> Result<WindowMenu, String> {
    use windows::Win32::UI::WindowsAndMessaging::{IsIconic, IsWindow};
    let raw: isize = id.parse().map_err(|_| "Not a window.".to_string())?;
    off_thread(move || unsafe {
        let hwnd = HWND(raw as *mut c_void);
        if !IsWindow(Some(hwnd)).as_bool() {
            return Err("That window has closed.".to_string());
        }
        let exe = window_exe(app_window(hwnd));
        let packaged = is_packaged(&exe);
        // The Start menu's name for a packaged app, before the file's own -
        // the file behind WhatsApp calls itself "WhatsApp.Root", and a pin
        // made from this menu would carry that name for good.
        let name = packaged_identity(hwnd, &exe)
            .map(|(name, _)| name)
            .or_else(|| exe_description(&exe))
            .unwrap_or_else(|| {
                std::path::Path::new(&exe)
                    .file_stem()
                    .map(|stem| stem.to_string_lossy().into_owned())
                    .unwrap_or_default()
            });
        let target = if packaged {
            window_app_id(hwnd).unwrap_or_default()
        } else {
            exe.clone()
        };
        // A browser profile is its own app on the rail, so it is named as one:
        // "Gyxi — Microsoft Edge", not a second row called Microsoft Edge.
        let profile = window_app_id(hwnd).and_then(|aumid| browser_profile(&exe, &aumid));
        let name = match &profile {
            Some((_, Some(profile))) => format!("{profile} — {name}"),
            _ => name,
        };
        let args = match &profile {
            Some((dir, _)) => vec![format!("--profile-directory={dir}")],
            None => Vec::new(),
        };
        Ok(WindowMenu {
            name,
            can_launch: !target.is_empty(),
            minimized: IsIconic(hwnd).as_bool(),
            target,
            args,
        })
    })
    .await
    .unwrap_or_else(|| Err("Could not read that window.".into()))
}

/// Start another copy of the app behind a window, the way clicking its name in
/// the taskbar's jump list does. Most apps (VS Code, browsers, Explorer,
/// terminals) answer a second start with a new window.
#[tauri::command]
pub async fn sidebar_launch_new(id: String, path: Option<String>) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    const DETACHED_PROCESS: u32 = 0x0000_0008;
    let raw: isize = id.parse().map_err(|_| "Not a window.".to_string())?;
    off_thread(move || unsafe {
        let hwnd = HWND(raw as *mut c_void);
        let exe = window_exe(app_window(hwnd));
        // A recent item goes to the app it was listed under. A Store app
        // cannot be handed a path on its command line, so its item opens
        // with whatever Windows opens that file with.
        // A new window of a browser profile has to name that profile, or the
        // browser opens whichever one it opened last.
        let profile = profile_args(hwnd, &exe);
        let mut command = if let Some(path) = path {
            let mut command = if is_packaged(&exe) {
                std::process::Command::new("explorer.exe")
            } else {
                std::process::Command::new(&exe)
            };
            if !is_packaged(&exe) {
                command.args(&profile);
            }
            command.arg(path);
            command
        } else if is_packaged(&exe) {
            let aumid = window_app_id(hwnd).ok_or("This app cannot be started from here.")?;
            let mut command = std::process::Command::new("explorer.exe");
            command.arg(format!(r"shell:AppsFolder\{aumid}"));
            command
        } else {
            let mut command = std::process::Command::new(&exe);
            command.args(&profile);
            if let Some(dir) = std::path::Path::new(&exe).parent() {
                command.current_dir(dir);
            }
            command
        };
        command
            .creation_flags(DETACHED_PROCESS)
            .spawn()
            .map(|_| ())
            .map_err(|e| format!("Could not start it: {e}"))
    })
    .await
    .unwrap_or_else(|| Err("Could not start it.".into()))
}

/// The app's recent files and folders for the menu: the editor's own history
/// when it keeps one (VS Code and its forks), else the list Windows keeps for
/// its taskbar jump list.
#[tauri::command]
pub async fn sidebar_window_recent(id: String) -> Vec<crate::recent::RecentItem> {
    let Ok(raw) = id.parse::<isize>() else {
        return Vec::new();
    };
    off_thread(move || unsafe {
        let hwnd = HWND(raw as *mut c_void);
        let exe = window_exe(app_window(hwnd));
        let own = crate::recent::vscode(&exe);
        if !own.is_empty() {
            return own;
        }
        window_app_id(hwnd)
            .map(|aumid| crate::recent::jump_list(&aumid))
            .unwrap_or_default()
    })
    .await
    .unwrap_or_default()
}

/// Minimize, restore, maximize or close one window from the menu.
#[tauri::command]
pub async fn sidebar_window_command(id: String, command: String) -> Result<(), String> {
    use windows::Win32::UI::WindowsAndMessaging::{
        IsWindow, PostMessageW, ShowWindow, SW_MAXIMIZE, SW_MINIMIZE, WM_CLOSE,
    };
    let raw: isize = id.parse().map_err(|_| "Not a window.".to_string())?;
    off_thread(move || unsafe {
        let hwnd = HWND(raw as *mut c_void);
        if !IsWindow(Some(hwnd)).as_bool() {
            return Err("That window has closed.".to_string());
        }
        match command.as_str() {
            "minimize" => {
                let _ = ShowWindow(hwnd, SW_MINIMIZE);
            }
            "maximize" => {
                let _ = ShowWindow(hwnd, SW_MAXIMIZE);
                bring_forward(hwnd);
            }
            "restore" => {
                bring_forward(hwnd);
            }
            // Posted, not sent: an app that asks "save changes?" must not
            // hold this thread while the user decides.
            "close" => {
                PostMessageW(Some(hwnd), WM_CLOSE, WPARAM(0), LPARAM(0))
                    .map_err(|e| e.to_string())?;
            }
            other => return Err(format!("Unknown window command: {other}")),
        }
        Ok(())
    })
    .await
    .unwrap_or_else(|| Err("Could not reach that window.".into()))
}

// ---- suggested apps -------------------------------------------------------------
// Right-clicking the rail anywhere but a window opens a panel inside the rail
// of apps the user probably wants next. The list comes back without icons so
// the names show at once; each icon is read on its own.

/// The ranked list, without icons. Apps with a window open are left out.
#[tauri::command]
pub async fn sidebar_suggestions(app: AppHandle) -> Vec<crate::suggest::Suggestion> {
    let sidebar = sidebar_hwnd(&app);
    off_thread(move || {
        let running = list_windows(sidebar)
            .into_iter()
            .flat_map(|win| [win.exe.to_ascii_lowercase(), win.app.to_ascii_lowercase()])
            .filter(|key| !key.is_empty())
            .collect();
        crate::suggest::suggestions(&running)
    })
    .await
    .unwrap_or_default()
}

#[tauri::command]
pub async fn sidebar_suggest_icon(target: String) -> Option<String> {
    off_thread(move || crate::suggest::icon(&target))
        .await
        .flatten()
}

#[tauri::command]
pub async fn sidebar_suggest_launch(
    target: String,
    args: Option<Vec<String>>,
    name: Option<String>,
    app: Option<String>,
) -> Result<(), String> {
    let mut args = args.unwrap_or_default();
    off_thread(move || unsafe {
        // What a pin stands for is its AppUserModelID, and for a browser that
        // is one per profile — so the profile can be worked out here even for
        // a pin made before any of this existed and saved with no arguments
        // of its own. Without it such a pin falls back on the window it finds,
        // which is whichever profile happened to be open.
        if args.is_empty() {
            if let Some((dir, _)) = app
                .as_deref()
                .filter(|app| !crate::suggest::is_path(app))
                .and_then(|app| browser_profile(&target, app))
            {
                args = vec![format!("--profile-directory={dir}")];
            }
        }
        // The app may be running already with nothing on screen — sitting in
        // the tray, which is where Signal, Teams and Discord spend most of
        // their time. Starting a second copy of one of those is what put an
        // empty frame on screen: the new process hands over to the one that
        // is already there and leaves, and what it leaves behind is a window
        // nobody ever drew. So the window is looked for first and put back
        // exactly the way the rail's tray does it; only an app with no window
        // anywhere is started.
        //
        // A pin carrying arguments is skipped: those say which browser
        // profile it stands for, and a window that is already up may well be
        // a different one.
        let path =
            crate::suggest::is_path(&target) && target.to_ascii_lowercase().ends_with(".exe");
        if args.is_empty() && path {
            let want = app.as_deref().filter(|app| !crate::suggest::is_path(app));
            if let Some(found) = app_window_for(&target, name.as_deref().unwrap_or_default(), want)
            {
                return reveal_app(found, Some(target), name);
            }
        }
        crate::suggest::launch(&target, &args)
    })
    .await
    .unwrap_or_else(|| Err("Could not start it.".into()))
}

// ---- the network pill ------------------------------------------------------------
// The rail's approximation of the taskbar's network icon: what this machine is
// connected through, and — on a click — who is talking over it right now.
// Both are read off-thread and cached by the page, because a native menu
// cannot show a spinner once it is open.

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct NetStatus {
    /// `wifi`, `wired` or `offline` — which glyph the button draws.
    pub kind: String,
    /// The SSID on Wi-Fi, else the adapter's own description.
    pub name: String,
    /// Signal strength in percent, 0 when the link is not wireless.
    pub signal: u32,
    pub ipv4: String,
    pub gateway: String,
}

/// A fixed-size C string out of an IP Helper struct. Its bytes are `CHAR`,
/// which the windows crate spells as `i8`.
fn c_string(bytes: &[i8]) -> String {
    let end = bytes.iter().position(|&b| b == 0).unwrap_or(bytes.len());
    let bytes: Vec<u8> = bytes[..end].iter().map(|&b| b as u8).collect();
    String::from_utf8_lossy(&bytes).trim().to_string()
}

/// The adapter carrying the default route: the first one with an address and a
/// gateway that are not all zeroes. `GetAdaptersInfo` is IPv4-only, which is
/// exactly what a one-line readout wants.
fn default_adapter() -> Option<(u32, String, String, String)> {
    use windows::Win32::Foundation::ERROR_BUFFER_OVERFLOW;
    use windows::Win32::NetworkManagement::IpHelper::{GetAdaptersInfo, IP_ADAPTER_INFO};
    unsafe {
        let mut len = 0u32;
        if GetAdaptersInfo(None, &mut len) != ERROR_BUFFER_OVERFLOW.0 || len == 0 {
            return None;
        }
        // The list is a chain of structs inside one buffer, so the buffer has
        // to stay aligned for `IP_ADAPTER_INFO` rather than be plain bytes.
        let count = (len as usize).div_ceil(std::mem::size_of::<IP_ADAPTER_INFO>()) + 1;
        let mut buffer: Vec<IP_ADAPTER_INFO> = vec![std::mem::zeroed(); count];
        len = (count * std::mem::size_of::<IP_ADAPTER_INFO>()) as u32;
        if GetAdaptersInfo(Some(buffer.as_mut_ptr()), &mut len) != 0 {
            return None;
        }
        let mut node = buffer.as_ptr();
        while !node.is_null() {
            let adapter = &*node;
            let ip = c_string(&adapter.IpAddressList.IpAddress.String);
            let gateway = c_string(&adapter.GatewayList.IpAddress.String);
            if !ip.is_empty() && ip != "0.0.0.0" && !gateway.is_empty() && gateway != "0.0.0.0" {
                return Some((adapter.Type, c_string(&adapter.Description), ip, gateway));
            }
            node = adapter.Next;
        }
    }
    None
}

/// What the rail's network button shows: the link this machine is on.
#[tauri::command]
pub async fn sidebar_network() -> NetStatus {
    off_thread(|| {
        // IF_TYPE_IEEE80211, spelled out so it needs no extra crate feature.
        const WIRELESS: u32 = 71;
        let Some((kind, description, ipv4, gateway)) = default_adapter() else {
            return NetStatus {
                kind: "offline".into(),
                name: "No network".into(),
                ..Default::default()
            };
        };
        let wireless = kind == WIRELESS;
        let (ssid, signal) = if wireless {
            crate::wifi::current().unwrap_or_default()
        } else {
            Default::default()
        };
        NetStatus {
            kind: if wireless {
                "wifi".into()
            } else {
                "wired".into()
            },
            name: if ssid.is_empty() { description } else { ssid },
            signal,
            ipv4,
            gateway,
        }
    })
    .await
    .unwrap_or_default()
}

/// Every network in range. The radio is asked to look again at the same
/// time, so opening the menu twice in a row shows a fresher list the second
/// time — a scan takes seconds, which is longer than a menu waits.
#[tauri::command]
pub async fn sidebar_wifi_networks() -> Vec<crate::wifi::Network> {
    off_thread(|| {
        let found = crate::wifi::networks();
        crate::wifi::scan();
        found
    })
    .await
    .unwrap_or_default()
}

/// Join a network Windows already has a profile for.
#[tauri::command]
pub async fn sidebar_wifi_connect(ssid: String) -> Result<(), String> {
    off_thread(move || crate::wifi::connect(&ssid))
        .await
        .unwrap_or_else(|| Err("Could not reach the Wi-Fi service.".into()))
}

/// Drop the current Wi-Fi connection. Windows reconnects on its own if the
/// profile says to, which is its business, not the rail's.
#[tauri::command]
pub async fn sidebar_wifi_disconnect() -> Result<(), String> {
    off_thread(crate::wifi::disconnect)
        .await
        .unwrap_or_else(|| Err("Could not reach the Wi-Fi service.".into()))
}

/// Windows' own Wi-Fi flyout, for a network this rail cannot join on its own:
/// a new one, which needs its password typed somewhere trustworthy.
#[tauri::command]
pub async fn sidebar_wifi_picker() -> Result<(), String> {
    off_thread(crate::wifi::open_picker)
        .await
        .unwrap_or_else(|| Err("Could not open the Wi-Fi list.".into()))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Connection {
    /// The image name of the process holding the socket, as tasklist spells it.
    pub process: String,
    pub pid: u32,
    /// `address:port` of the far end.
    pub remote: String,
    /// How many sockets this process holds open to that same address.
    pub count: u32,
    /// A window of the same program, when it has one, so that clicking the row
    /// jumps to the app behind the traffic.
    pub window: Option<String>,
}

/// Every established connection, one row per process and far end. This shells
/// out to `netstat` and `tasklist`, so it never runs on the thread that draws
/// the window.
#[tauri::command]
pub async fn sidebar_connections(app: AppHandle) -> Vec<Connection> {
    use std::collections::HashMap;
    let sidebar = sidebar_hwnd(&app);
    off_thread(move || {
        let mut names: HashMap<u32, String> = HashMap::new();
        if let Some(text) = crate::util::run_lossy("tasklist", &["/fo", "csv", "/nh"], None) {
            for line in text.lines() {
                // "name.exe","1234","Console","1","12,345 K"
                let mut cells = line.split("\",\"");
                let (Some(name), Some(pid)) = (cells.next(), cells.next()) else {
                    continue;
                };
                if let Ok(pid) = pid.trim_matches('"').trim().parse::<u32>() {
                    names.insert(pid, name.trim_matches('"').to_string());
                }
            }
        }
        // A window to jump to, keyed by the file name of the program behind it.
        // The socket usually belongs to a child process with no window of its
        // own — every browser works this way — so this matches the program,
        // not the process.
        let mut windows: HashMap<String, String> = HashMap::new();
        for win in list_windows(sidebar) {
            if let Some(file) = std::path::Path::new(&win.exe).file_name() {
                windows
                    .entry(file.to_string_lossy().to_ascii_lowercase())
                    .or_insert(win.id);
            }
        }

        let Some(text) = crate::util::run_lossy("netstat", &["-ano", "-p", "TCP"], None) else {
            return Vec::new();
        };
        let mut grouped: HashMap<(u32, String), u32> = HashMap::new();
        for line in text.lines() {
            let fields: Vec<&str> = line.split_whitespace().collect();
            // TCP  <local>  <remote>  ESTABLISHED  <pid>
            if fields.len() < 5 || !fields[0].eq_ignore_ascii_case("tcp") {
                continue;
            }
            if !fields[3].eq_ignore_ascii_case("ESTABLISHED") {
                continue;
            }
            let Ok(pid) = fields[4].parse::<u32>() else {
                continue;
            };
            let remote = fields[2];
            // A developer's machine talks to itself constantly — a dev server,
            // a database, a language server. None of that is what "who is on
            // the network?" means, so loopback is left out.
            if remote.starts_with("127.") || remote.starts_with("[::1]") {
                continue;
            }
            *grouped.entry((pid, remote.to_string())).or_default() += 1;
        }
        let mut rows: Vec<Connection> = grouped
            .into_iter()
            .map(|((pid, remote), count)| {
                let process = names
                    .get(&pid)
                    .cloned()
                    .unwrap_or_else(|| format!("pid {pid}"));
                let window = windows.get(&process.to_ascii_lowercase()).cloned();
                Connection {
                    process,
                    pid,
                    remote,
                    count,
                    window,
                }
            })
            .collect();
        // Busiest first, so the top of the menu is the app doing the talking.
        rows.sort_by(|a, b| {
            b.count
                .cmp(&a.count)
                .then_with(|| a.process.to_lowercase().cmp(&b.process.to_lowercase()))
                .then_with(|| a.remote.cmp(&b.remote))
        });
        rows.truncate(40);
        rows
    })
    .await
    .unwrap_or_default()
}

// ---- the notification area ---------------------------------------------------------
// The tray's icons cannot be drawn by anyone but Explorer — there is no API
// that hands them over. What Windows 11 does write down is the list itself:
// one key per icon under `Control Panel\NotifyIconSettings`, naming the program
// that registered it and whether the icon is promoted onto the taskbar or kept
// in the overflow flyout. That is the list this section shows, matched against
// the programs that are actually running, so the rail carries the same icons
// the tray does and splits them the same way.
//
// Where that key does not exist, the rail falls back to the shape a
// tray-resident app has: running, owns windows, and not one of them is a window
// the taskbar would show a button for.

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TrayApp {
    /// A window of the app, for its icon and for showing it again.
    pub id: String,
    /// What the program calls itself, else its file name.
    pub name: String,
    pub exe: String,
    /// Whether the window behind `id` is one that can be put on screen: a
    /// titled, captioned window rather than a message sink.
    pub can_show: bool,
    /// Whether Windows keeps this icon on the taskbar rather than in the
    /// overflow — which is what the rail shows without being expanded.
    pub promoted: bool,
}

/// What the notification area holds: every running program with a tray icon.
#[tauri::command]
pub async fn sidebar_tray_apps(app: AppHandle) -> Vec<TrayApp> {
    use std::collections::HashMap;
    use windows::core::BOOL;
    use windows::Win32::UI::WindowsAndMessaging::{EnumWindows, GetShellWindow};

    unsafe extern "system" fn collect(hwnd: HWND, found: LPARAM) -> BOOL {
        let found = &mut *(found.0 as *mut Vec<isize>);
        found.push(hwnd.0 as isize);
        true.into()
    }

    /// One program, across every window and process it owns.
    struct Group {
        /// Whether the taskbar shows a button for any of its windows.
        shown: bool,
        exe: String,
        best: isize,
        /// How good `best` is: 2 for a window the taskbar would show, 1 for
        /// one that is hidden but real, 0 for nothing worth offering.
        rank: u8,
    }

    // WinT's own windows are left out below: the rail is drawn by one of
    // them, and the tools it opens are not apps in the notification area. The
    // one exception is the main window once it has gone to the tray — WinT is
    // then a tray app like any other, and a rail that shows every one of them
    // has to show itself too.
    let main = wint_main_window(&app);
    let own_window = main
        .filter(|(_, visible)| !visible)
        .map(|(raw, _)| raw);
    // Said out loud, because this is the one row whose absence cannot be seen
    // by looking at the rail: there is no way to tell a WinT that decided not
    // to draw itself from a WinT that never asked.
    crate::health::record(
        "tray",
        match (&main, own_window) {
            (None, _) => "the rail found no main window to draw for WinT".to_string(),
            (Some(_), Some(raw)) => {
                format!("WinT is in the notification area; the rail draws {raw:#x} for it")
            }
            (Some(_), None) => {
                "WinT's main window is on screen, so the rail leaves it out".to_string()
            }
        },
    );

    off_thread(move || {
        let mut handles: Vec<isize> = Vec::new();
        let shell = unsafe {
            let _ = EnumWindows(
                Some(collect),
                LPARAM(std::ptr::addr_of_mut!(handles) as isize),
            );
            // The desktop's own window belongs to Explorer, which owns several
            // of the tray's icons (volume, network, safely remove). Leaving the
            // shell out is what keeps those from being listed as an app.
            window_exe(GetShellWindow()).to_ascii_lowercase()
        };
        let own = std::env::current_exe()
            .map(|path| path.to_string_lossy().to_ascii_lowercase())
            .unwrap_or_default();

        // Grouped by program rather than by process: a browser's socket-owning
        // child has hidden windows of its own while the browser is plainly on
        // screen, and that child is not an app in the tray.
        let mut apps: HashMap<String, Group> = HashMap::new();
        for raw in handles {
            let hwnd = HWND(raw as *mut c_void);
            let (exe, shown, showable) = unsafe {
                (
                    window_exe(app_window(hwnd)),
                    is_taskbar_window(hwnd),
                    showable_window(hwnd),
                )
            };
            if exe.is_empty() {
                continue;
            }
            let key = exe.to_ascii_lowercase();
            if key == own || key == shell {
                continue;
            }
            let entry = apps.entry(key).or_insert(Group {
                shown: false,
                exe: exe.clone(),
                best: raw,
                rank: 0,
            });
            entry.shown |= shown;
            // The window worth offering is the best one the program has, not
            // the first that looked plausible. A program keeps several, and
            // EnumWindows hands them over in Z-order, so the hidden helper
            // sitting in front of the real window used to win.
            let rank = if shown {
                2
            } else if showable {
                1
            } else {
                0
            };
            if rank > entry.rank {
                entry.best = raw;
                entry.rank = rank;
            }
        }

        let icons = crate::tray::lookup();
        let mut rows: Vec<TrayApp> = apps
            .into_iter()
            .filter_map(|(key, group)| {
                let promoted = if icons.is_empty() {
                    // No list to match against: fall back to the shape of a
                    // tray app, and treat none of them as promoted.
                    if group.shown || group.rank == 0 {
                        return None;
                    }
                    false
                } else {
                    let file = std::path::Path::new(&key)
                        .file_name()
                        .map(|name| name.to_string_lossy().into_owned())
                        .unwrap_or_default();
                    *icons.get(&key).or_else(|| icons.get(&file))?
                };
                // A packaged app is asked about through the shell first: its
                // file says "WhatsApp.Root", the Start menu says "WhatsApp".
                let packaged = unsafe {
                    packaged_identity(HWND(group.best as *mut c_void), &group.exe)
                        .map(|(name, _)| name)
                };
                Some(TrayApp {
                    id: group.best.to_string(),
                    name: packaged
                        .or_else(|| exe_description(&group.exe))
                        .unwrap_or_else(|| {
                            std::path::Path::new(&group.exe)
                                .file_stem()
                                .map(|stem| stem.to_string_lossy().into_owned())
                                .unwrap_or_default()
                        }),
                    exe: group.exe,
                    can_show: group.rank > 0,
                    promoted,
                })
            })
            .collect();
        if let Some(raw) = own_window {
            let file = std::path::Path::new(&own)
                .file_name()
                .map(|name| name.to_string_lossy().into_owned())
                .unwrap_or_default();
            rows.push(TrayApp {
                id: raw.to_string(),
                name: exe_description(&own).unwrap_or_else(|| "WinT".to_string()),
                exe: own.clone(),
                can_show: true,
                // Windows writes the icon's record down in its own time, and a
                // record that is not there yet must not cost WinT the only row
                // that brings it back: unknown counts as promoted, so the row
                // is there without the rail being expanded.
                promoted: icons
                    .get(&own)
                    .or_else(|| icons.get(&file))
                    .copied()
                    .unwrap_or(true),
            });
        }
        // The icons Windows keeps on the taskbar come first, exactly as they
        // do there; the rest are what the rail's own chevron reveals.
        rows.sort_by(|a, b| {
            b.promoted
                .cmp(&a.promoted)
                .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
        });
        rows
    })
    .await
    .unwrap_or_default()
}

/// Every process that a process running `exe` started, directly or through
/// something it started in turn — and those processes themselves.
///
/// A tray app's real window often belongs to a helper it launched rather than
/// to the exe the notification area has on record. Steam is the clearest case:
/// the only titled window `steam.exe` keeps is a hidden sink called "Untitled",
/// while the window everyone means by "Steam" belongs to `steamwebhelper.exe`.
unsafe fn family_pids(exe: &str) -> std::collections::HashSet<u32> {
    use windows::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W,
        TH32CS_SNAPPROCESS,
    };
    let mut family = std::collections::HashSet::new();
    let want = std::path::Path::new(exe)
        .file_name()
        .map(|name| name.to_string_lossy().to_ascii_lowercase())
        .unwrap_or_else(|| exe.to_ascii_lowercase());
    let Ok(snapshot) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else {
        return family;
    };
    let mut entry = PROCESSENTRY32W {
        dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32,
        ..Default::default()
    };
    let mut parents: Vec<(u32, u32)> = Vec::new();
    if Process32FirstW(snapshot, &mut entry).is_ok() {
        loop {
            let len = entry
                .szExeFile
                .iter()
                .position(|c| *c == 0)
                .unwrap_or(entry.szExeFile.len());
            let name = String::from_utf16_lossy(&entry.szExeFile[..len]).to_ascii_lowercase();
            if name == want {
                family.insert(entry.th32ProcessID);
            }
            parents.push((entry.th32ProcessID, entry.th32ParentProcessID));
            if Process32NextW(snapshot, &mut entry).is_err() {
                break;
            }
        }
    }
    let _ = windows::Win32::Foundation::CloseHandle(snapshot);
    // Walk down: a child of anything already in the family joins it, until a
    // pass adds nobody. The table is small and the loop is bounded by it.
    loop {
        let before = family.len();
        for (pid, parent) in &parents {
            if family.contains(parent) {
                family.insert(*pid);
            }
        }
        if family.len() == before {
            break;
        }
    }
    family
}

/// Whether the window is on screen right now - drawn, or minimized to the
/// taskbar, but in either case a window Windows is keeping for the user. A
/// window hidden to the tray is not, and neither is a packaged app suspended
/// in the background, which Windows cloaks rather than hides.
unsafe fn on_screen(hwnd: HWND) -> bool {
    use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED};
    use windows::Win32::UI::WindowsAndMessaging::IsWindowVisible;
    if !IsWindowVisible(hwnd).as_bool() {
        return false;
    }
    let mut cloaked = 0u32;
    let _ = DwmGetWindowAttribute(
        hwnd,
        DWMWA_CLOAKED,
        std::ptr::addr_of_mut!(cloaked).cast(),
        std::mem::size_of::<u32>() as u32,
    );
    cloaked == 0
}

/// The command that opens a packaged app the way the Start menu does, when the
/// window belongs to one and it says which package it is.
unsafe fn shell_activation(hwnd: HWND) -> Option<std::process::Command> {
    // Not is_packaged: that counts an unreadable path as packaged, which is
    // right for the menu that would rather offer a launch than refuse one, and
    // wrong here - an elevated window hides its path too, and it is a plain
    // program whose window should simply be brought forward.
    let exe = window_exe(app_window(hwnd)).to_ascii_lowercase();
    if !exe.contains(r"\windowsapps\") && !exe.ends_with(r"\applicationframehost.exe") {
        return None;
    }
    let aumid = window_app_id(hwnd)?;
    let mut command = std::process::Command::new("explorer.exe");
    command.arg(format!(r"shell:AppsFolder\{aumid}"));
    Some(command)
}

unsafe fn window_pid(hwnd: HWND) -> u32 {
    use windows::Win32::UI::WindowsAndMessaging::GetWindowThreadProcessId;
    let mut pid = 0u32;
    GetWindowThreadProcessId(hwnd, Some(&mut pid));
    pid
}

/// How good a window is as the answer to "show me that app". Higher wins;
/// `None` is a window the user could not be shown at all.
///
/// Ranked the way somebody looking at the screen would rank them: a window
/// named after the app beats one that is not, a window the program asked the
/// taskbar to carry beats one it never did, and the program's own window beats
/// a helper's. Size settles the rest — the real window is the big one.
unsafe fn reveal_rank(hwnd: HWND, want_exe: &str, name: &str) -> Option<(u8, u8, u8, i64)> {
    use windows::Win32::UI::WindowsAndMessaging::{
        GetWindowPlacement, GetWindowTextW, WINDOWPLACEMENT, WS_EX_APPWINDOW,
    };
    if !showable_window(hwnd) {
        return None;
    }
    let mut text = [0u16; 256];
    let len = GetWindowTextW(hwnd, &mut text).max(0) as usize;
    let title = String::from_utf16_lossy(&text[..len]).to_ascii_lowercase();
    let name = name.trim().to_ascii_lowercase();
    // "Untitled" is not the app's name; "Steam" is. Two characters is the
    // shortest either side can be and still mean anything.
    let named = u8::from(
        name.len() >= 2 && title.len() >= 2 && (title.contains(&name) || name.contains(&title)),
    );
    let ex = GetWindowLongW(hwnd, GWL_EXSTYLE) as u32;
    let taskbar = u8::from(ex & WS_EX_APPWINDOW.0 != 0 || is_taskbar_window(hwnd));
    let own = u8::from(window_exe(app_window(hwnd)).to_ascii_lowercase() == want_exe);
    let mut placement = WINDOWPLACEMENT {
        length: std::mem::size_of::<WINDOWPLACEMENT>() as u32,
        ..Default::default()
    };
    let area = if GetWindowPlacement(hwnd, &mut placement).is_ok() {
        let rect = placement.rcNormalPosition;
        i64::from(rect.right - rect.left) * i64::from(rect.bottom - rect.top)
    } else {
        0
    };
    Some((named, taskbar, own, area))
}

/// Show a tray app. Its window is put back on screen when it has one; when it
/// has none — a tray app whose only windows are message sinks, which is most
/// of the ones written before Windows 10 — the program is started again
/// instead. Nearly every app of this kind is single-instance and answers a
/// second start by showing itself, which is the same thing clicking its tray
/// icon would have done. Nothing here can click the icon itself: Windows keeps
/// the tray's callbacks to Explorer.
///
/// Which window is decided by looking at all of them, not by trusting the one
/// the list happened to record: that handle is a moment old, and for a program
/// that splits itself across processes it was never the right one to begin
/// with.
#[tauri::command]
pub async fn sidebar_reveal(
    app: AppHandle,
    id: String,
    exe: Option<String>,
    name: Option<String>,
) -> Result<(), String> {
    let raw: isize = id.parse().map_err(|_| "Not a window.".to_string())?;
    // WinT itself: its main window was hidden rather than minimized, so
    // putting it back is Tauri's job — and that is also what retires the
    // tray icon it left behind.
    let own = std::env::current_exe()
        .map(|path| path.to_string_lossy().to_ascii_lowercase())
        .unwrap_or_default();
    if !own.is_empty()
        && exe.as_deref().map(str::to_ascii_lowercase).as_deref() == Some(own.as_str())
    {
        if crate::rail::is_rail() {
            return crate::rail::ask_wint("show_main", serde_json::json!({}))
                .await
                .map(|_| ());
        }
        crate::show_main_window(&app);
        return Ok(());
    }
    off_thread(move || unsafe { reveal_app(HWND(raw as *mut c_void), exe, name) })
        .await
        .unwrap_or_else(|| Err("Could not reach that app.".into()))
}

/// The body of `sidebar_reveal`, and what a pin falls back on: `hwnd` is a
/// window of the app to start from, or a null handle when all that is known is
/// which program it is.
/// The window that best answers "show me that app", among every window the
/// program and the processes it started own — on screen, minimized, or hidden
/// in the tray. `None` when the app has no window worth showing anywhere,
/// which is when it has to be started instead.
///
/// `want_app` is the AppUserModelID the caller is after, when it knows one. A
/// window wearing that ID wins over every other window of the same program,
/// which is what keeps one browser profile from answering for another: they
/// are one exe and one process, told apart by nothing else.
pub(crate) unsafe fn app_window_for(exe: &str, name: &str, want_app: Option<&str>) -> Option<HWND> {
    use windows::core::BOOL;
    use windows::Win32::UI::WindowsAndMessaging::EnumWindows;

    unsafe extern "system" fn collect(hwnd: HWND, found: LPARAM) -> BOOL {
        let found = &mut *(found.0 as *mut Vec<isize>);
        found.push(hwnd.0 as isize);
        true.into()
    }

    let want = exe.to_ascii_lowercase();
    if want.is_empty() {
        return None;
    }
    // The program's own processes and everything they started: the window
    // worth showing can belong to either.
    let family = family_pids(&want);
    let mut handles: Vec<isize> = Vec::new();
    let _ = EnumWindows(
        Some(collect),
        LPARAM(std::ptr::addr_of_mut!(handles) as isize),
    );
    let wanted = want_app
        .map(str::to_ascii_lowercase)
        .filter(|app| !app.is_empty());
    type WindowRank = (u8, (u8, u8, u8, i64));
    let mut best: Option<(WindowRank, HWND)> = None;
    for other in handles {
        let candidate = HWND(other as *mut c_void);
        if window_exe(app_window(candidate)).to_ascii_lowercase() != want
            && !family.contains(&window_pid(candidate))
        {
            continue;
        }
        let Some(rank) = reveal_rank(candidate, &want, name) else {
            continue;
        };
        // An AppUserModelID is a constraint, not merely a ranking hint. Edge
        // profiles share an exe (and commonly a process family), so falling
        // back to another ID here makes a Niels pin reveal Stayify. With no
        // window for the requested profile the caller must launch that
        // profile instead.
        let same = match wanted.as_deref() {
            Some(app) => {
                if !window_app_id(candidate).is_some_and(|id| id.eq_ignore_ascii_case(app)) {
                    continue;
                }
                1
            }
            None => 0,
        };
        if best.map_or(true, |(had, _)| (same, rank) > had) {
            best = Some(((same, rank), candidate));
        }
    }
    best.map(|(_, found)| found)
}

unsafe fn reveal_app(hwnd: HWND, exe: Option<String>, name: Option<String>) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    const DETACHED_PROCESS: u32 = 0x0000_0008;

    let own_exe = if hwnd.0.is_null() {
        String::new()
    } else {
        window_exe(app_window(hwnd))
    };
    let want = exe
        .clone()
        .filter(|exe| !exe.is_empty())
        .unwrap_or(own_exe)
        .to_ascii_lowercase();
    let name = name.unwrap_or_default();
    if !want.is_empty() {
        if let Some(found) = app_window_for(&want, &name, None) {
            // A packaged app keeps a window it has never drawn: Windows
            // starts it in the background at sign-in and leaves it
            // suspended until the shell activates it. Showing that window
            // ourselves puts a black rectangle on screen - the frame is
            // real, the app behind it was never asked to paint. Windows
            // Defender is one. So a window that is not on screen already
            // is opened the way the Start menu opens it, by its
            // AppUserModelID, and the app puts up its own window.
            if !on_screen(found) {
                if let Some(mut command) = shell_activation(found) {
                    return command
                        .creation_flags(DETACHED_PROCESS)
                        .spawn()
                        .map(|_| ())
                        .map_err(|e| format!("Could not open it: {e}"));
                }
                // Do not ShowWindow a desktop app's tray-hidden main window.
                // Frameworks such as Qt need the application to run its own
                // restore handler; forcing qBittorrent's HWND visible, for
                // example, produces a captioned but completely blank window.
                // Starting its executable again delivers that request to the
                // existing single-instance process, like opening it from the
                // Start menu, so it restores and repaints itself properly.
                let mut command = std::process::Command::new(&want);
                if let Some(dir) = std::path::Path::new(&want).parent() {
                    command.current_dir(dir);
                }
                return command
                    .creation_flags(DETACHED_PROCESS)
                    .spawn()
                    .map(|_| ())
                    .map_err(|e| format!("Could not open it: {e}"));
            }
            bring_forward(found);
            return Ok(());
        }
    }
    if showable_window(hwnd) {
        if !on_screen(hwnd) {
            if let Some(mut command) = shell_activation(hwnd) {
                return command
                    .creation_flags(DETACHED_PROCESS)
                    .spawn()
                    .map(|_| ())
                    .map_err(|e| format!("Could not open it: {e}"));
            }
        }
        bring_forward(hwnd);
        return Ok(());
    }
    let exe = exe
        .filter(|exe| !exe.is_empty())
        .or_else(|| {
            (!hwnd.0.is_null())
                .then(|| window_exe(app_window(hwnd)))
                .filter(|exe| !exe.is_empty())
        })
        .ok_or("That app has no window to show.")?;
    // An exe under WindowsApps cannot be started by its path: the package
    // has to be activated, or Windows answers with nothing at all.
    let activation = (!hwnd.0.is_null())
        .then(|| shell_activation(hwnd))
        .flatten();
    let mut command = match activation {
        Some(command) if is_packaged(&exe) => command,
        _ => {
            let mut command = std::process::Command::new(&exe);
            if let Some(dir) = std::path::Path::new(&exe).parent() {
                command.current_dir(dir);
            }
            command
        }
    };
    command
        .creation_flags(DETACHED_PROCESS)
        .spawn()
        .map(|_| ())
        .map_err(|e| format!("Could not open it: {e}"))
}

// ---- the volume, the battery and the language --------------------------------------
// The three indicators Windows keeps beside the network in its own tray. The
// readings are cheap, but each goes off-thread all the same: Core Audio can
// block while a device is being switched, and the rail must not.

/// The default playback device's level, for the rail's volume tile.
#[tauri::command]
pub async fn sidebar_volume() -> crate::indicators::Volume {
    off_thread(crate::indicators::volume)
        .await
        .unwrap_or_default()
}

/// Move the master volume from the rail's menu.
#[tauri::command]
pub async fn sidebar_set_volume(level: u32) -> Result<(), String> {
    off_thread(move || crate::indicators::set_volume(level))
        .await
        .unwrap_or_else(|| Err("Could not reach the audio service.".into()))
}

/// Mute or unmute the default playback device.
#[tauri::command]
pub async fn sidebar_set_muted(muted: bool) -> Result<(), String> {
    off_thread(move || crate::indicators::set_muted(muted))
        .await
        .unwrap_or_else(|| Err("Could not reach the audio service.".into()))
}

/// What is left in the battery, and whether it is filling or emptying.
#[tauri::command]
pub async fn sidebar_battery() -> crate::indicators::Battery {
    off_thread(crate::indicators::battery)
        .await
        .unwrap_or_default()
}

/// Every keyboard layout loaded, with the one being typed in marked.
#[tauri::command]
pub async fn sidebar_layouts() -> Vec<crate::indicators::Layout> {
    off_thread(crate::indicators::layouts)
        .await
        .unwrap_or_default()
}

/// Switch the window in front to another keyboard layout.
#[tauri::command]
pub async fn sidebar_set_layout(id: String) -> Result<(), String> {
    off_thread(move || crate::indicators::set_layout(&id))
        .await
        .unwrap_or_else(|| Err("Could not change the keyboard layout.".into()))
}

/// Open the Windows page behind one of these tiles: sound, power, battery or
/// language.
#[tauri::command]
pub async fn sidebar_open_settings(page: String) -> Result<(), String> {
    off_thread(move || crate::indicators::open_settings(&page))
        .await
        .unwrap_or_else(|| Err("Could not open that settings page.".into()))
}
