//! One WinT per Windows session.
//!
//! A second WinT - started from the Start menu, by a link (WinT is the
//! browser Windows hands links to), a `.torrent` or `wt` - hands its command
//! line to the one already running and exits. It finds that one by a hidden
//! window with a fixed class name and sends the arguments with `WM_COPYDATA`.
//!
//! This used to be `tauri-plugin-single-instance`, and that had a hole. It
//! decided "someone is running" from a named mutex, and when the mutex existed
//! but no window answered, the new copy simply ran - as a second WinT, without
//! a window of its own, so every copy after it ran too. A WinT stuck on its
//! way out holds the mutex and has already lost the window, and one such
//! process was enough for WinT to run three times over, each docking its own
//! sidebar. The window is what can be talked to, so the window is what
//! decides here; the mutex only covers two copies starting in the same
//! moment.
//!
//! The names are the plugin's, so a WinT built with it and one built with this
//! hand over to each other in both directions: the Store build and a dev build
//! never run side by side.
//!
//! The window lives on a thread of its own with its own message loop, so a
//! hand-over is taken even while WinT's window thread is busy.

use std::sync::atomic::{AtomicIsize, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use tauri::AppHandle;
use windows::core::{w, PCWSTR};
use windows::Win32::Foundation::{GetLastError, ERROR_ALREADY_EXISTS, HWND, LPARAM, LRESULT, WPARAM};
use windows::Win32::System::DataExchange::COPYDATASTRUCT;
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::System::Threading::CreateMutexW;
use windows::Win32::UI::WindowsAndMessaging::{
    AllowSetForegroundWindow, CreateWindowExW, DefWindowProcW, DispatchMessageW, FindWindowW,
    GetMessageW, GetWindowThreadProcessId, RegisterClassExW, SendMessageTimeoutW,
    TranslateMessage, MSG, SMTO_ABORTIFHUNG, WINDOW_EX_STYLE, WM_COPYDATA, WNDCLASSEXW,
    WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_POPUP,
};

const MUTEX: PCWSTR = w!("com.devhq.app-sim");
const CLASS: PCWSTR = w!("com.devhq.app-sic");
const TITLE: PCWSTR = w!("com.devhq.app-siw");

/// `cwd|arg0|arg1...` - what every WinT understands, but an argument with a
/// `|` in it is split in two.
const DATA_PIPES: usize = 1542;
/// `cwd\0arg0\0arg1...` - exact, but only understood by newer builds.
const DATA_NULS: usize = 1543;

/// How long a copy that finds the mutex taken waits for the holder's window:
/// one that started a moment ago may not have made it yet.
const HOLDER_WAIT: Duration = Duration::from_secs(3);
/// How long the running WinT gets to take the arguments.
const SEND_WAIT_MS: u32 = 10_000;

/// The app once it exists, and the command lines handed over before it did.
/// One lock for both, so a hand-over can never land between the two.
static RECEIVER: Mutex<(Option<AppHandle>, Vec<Vec<String>>)> = Mutex::new((None, Vec::new()));
/// The mutex handle, held for the life of the process.
static HELD: AtomicIsize = AtomicIsize::new(0);

/// Hand this command line to a WinT that is already running and return false,
/// in which case the caller exits; or become the WinT that is running and
/// return true.
pub fn claim(argv: &[String]) -> bool {
    let taken = unsafe {
        let handle = CreateMutexW(None, true, MUTEX);
        let taken = GetLastError() == ERROR_ALREADY_EXISTS;
        if let Ok(handle) = handle {
            HELD.store(handle.0 as isize, Ordering::SeqCst);
        }
        taken
    };
    // Someone answering is the only thing that counts. A holder that has just
    // started is given a moment to put its window up.
    let deadline = Instant::now() + if taken { HOLDER_WAIT } else { Duration::ZERO };
    loop {
        if let Some(running) = running_window() {
            hand_over(running, argv);
            return false;
        }
        if Instant::now() >= deadline {
            break;
        }
        std::thread::sleep(Duration::from_millis(25));
    }
    if taken {
        crate::health::record(
            "instance",
            "another WinT holds the single-instance lock but no longer answers on it \
             (it is stuck on its way out) - starting anyway, and taking over the hand-over window",
        );
    }
    listen();
    true
}

/// From here on, hand-overs go straight to `app`; any that came first are
/// delivered now.
pub fn attach(app: AppHandle) {
    let queued = {
        let mut receiver = RECEIVER.lock().unwrap_or_else(|e| e.into_inner());
        receiver.0 = Some(app.clone());
        std::mem::take(&mut receiver.1)
    };
    for args in queued {
        crate::deliver_tool_arg(&app, &args);
    }
}

fn running_window() -> Option<HWND> {
    unsafe { FindWindowW(CLASS, TITLE) }
        .ok()
        .filter(|hwnd| !hwnd.0.is_null())
}

fn hand_over(running: HWND, argv: &[String]) {
    unsafe {
        // This copy was started by whatever the user just clicked, so it may
        // bring a window forward; the running WinT is the one that will.
        let mut pid = 0u32;
        GetWindowThreadProcessId(running, Some(&mut pid));
        if pid != 0 {
            let _ = AllowSetForegroundWindow(pid);
        }
    }
    let cwd = std::env::current_dir()
        .map(|dir| dir.to_string_lossy().into_owned())
        .unwrap_or_default();
    // The form every WinT reads, unless an argument would be cut by it.
    let (kind, mut data) = if argv.iter().any(|arg| arg.contains('|')) {
        let mut data = cwd;
        for arg in argv {
            data.push('\0');
            data.push_str(arg);
        }
        (DATA_NULS, data.into_bytes())
    } else {
        let mut data = cwd;
        for arg in argv {
            data.push('|');
            data.push_str(arg);
        }
        (DATA_PIPES, data.into_bytes())
    };
    data.push(0);
    let copy = COPYDATASTRUCT {
        dwData: kind,
        cbData: data.len() as u32,
        lpData: data.as_ptr() as *mut _,
    };
    let sent = unsafe {
        SendMessageTimeoutW(
            running,
            WM_COPYDATA,
            WPARAM(0),
            LPARAM(&copy as *const _ as isize),
            SMTO_ABORTIFHUNG,
            SEND_WAIT_MS,
            None,
        )
    };
    if sent.0 == 0 {
        crate::health::record(
            "instance",
            "the running WinT did not take this command line within 10 seconds",
        );
    }
}

/// Put up the hidden window other copies hand over to, on a thread of its own.
fn listen() {
    std::thread::Builder::new()
        .name("wint-single-instance".into())
        .spawn(|| unsafe {
            let instance = GetModuleHandleW(None).unwrap_or_default();
            let class = WNDCLASSEXW {
                cbSize: std::mem::size_of::<WNDCLASSEXW>() as u32,
                lpfnWndProc: Some(window_proc),
                hInstance: instance.into(),
                lpszClassName: CLASS,
                ..Default::default()
            };
            RegisterClassExW(&class);
            // Never shown: hidden top-level windows are still found by
            // `FindWindowW`, which is how other copies look.
            let window = CreateWindowExW(
                WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE | WINDOW_EX_STYLE(0),
                CLASS,
                TITLE,
                WS_POPUP,
                0,
                0,
                0,
                0,
                None,
                None,
                Some(instance.into()),
                None,
            );
            if window.is_err() {
                crate::health::record(
                    "instance",
                    "could not put up the window other copies of WinT hand over to",
                );
                return;
            }
            let mut message = MSG::default();
            while GetMessageW(&mut message, None, 0, 0).0 > 0 {
                let _ = TranslateMessage(&message);
                DispatchMessageW(&message);
            }
        })
        .ok();
}

unsafe extern "system" fn window_proc(
    hwnd: HWND,
    msg: u32,
    wparam: WPARAM,
    lparam: LPARAM,
) -> LRESULT {
    if msg != WM_COPYDATA {
        return DefWindowProcW(hwnd, msg, wparam, lparam);
    }
    let copy = &*(lparam.0 as *const COPYDATASTRUCT);
    if copy.lpData.is_null() || (copy.dwData != DATA_PIPES && copy.dwData != DATA_NULS) {
        return LRESULT(0);
    }
    let bytes = std::slice::from_raw_parts(copy.lpData as *const u8, copy.cbData as usize);
    let text = String::from_utf8_lossy(bytes);
    let text = text.trim_end_matches('\0');
    let separator = if copy.dwData == DATA_NULS { '\0' } else { '|' };
    // The first field is the sender's working folder; the rest is its
    // command line, program first, the way `std::env::args` gives it.
    let args: Vec<String> = text.split(separator).skip(1).map(str::to_string).collect();
    // Answered at once, so the sender can exit; the work happens elsewhere.
    std::thread::spawn(move || deliver(args));
    LRESULT(1)
}

fn deliver(args: Vec<String>) {
    let app = {
        let mut receiver = RECEIVER.lock().unwrap_or_else(|e| e.into_inner());
        match receiver.0.clone() {
            Some(app) => app,
            None => {
                receiver.1.push(args);
                return;
            }
        }
    };
    crate::deliver_tool_arg(&app, &args);
}
