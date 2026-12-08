//! What was stuck around WinT while its pages were.
//!
//! The page pulse (`health::page_pulse`) found a freeze the drawing-thread
//! watchdog could not: every page in every window going quiet at once, for
//! seconds or minutes, while the native thread kept answering - and, on the
//! worst of them, Explorer going down with it, until `wint.exe` was killed.
//! A pulse can only say *that* it happened. This says what was stuck at the
//! time, in two steps:
//!
//! - **Quick checks**, written beside the first report of an episode: does
//!   the async runtime every command runs on still run a task, does the
//!   WebView2 engine's window answer a message, does the taskbar, and which
//!   window has the foreground. Each is bounded to half a second.
//! - **Memory dumps**, once an episode has lasted long enough to be the real
//!   thing: of WinT, of its WebView2 engine and of Explorer, so the exact
//!   stack of every thread in all three can be read afterwards. They are
//!   written by a second copy of `wint.exe` started only for that, because a
//!   process that dumps itself suspends its own threads and can wedge on a
//!   lock one of them is holding. They go to `%LOCALAPPDATA%\WinT\dumps`,
//!   apart from the logs: they hold whatever those processes had in memory,
//!   so they never leave this PC unless someone carries them off by hand.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

const HELPER_FLAG: &str = "--wint-freeze-dump=";
/// Dump sets kept; older ones are removed as a new one is written.
const KEEP_SETS: usize = 3;

/// A copy of WinT started only to write dumps. Returns the exit code when this
/// process is that copy, before anything else in `run` has happened.
pub fn helper(argv: &[String]) -> Option<i32> {
    let spec = argv.iter().find_map(|arg| arg.strip_prefix(HELPER_FLAG))?;
    // `<dir>|<pid>:<name>,<pid>:<name>`
    let (dir, targets) = spec.split_once('|')?;
    let dir = std::path::PathBuf::from(dir);
    let _ = std::fs::create_dir_all(&dir);
    let mut written = 0;
    for target in targets.split(',') {
        let Some((pid, name)) = target.split_once(':') else { continue };
        let Ok(pid) = pid.parse::<u32>() else { continue };
        let safe: String = name
            .chars()
            .map(|c| if c.is_ascii_alphanumeric() || c == '-' { c } else { '_' })
            .collect();
        #[cfg(windows)]
        if write_dump(pid, &dir.join(format!("{safe}-{pid}.dmp"))).is_ok() {
            written += 1;
        }
        #[cfg(not(windows))]
        let _ = (pid, safe);
    }
    Some(if written > 0 { 0 } else { 1 })
}

#[cfg(windows)]
fn write_dump(pid: u32, path: &std::path::Path) -> Result<(), String> {
    use std::os::windows::io::AsRawHandle;
    use windows::Win32::Foundation::{CloseHandle, HANDLE};
    use windows::Win32::System::Diagnostics::Debug::{
        MiniDumpWithHandleData, MiniDumpWithProcessThreadData, MiniDumpWithThreadInfo,
        MiniDumpWithUnloadedModules, MiniDumpWriteDump,
    };
    use windows::Win32::System::Threading::{
        OpenProcess, PROCESS_QUERY_INFORMATION, PROCESS_VM_READ,
    };
    let file = std::fs::File::create(path).map_err(|e| e.to_string())?;
    unsafe {
        let process = OpenProcess(PROCESS_QUERY_INFORMATION | PROCESS_VM_READ, false, pid)
            .map_err(|e| e.to_string())?;
        // Stacks, threads, handles and modules: what a hang is read from,
        // without the whole heap that would make each dump hundreds of MB.
        let kind = MiniDumpWithThreadInfo
            | MiniDumpWithUnloadedModules
            | MiniDumpWithHandleData
            | MiniDumpWithProcessThreadData;
        let result = MiniDumpWriteDump(
            process,
            pid,
            HANDLE(file.as_raw_handle()),
            kind,
            None,
            None,
            None,
        );
        let _ = CloseHandle(process);
        result.map_err(|e| e.to_string())
    }
}

/// The quick checks, as one line for the log. Bounded: well under two seconds
/// even when everything it asks is stuck.
pub fn surroundings(app: &tauri::AppHandle) -> String {
    let mut parts = vec![runtime_answers()];
    #[cfg(windows)]
    unsafe {
        parts.push(engine_answers(app));
        parts.push(taskbar_answers());
        parts.push(foreground());
    }
    #[cfg(not(windows))]
    let _ = app;
    parts.join(" — ")
}

/// Every command, the pulse included, runs as a task on this runtime. If its
/// workers are all held by something blocking, no command answers and every
/// page looks dead while its script is fine.
fn runtime_answers() -> String {
    let asked = Instant::now();
    let done = Arc::new(AtomicBool::new(false));
    let flag = done.clone();
    tauri::async_runtime::spawn(async move { flag.store(true, Ordering::SeqCst) });
    while asked.elapsed() < Duration::from_millis(500) {
        if done.load(Ordering::SeqCst) {
            return format!("async runtime answered in {} ms", asked.elapsed().as_millis());
        }
        std::thread::sleep(Duration::from_millis(5));
    }
    "ASYNC RUNTIME DID NOT RUN A TASK IN 500 ms".into()
}

/// `WM_NULL`, which does nothing, with a deadline: the plainest way to ask
/// whether a window's thread is pumping its messages.
#[cfg(windows)]
unsafe fn answers(hwnd: windows::Win32::Foundation::HWND) -> String {
    use windows::Win32::Foundation::{LPARAM, WPARAM};
    use windows::Win32::UI::WindowsAndMessaging::{
        IsHungAppWindow, SendMessageTimeoutW, SMTO_ABORTIFHUNG, SMTO_BLOCK, WM_NULL,
    };
    let asked = Instant::now();
    let ok = SendMessageTimeoutW(
        hwnd,
        WM_NULL,
        WPARAM(0),
        LPARAM(0),
        SMTO_ABORTIFHUNG | SMTO_BLOCK,
        500,
        None,
    )
    .0 != 0;
    let hung = IsHungAppWindow(hwnd).as_bool();
    match (ok, hung) {
        (true, _) => format!("answers in {} ms", asked.elapsed().as_millis()),
        (false, true) => "DOES NOT ANSWER (Windows calls it hung)".into(),
        (false, false) => "DOES NOT ANSWER in 500 ms".into(),
    }
}

/// The WebView2 engine draws into a child window it owns inside ours. That
/// window's thread is the engine's, so whether it answers says whether the
/// engine every page shares is turning.
#[cfg(windows)]
unsafe fn engine_answers(app: &tauri::AppHandle) -> String {
    use tauri::Manager;
    use windows::core::BOOL;
    use windows::Win32::Foundation::{HWND, LPARAM};
    use windows::Win32::UI::WindowsAndMessaging::{EnumChildWindows, GetWindowThreadProcessId};

    let Some(hwnd) = app
        .webview_windows()
        .values()
        .find_map(|window| window.hwnd().ok())
    else {
        return "no window to find the engine in".into();
    };
    struct Search {
        own: u32,
        found: Option<HWND>,
    }
    unsafe extern "system" fn visit(child: HWND, data: LPARAM) -> BOOL {
        let search = unsafe { &mut *(data.0 as *mut Search) };
        let mut pid = 0u32;
        unsafe { GetWindowThreadProcessId(child, Some(&mut pid)) };
        if pid != 0 && pid != search.own {
            search.found = Some(child);
            return BOOL(0);
        }
        BOOL(1)
    }
    let mut search = Search { own: std::process::id(), found: None };
    let _ = EnumChildWindows(Some(hwnd), Some(visit), LPARAM(&mut search as *mut Search as isize));
    match search.found {
        Some(engine) => format!("the WebView2 engine's window {}", answers(engine)),
        None => "the WebView2 engine's window was not found".into(),
    }
}

#[cfg(windows)]
unsafe fn taskbar_answers() -> String {
    use windows::Win32::UI::WindowsAndMessaging::FindWindowW;
    match FindWindowW(windows::core::w!("Shell_TrayWnd"), None) {
        Ok(tray) => format!("the taskbar {}", answers(tray)),
        Err(_) => "no taskbar window".into(),
    }
}

#[cfg(windows)]
unsafe fn foreground() -> String {
    use windows::Win32::UI::WindowsAndMessaging::{
        GetForegroundWindow, GetWindowThreadProcessId, IsHungAppWindow,
    };
    let hwnd = GetForegroundWindow();
    if hwnd.0.is_null() {
        return "nothing has the foreground".into();
    }
    let mut pid = 0u32;
    GetWindowThreadProcessId(hwnd, Some(&mut pid));
    let exe = process_name(pid).unwrap_or_else(|| format!("pid {pid}"));
    let hung = if IsHungAppWindow(hwnd).as_bool() { ", HUNG" } else { "" };
    format!("foreground: {exe}{hung}")
}

#[cfg(windows)]
fn process_name(pid: u32) -> Option<String> {
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32,
        PROCESS_QUERY_LIMITED_INFORMATION,
    };
    unsafe {
        let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
        let mut buffer = [0u16; 260];
        let mut len = buffer.len() as u32;
        let ok = QueryFullProcessImageNameW(
            process,
            PROCESS_NAME_WIN32,
            windows::core::PWSTR(buffer.as_mut_ptr()),
            &mut len,
        )
        .is_ok();
        let _ = CloseHandle(process);
        ok.then(|| {
            let path = String::from_utf16_lossy(&buffer[..len as usize]);
            path.rsplit('\\').next().unwrap_or(&path).to_string()
        })
    }
}

/// WinT's own WebView2 engine: the `msedgewebview2.exe` this process started.
/// Its renderers are its children, not ours, so the direct children are the
/// engine (one per environment).
#[cfg(windows)]
fn engine_pids() -> Vec<u32> {
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W,
        TH32CS_SNAPPROCESS,
    };
    let own = std::process::id();
    let mut found = Vec::new();
    unsafe {
        let Ok(snapshot) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else {
            return found;
        };
        let mut entry = PROCESSENTRY32W {
            dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32,
            ..Default::default()
        };
        let mut more = Process32FirstW(snapshot, &mut entry).is_ok();
        while more {
            let len = entry.szExeFile.iter().position(|&c| c == 0).unwrap_or(entry.szExeFile.len());
            let name = String::from_utf16_lossy(&entry.szExeFile[..len]);
            if entry.th32ParentProcessID == own && name.eq_ignore_ascii_case("msedgewebview2.exe") {
                found.push(entry.th32ProcessID);
            }
            more = Process32NextW(snapshot, &mut entry).is_ok();
        }
        let _ = CloseHandle(snapshot);
    }
    found
}

#[cfg(windows)]
fn explorer_pid() -> Option<u32> {
    use windows::Win32::UI::WindowsAndMessaging::{FindWindowW, GetWindowThreadProcessId};
    unsafe {
        let tray = FindWindowW(windows::core::w!("Shell_TrayWnd"), None).ok()?;
        let mut pid = 0u32;
        GetWindowThreadProcessId(tray, Some(&mut pid));
        (pid != 0).then_some(pid)
    }
}

fn dumps_root() -> Option<std::path::PathBuf> {
    let local = std::env::var_os("LOCALAPPDATA")?;
    Some(std::path::PathBuf::from(local).join("WinT").join("dumps"))
}

/// Start the helper that dumps WinT, its engine and Explorer, and return where
/// the dumps are going. Does not wait for it.
pub fn capture() -> Result<std::path::PathBuf, String> {
    let root = dumps_root().ok_or("no LOCALAPPDATA")?;
    let _ = std::fs::create_dir_all(&root);
    // Oldest sets out first, so a day of freezes cannot fill the disk.
    if let Ok(entries) = std::fs::read_dir(&root) {
        let mut sets: Vec<_> = entries.flatten().filter(|e| e.path().is_dir()).map(|e| e.path()).collect();
        sets.sort();
        while sets.len() >= KEEP_SETS {
            let _ = std::fs::remove_dir_all(sets.remove(0));
        }
    }
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let dir = root.join(format!("freeze-{stamp}"));
    let mut targets = vec![format!("{}:wint", std::process::id())];
    #[cfg(windows)]
    {
        targets.extend(engine_pids().into_iter().map(|pid| format!("{pid}:msedgewebview2")));
        if let Some(pid) = explorer_pid() {
            targets.push(format!("{pid}:explorer"));
        }
    }
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let mut command = std::process::Command::new(exe);
    command.arg(format!("{HELPER_FLAG}{}|{}", dir.display(), targets.join(",")));
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // No console flashing up for a debug build's helper.
        command.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    command.spawn().map_err(|e| e.to_string())?;
    Ok(dir)
}
