//! Why the window stopped answering.
//!
//! A freeze leaves nothing behind. By the time anyone can describe it the
//! moment is gone, and the next run starts clean — so this records, while the
//! app runs, the few things that turn "it froze" into a cause:
//!
//! - **Every piece of off-thread work**, because all of it goes through one
//!   door (`off_thread`). What is running, since when, and from which line of
//!   which file — no call site has to say so, the caller's location is taken
//!   from the compiler.
//! - **The main thread's pulse.** The watchdog asks the thread that draws the
//!   window to answer, every second. When an answer takes longer than a blink,
//!   the window was not repainting, and that is written down with everything
//!   that was in flight at the time — which is the list the cause is in.
//! - **Panics**, with their location and backtrace. A panic in a command
//!   thread is otherwise silent.
//!
//! It all lands in one file under `%LOCALAPPDATA%\WinT\logs`, kept small
//! enough to read and rotated once so a crash cannot be pushed out of it by
//! whatever the app did next. Nothing here reaches the network, and the log
//! holds paths and command names, never file contents.

use std::collections::HashMap;
use std::io::Write;
use std::sync::atomic::{AtomicBool, AtomicIsize, AtomicU32, AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

/// Work in flight, by a number handed out in order.
static IN_FLIGHT: Mutex<Option<HashMap<u64, Job>>> = Mutex::new(None);
static NEXT_JOB: AtomicU64 = AtomicU64::new(1);
static STARTED: Mutex<Option<Instant>> = Mutex::new(None);

/// How long the main thread has to answer before the window counts as stuck.
const STUCK_MS: u64 = 1_500;
/// How long a single piece of off-thread work may take before it is worth a line.
const SLOW_MS: u128 = 2_000;
/// How often a stuck window is reported again while it stays stuck.
const STILL_STUCK: Duration = Duration::from_secs(5);
const MAX_BYTES: u64 = 512 * 1024;
/// How long the window may be stuck before the user is asked whether to
/// restart WinT. Past the five seconds after which Windows calls the window
/// Not Responding, and long enough that an ordinary slow moment never asks.
const ASK_AFTER: Duration = Duration::from_secs(15);
/// After "keep waiting", how long until the same stall asks again.
const ASK_AGAIN: Duration = Duration::from_secs(60);
/// A stall that ended by itself is shown in the fault dialog from this long.
const HANG_SHOWN: Duration = Duration::from_secs(10);
/// A visible page that has not pulsed for this long is reloaded.
const PAGE_RELOAD_AFTER: Duration = Duration::from_secs(10);
/// How long a drag may hold the window before it is cancelled. Under the five
/// seconds after which Windows offers to close a window that is not answering.
const DRAG_CANCEL_AFTER: Duration = Duration::from_secs(3);

#[derive(Clone)]
struct Job {
    /// `file:line` of whoever asked for the work.
    origin: &'static str,
    at: Instant,
}

pub(crate) fn log_dir() -> Option<std::path::PathBuf> {
    let local = std::env::var_os("LOCALAPPDATA")?;
    Some(std::path::PathBuf::from(local).join("WinT").join("logs"))
}

pub fn log_path() -> Option<std::path::PathBuf> {
    Some(log_dir()?.join("health.log"))
}

pub(crate) fn stamp() -> String {
    // Local wall-clock time is what a user comparing this against "it froze
    // around three" needs, and the offset is whatever Windows says it is.
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default();
    let secs = now.as_secs();
    let (h, m, s) = ((secs / 3600) % 24, (secs / 60) % 60, secs % 60);
    format!("{h:02}:{m:02}:{s:02}.{:03}Z", now.subsec_millis())
}

/// One line in the log. Never fails loudly: a diagnostic that takes the app
/// down with it would be worse than the fault it is recording.
///
/// The drawing thread does not touch the disk, not even for this: a line it
/// records is handed to a writer thread and it moves on. Every other thread
/// writes its own line straight away, because the lines about a stall are
/// written while the user may be seconds from killing WinT, and a line still
/// in a queue when that happens is a line lost. A panic, a restart or the exit
/// on the drawing thread is written straight away for the same reason.
pub fn record(kind: &str, text: impl AsRef<str>) {
    // The rail's process writes to the same file, and says so on every line:
    // a freeze is only explained by knowing whose thread it was.
    let who = if crate::rail::is_rail() { "rail: " } else { "" };
    let mut line = format!("{} {:<9} {}{}\n", stamp(), kind, who, text.as_ref());
    // Lines that come right before the process ends - a panic, a restart, the
    // way out - are written straight away even here: queued, they would
    // still be in the queue when the process is gone.
    let last_words = matches!(kind, "PANIC" | "recovery" | "exit" | "hang");
    if !last_words && on_main_thread() {
        if let Some(writer) = writer() {
            match writer.send(line) {
                Ok(()) => return,
                Err(unsent) => line = unsent.0,
            }
        }
        // No writer thread could be started: a slow line beats a lost one.
    }
    write_line(&line);
}

/// The thread the drawing thread's lines are written on, started with the
/// first of them.
fn writer() -> Option<&'static std::sync::mpsc::Sender<String>> {
    static WRITER: std::sync::OnceLock<Option<std::sync::mpsc::Sender<String>>> =
        std::sync::OnceLock::new();
    WRITER
        .get_or_init(|| {
            let (tx, rx) = std::sync::mpsc::channel::<String>();
            std::thread::Builder::new()
                .name("wint-health-log".into())
                .spawn(move || {
                    for line in rx {
                        write_line(&line);
                    }
                })
                .ok()
                .map(|_| tx)
        })
        .as_ref()
}

fn write_line(line: &str) {
    let Some(path) = log_path() else { return };
    let _ = (|| -> std::io::Result<()> {
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir)?;
        }
        // One rotation, so the file a crash is in survives the next session.
        if std::fs::metadata(&path).map(|meta| meta.len()).unwrap_or(0) > MAX_BYTES {
            let _ = std::fs::rename(&path, path.with_extension("log.1"));
        }
        let mut file = std::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(&path)?;
        file.write_all(line.as_bytes())
    })();
}

/// Start recording: a panic hook, and the line that separates this run from
/// whatever the file already held. `version` is the app's own, which lives in
/// `tauri.conf.json` — the crate's version is a different number and would
/// make every line in here disagree with the one in the status bar.
pub fn start(version: &str) {
    unsafe {
        use windows::Win32::Foundation::{DuplicateHandle, DUPLICATE_SAME_ACCESS, HANDLE};
        use windows::Win32::System::Threading::{
            GetCurrentProcess, GetCurrentThread, GetCurrentThreadId,
        };
        MAIN_THREAD.store(GetCurrentThreadId(), Ordering::SeqCst);
        let me = GetCurrentProcess();
        let mut handle = HANDLE::default();
        if DuplicateHandle(
            me,
            GetCurrentThread(),
            me,
            &mut handle,
            0,
            false,
            DUPLICATE_SAME_ACCESS,
        )
        .is_ok()
        {
            MAIN_HANDLE.store(handle.0 as isize, Ordering::SeqCst);
        }
    }
    *STARTED.lock().unwrap_or_else(|e| e.into_inner()) = Some(Instant::now());
    *IN_FLIGHT.lock().unwrap_or_else(|e| e.into_inner()) = Some(HashMap::new());
    record(
        "start",
        format!(
            "WinT {version} on {}",
            std::env::var("COMPUTERNAME").unwrap_or_else(|_| "this PC".into())
        ),
    );

    let previous = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        let where_at = info
            .location()
            .map(|at| format!("{}:{}", at.file(), at.line()))
            .unwrap_or_else(|| "unknown".into());
        let what = info
            .payload()
            .downcast_ref::<&str>()
            .map(|s| (*s).to_string())
            .or_else(|| info.payload().downcast_ref::<String>().cloned())
            .unwrap_or_else(|| "a panic with no message".into());
        record("PANIC", format!("{what} — at {where_at}"));
        let in_flight = in_flight_summary();
        record(
            "PANIC",
            format!(
                "blocking calls: {} — in flight: {in_flight}",
                native_summary(),
            ),
        );
        // Off the main thread the panic ends one thread and WinT carries on,
        // so the user is told what that cost them. On the main thread there
        // is no carrying on; `recovery` leaves the note for the next run.
        if !on_main_thread() {
            crate::faults::panicked(&what, &where_at, &in_flight);
        }
        // The default hook prints and, where it is asked to, captures the
        // backtrace; it runs after this so the log has the cause first.
        previous(info);
    }));
}

/// Note the start of a piece of off-thread work; the returned id ends it.
pub fn job_started(origin: &'static str) -> u64 {
    let id = NEXT_JOB.fetch_add(1, Ordering::Relaxed);
    if let Some(jobs) = IN_FLIGHT.lock().unwrap_or_else(|e| e.into_inner()).as_mut() {
        jobs.insert(
            id,
            Job {
                origin,
                at: Instant::now(),
            },
        );
    }
    id
}

pub fn job_finished(id: u64) {
    let Some(job) = IN_FLIGHT
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .as_mut()
        .and_then(|jobs| jobs.remove(&id))
    else {
        return;
    };
    let took = job.at.elapsed().as_millis();
    if took >= SLOW_MS {
        record("slow", format!("{} took {took} ms", job.origin));
    }
}

/// The last thing the front end said it was doing. A deadlock leaves nothing
/// in flight — the thread is not doing tracked work, it is stopped — so the
/// step the UI had reached is the only thing left to name it by.
static LAST_NOTE: Mutex<Option<(String, Instant)>> = Mutex::new(None);

pub fn note(text: String) {
    *LAST_NOTE.lock().unwrap_or_else(|e| e.into_inner()) = Some((text.clone(), Instant::now()));
    record("ui", text);
}

fn last_note() -> String {
    match LAST_NOTE.lock().unwrap_or_else(|e| e.into_inner()).as_ref() {
        Some((text, at)) => format!("{text} ({} ms ago)", at.elapsed().as_millis()),
        None => "nothing yet".into(),
    }
}

/// Blocking calls into another process that are open right now.
///
/// `spawn_blocking` work shows up in `in_flight_summary`, but a call the
/// drawing thread makes straight into the shell does not: it is not a job,
/// it is that thread stopped mid-instruction. Those are the calls a freeze
/// with "nothing in flight" is actually sitting in, so they are tracked by
/// name and by which thread made them.
/// The thread that draws the window, noted at startup.
static MAIN_THREAD: AtomicU32 = AtomicU32::new(0);

/// Whether the calling thread is the one that draws the window.
pub(crate) fn on_main_thread() -> bool {
    let main = MAIN_THREAD.load(Ordering::SeqCst);
    main != 0 && unsafe { windows::Win32::System::Threading::GetCurrentThreadId() } == main
}

/// A live handle to the thread that draws the window, so its stack can be
/// walked while it is stuck. `GetCurrentThread` only ever returns a
/// pseudo-handle meaning "me", so it is duplicated into a real one.
static MAIN_HANDLE: AtomicIsize = AtomicIsize::new(0);
/// One walk per episode. Suspending a thread is not free, and a second walk
/// of the same stall says nothing the first did not.
static WALKED: AtomicBool = AtomicBool::new(false);

/// Where the drawing thread actually is, frame by frame.
///
/// When a freeze has no work in flight and no blocking call open, everything
/// this file records has already been ruled out, and the only thing left that
/// can name the cause is the stack itself. So it is read the way a debugger
/// reads it: suspend the thread, walk it, let it go.
///
/// Symbols for Windows' own libraries are not on this machine, so most frames
/// come back as a library and an offset rather than a function. That is
/// enough — which library the thread is sitting in is the answer to "what is
/// it waiting for".
fn main_thread_stack() -> String {
    use windows::Win32::Foundation::HANDLE;
    use windows::Win32::System::Diagnostics::Debug::{
        GetThreadContext, StackWalk64, SymFunctionTableAccess64, SymGetModuleBase64, SymInitialize,
        SymSetOptions, CONTEXT, CONTEXT_FULL_AMD64, STACKFRAME64, SYMOPT_DEFERRED_LOADS,
        SYMOPT_LOAD_LINES, SYMOPT_UNDNAME,
    };
    use windows::Win32::System::Threading::{GetCurrentProcess, ResumeThread, SuspendThread};

    // CONTEXT must be 16-byte aligned on x64 or the read comes back wrong.
    #[repr(align(16))]
    struct Aligned(CONTEXT);

    // `StackWalk64` takes these as raw callbacks, so they are handed over as
    // the shape it asks for rather than the crate's safe wrappers.
    unsafe extern "system" fn table_access(process: HANDLE, address: u64) -> *mut std::ffi::c_void {
        SymFunctionTableAccess64(process, address)
    }
    unsafe extern "system" fn module_base(process: HANDLE, address: u64) -> u64 {
        SymGetModuleBase64(process, address)
    }

    const MAX_FRAMES: usize = 24;
    let raw = MAIN_HANDLE.load(Ordering::SeqCst);
    if raw == 0 {
        return "no handle to the drawing thread".into();
    }
    let thread = HANDLE(raw as *mut std::ffi::c_void);
    let process = unsafe { GetCurrentProcess() };

    // dbghelp is set up once, and only ever here: nothing else in the app
    // needs it, and it is not worth its cost until something has gone wrong.
    //
    // The options are the difference between a stack and an answer. Without
    // them a freeze left twenty-four `wint+0x1d464b4` — a module and an offset
    // nothing on the machine can turn back into a function, because a release
    // build has no symbols beside it and a dev build's PDB is only read if
    // dbghelp is asked to. `LOAD_LINES` is what carries the file and line
    // through, `UNDNAME` turns the mangled name back into a readable one, and
    // `DEFERRED_LOADS` keeps all of it off the clock until a frame is actually
    // being named.
    static READY: AtomicBool = AtomicBool::new(false);
    if !READY.swap(true, Ordering::SeqCst) {
        unsafe {
            SymSetOptions(SYMOPT_LOAD_LINES | SYMOPT_UNDNAME | SYMOPT_DEFERRED_LOADS);
            let _ = SymInitialize(process, None, true);
        }
    }

    let mut frames: Vec<u64> = Vec::new();
    unsafe {
        if SuspendThread(thread) == u32::MAX {
            return "the drawing thread could not be suspended".into();
        }
        let mut context = Aligned(CONTEXT {
            ContextFlags: CONTEXT_FULL_AMD64,
            ..Default::default()
        });
        if GetThreadContext(thread, &mut context.0).is_ok() {
            let mut frame = STACKFRAME64::default();
            frame.AddrPC.Offset = context.0.Rip;
            frame.AddrPC.Mode = windows::Win32::System::Diagnostics::Debug::AddrModeFlat;
            frame.AddrFrame.Offset = context.0.Rbp;
            frame.AddrFrame.Mode = windows::Win32::System::Diagnostics::Debug::AddrModeFlat;
            frame.AddrStack.Offset = context.0.Rsp;
            frame.AddrStack.Mode = windows::Win32::System::Diagnostics::Debug::AddrModeFlat;
            while frames.len() < MAX_FRAMES {
                let walked = StackWalk64(
                    0x8664, // IMAGE_FILE_MACHINE_AMD64
                    process,
                    thread,
                    &mut frame,
                    std::ptr::addr_of_mut!(context.0).cast(),
                    None,
                    Some(table_access),
                    Some(module_base),
                    None,
                );
                if !walked.as_bool() || frame.AddrPC.Offset == 0 {
                    break;
                }
                frames.push(frame.AddrPC.Offset);
            }
        }
        // Back on its feet before anything slow is done with what was read.
        ResumeThread(thread);
    }

    if frames.is_empty() {
        return "the stack could not be walked".into();
    }
    frames
        .iter()
        .map(|&address| unsafe { describe_frame(process, address) })
        .collect::<Vec<_>>()
        .join(" < ")
}

/// One frame, named as far as the symbols on this machine allow: the function
/// and the line where there is a PDB, the module and an offset where there is
/// not, and the bare address where even the module is unknown.
///
/// Every step degrades on its own, because the frames that matter most are the
/// ones least likely to be fully named — a wedge inside the shell or the
/// webview is all Microsoft modules, and `KERNELBASE+0xde298` with no public
/// symbols is still worth more than nothing.
#[cfg(windows)]
unsafe fn describe_frame(
    process: windows::Win32::Foundation::HANDLE,
    address: u64,
) -> String {
    use windows::Win32::System::Diagnostics::Debug::{
        SymFromAddrW, SymGetLineFromAddrW64, SymGetModuleBase64, SymGetModuleInfoW64,
        IMAGEHLP_LINEW64, IMAGEHLP_MODULEW64, SYMBOL_INFOW,
    };

    // SYMBOL_INFOW's name is written past the end of the struct, so it is
    // given a struct with room after it and told how much there is.
    const NAME_CHARS: usize = 256;
    #[repr(C)]
    struct Named {
        info: SYMBOL_INFOW,
        rest: [u16; NAME_CHARS],
    }
    let mut named = Named {
        info: SYMBOL_INFOW {
            SizeOfStruct: std::mem::size_of::<SYMBOL_INFOW>() as u32,
            MaxNameLen: NAME_CHARS as u32,
            ..Default::default()
        },
        rest: [0; NAME_CHARS],
    };

    let base = unsafe { SymGetModuleBase64(process, address) };
    let module = {
        let mut info = IMAGEHLP_MODULEW64 {
            SizeOfStruct: std::mem::size_of::<IMAGEHLP_MODULEW64>() as u32,
            ..Default::default()
        };
        if base != 0 && unsafe { SymGetModuleInfoW64(process, address, &mut info) }.is_ok() {
            let name = String::from_utf16_lossy(&info.ModuleName);
            Some(name.trim_end_matches('\0').to_string())
        } else {
            None
        }
    };

    let mut displacement = 0u64;
    let symbol = if unsafe {
        SymFromAddrW(
            process,
            address,
            Some(&mut displacement),
            std::ptr::addr_of_mut!(named.info),
        )
    }
    .is_ok()
    {
        // The name runs from the last field of the struct into the room after
        // it, for as many characters as dbghelp says it wrote.
        let chars = (named.info.NameLen as usize).min(NAME_CHARS);
        let start = named.info.Name.as_ptr();
        let name = String::from_utf16_lossy(unsafe { std::slice::from_raw_parts(start, chars) });
        let name = name.trim_end_matches('\0').to_string();
        (!name.is_empty()).then_some(name)
    } else {
        None
    };

    let mut line_displacement = 0u32;
    let mut line = IMAGEHLP_LINEW64 {
        SizeOfStruct: std::mem::size_of::<IMAGEHLP_LINEW64>() as u32,
        ..Default::default()
    };
    let at = if unsafe { SymGetLineFromAddrW64(process, address, &mut line_displacement, &mut line) }
        .is_ok()
        && !line.FileName.is_null()
    {
        let file = unsafe { line.FileName.to_string() }.unwrap_or_default();
        // The full path is a build machine's, not this one's, and the tail is
        // the part anyone reads.
        let short = file.rsplit(['\\', '/']).next().unwrap_or(&file).to_string();
        (!short.is_empty()).then(|| format!(" ({short}:{})", line.LineNumber))
    } else {
        None
    };

    match (module, symbol) {
        (Some(module), Some(symbol)) => format!(
            "{module}!{symbol}+0x{displacement:x}{}",
            at.unwrap_or_default()
        ),
        (Some(module), None) => format!("{module}+0x{:x}", address - base),
        (None, Some(symbol)) => format!("{symbol}+0x{displacement:x}{}", at.unwrap_or_default()),
        (None, None) => format!("0x{address:x}"),
    }
}

/// What Windows itself thinks the drawing thread is doing.
///
/// The watchdog cannot tell a wedged window from a healthy one with a menu
/// open: a menu runs its own message loop, so the event loop is not pumping
/// either way and the watchdog's question goes unanswered for as long as the
/// menu is up. That made every open menu look like a freeze.
///
/// Windows knows the difference. `GetGUIThreadInfo` says whether the thread
/// is in menu mode and which window owns the menu, and `IsHungAppWindow` is
/// the same judgement the shell uses when it decides to paint the grey frame
/// over an app. Between them: menu mode and not hung is a menu someone has
/// open, and anything else is the app in trouble.
fn gui_state() -> String {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::{
        GetGUIThreadInfo, IsHungAppWindow, GUITHREADINFO, GUI_INMENUMODE, GUI_INMOVESIZE,
        GUI_POPUPMENUMODE, GUI_SYSTEMMENUMODE,
    };
    let thread = MAIN_THREAD.load(Ordering::SeqCst);
    if thread == 0 {
        return "not known yet".into();
    }
    let mut info = GUITHREADINFO {
        cbSize: std::mem::size_of::<GUITHREADINFO>() as u32,
        ..Default::default()
    };
    let mut parts: Vec<String> = Vec::new();
    if unsafe { GetGUIThreadInfo(thread, &mut info) }.is_ok() {
        let flags = info.flags.0;
        for (bit, name) in [
            (GUI_INMENUMODE.0, "in menu mode"),
            (GUI_POPUPMENUMODE.0, "a popup menu is up"),
            (GUI_SYSTEMMENUMODE.0, "the system menu is up"),
            (GUI_INMOVESIZE.0, "moving or sizing a window"),
        ] {
            if flags & bit != 0 {
                parts.push(name.into());
            }
        }
        if parts.is_empty() {
            parts.push("no menu, not moving".into());
        }
        if !info.hwndMenuOwner.0.is_null() {
            parts.push(format!("menu owner {:?}", info.hwndMenuOwner.0));
        }
        if !info.hwndCapture.0.is_null() {
            parts.push(format!("mouse captured by {:?}", info.hwndCapture.0));
        }
    } else {
        parts.push("Windows would not say".into());
    }
    let docked = crate::appbar::docked_handle();
    if docked != 0 {
        // Printed alongside the menu owner: whether the menu belongs to the
        // rail itself or to the webview inside it is the difference between
        // two quite different bugs.
        parts.push(format!("the rail is {:#x}", docked));
        let hwnd = HWND(docked as *mut std::ffi::c_void);
        parts.push(if unsafe { IsHungAppWindow(hwnd) }.as_bool() {
            "WINDOWS CALLS THE RAIL HUNG".into()
        } else {
            "the rail is not hung".into()
        });
    }
    parts.join(", ")
}

/// End a window menu that holds the drawing thread with nothing on screen.
///
/// A lone Alt reaching a window with no menu bar opens its system menu
/// without drawing it. Windows then runs the menu's own message loop until the
/// next key or click, WinT's event loop does not turn, and every WinT window -
/// the rail included - is dead to the user, who has no menu to close because
/// none is showing. That held WinT for 66 seconds once.
///
/// Only that case is touched: a menu someone opened on purpose draws a popup
/// (class `#32768`) on this thread, and while one is visible this does
/// nothing. Returns whether it cancelled anything.
pub fn cancel_invisible_menu() -> bool {
    use windows::core::BOOL;
    use windows::Win32::Foundation::{HWND, LPARAM, WPARAM};
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumThreadWindows, GetClassNameW, GetGUIThreadInfo, IsWindowVisible, PostMessageW,
        GUITHREADINFO, GUI_INMENUMODE, WM_CANCELMODE,
    };
    let thread = MAIN_THREAD.load(Ordering::SeqCst);
    if thread == 0 {
        return false;
    }
    let mut info = GUITHREADINFO {
        cbSize: std::mem::size_of::<GUITHREADINFO>() as u32,
        ..Default::default()
    };
    if unsafe { GetGUIThreadInfo(thread, &mut info) }.is_err()
        || info.flags.0 & GUI_INMENUMODE.0 == 0
        || info.hwndMenuOwner.0.is_null()
    {
        return false;
    }
    unsafe extern "system" fn visible_menu(hwnd: HWND, found: LPARAM) -> BOOL {
        let mut class = [0u16; 16];
        let len = GetClassNameW(hwnd, &mut class).max(0) as usize;
        if &class[..len] == "#32768".encode_utf16().collect::<Vec<_>>().as_slice()
            && IsWindowVisible(hwnd).as_bool()
        {
            *(found.0 as *mut bool) = true;
            return false.into();
        }
        true.into()
    }
    let mut showing = false;
    unsafe {
        let _ = EnumThreadWindows(
            thread,
            Some(visible_menu),
            LPARAM(std::ptr::addr_of_mut!(showing) as isize),
        );
    }
    if showing {
        return false;
    }
    // Posted, so the menu's own loop picks it up; DefWindowProc ends menu
    // processing on WM_CANCELMODE.
    unsafe {
        PostMessageW(Some(info.hwndMenuOwner), WM_CANCELMODE, WPARAM(0), LPARAM(0)).is_ok()
    }
}

/// How long an invisible menu may hold the drawing thread before it is ended.
const INVISIBLE_MENU_AFTER: Duration = Duration::from_millis(400);

/// What the call was, whether the drawing thread made it, and when it began.
type NativeCall = (&'static str, bool, Instant);
static NATIVE: Mutex<Option<HashMap<u64, NativeCall>>> = Mutex::new(None);
static NEXT_NATIVE: AtomicU64 = AtomicU64::new(1);

/// Note that a blocking call into another process has begun. `on_main` says
/// whether the thread that draws the window is the one waiting — the case
/// that freezes the app rather than merely costing time.
pub fn native_started(what: &'static str, on_main: bool) -> u64 {
    let id = NEXT_NATIVE.fetch_add(1, Ordering::Relaxed);
    NATIVE
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .get_or_insert_with(HashMap::new)
        .insert(id, (what, on_main, Instant::now()));
    id
}

pub fn native_finished(id: u64) {
    if let Some(open) = NATIVE.lock().unwrap_or_else(|e| e.into_inner()).as_mut() {
        open.remove(&id);
    }
}

fn native_summary() -> String {
    let guard = NATIVE.lock().unwrap_or_else(|e| e.into_inner());
    let Some(open) = guard.as_ref().filter(|open| !open.is_empty()) else {
        return "none".into();
    };
    let mut rows: Vec<(u128, &'static str, bool)> = open
        .values()
        .map(|(what, on_main, at)| (at.elapsed().as_millis(), *what, *on_main))
        .collect();
    rows.sort_by_key(|(ms, _, _)| std::cmp::Reverse(*ms));
    rows.iter()
        .take(8)
        .map(|(ms, what, on_main)| {
            let thread = if *on_main {
                "ON THE DRAWING THREAD"
            } else {
                "off-thread"
            };
            format!("{what} ({ms} ms, {thread})")
        })
        .collect::<Vec<_>>()
        .join(", ")
}

/// What is running right now, oldest first — the list a freeze's cause is in.
pub fn in_flight_summary() -> String {
    let guard = IN_FLIGHT.lock().unwrap_or_else(|e| e.into_inner());
    let Some(jobs) = guard.as_ref() else {
        return "nothing recorded".into();
    };
    if jobs.is_empty() {
        return "nothing".into();
    }
    let mut rows: Vec<(u128, &'static str)> = jobs
        .values()
        .map(|job| (job.at.elapsed().as_millis(), job.origin))
        .collect();
    rows.sort_by_key(|(ms, _)| std::cmp::Reverse(*ms));
    rows.iter()
        .take(12)
        .map(|(ms, origin)| format!("{origin} ({ms} ms)"))
        .collect::<Vec<_>>()
        .join(", ")
}

/// Watch the thread that draws the window, for as long as the app runs.
///
/// The test is the only one that matches what a user means by frozen: ask that
/// thread to run something trivial and see how long it takes to come back. A
/// thread busy in a shell call, a COM call or a wait answers late or not at
/// all, and the delay is the freeze, measured rather than guessed.
pub fn watch(app: tauri::AppHandle) {
    static WATCHING: AtomicBool = AtomicBool::new(false);
    if WATCHING.swap(true, Ordering::SeqCst) {
        return;
    }
    std::thread::Builder::new()
        .name("wint-watchdog".into())
        .spawn(move || {
            // Reported when it starts and when it ends, and then every
            // STILL_STUCK_SECS while it lasts. An episode the window never
            // comes back from is the one worth reading, and it used to leave
            // a single line: with nothing after it, there was no telling a
            // four-second stall from a deadlock the user had to kill.
            let mut stuck_since: Option<Instant> = None;
            let mut last_report: Option<Instant> = None;
            // When this thread last looked. It looks every 20 ms while it
            // waits and every second between waits, so a gap of several
            // seconds is the PC that slept, not the window: whatever stall was
            // being timed is over, and timing it on would ask to restart a WinT
            // that is perfectly fine the moment the PC wakes up.
            let mut tick = Instant::now();
            const SLEPT: Duration = Duration::from_secs(3);
            loop {
                std::thread::sleep(Duration::from_secs(1));
                if tick.elapsed() >= SLEPT && stuck_since.is_some() {
                    stuck_since = Some(Instant::now());
                    last_report = None;
                }
                tick = Instant::now();
                let asked = Instant::now();
                let answered = std::sync::Arc::new(AtomicBool::new(false));
                let flag = answered.clone();
                if app.run_on_main_thread(move || flag.store(true, Ordering::SeqCst)).is_err() {
                    // The event loop is gone: the app is on its way out.
                    return;
                }
                // Report from inside the wait, not after it. A freeze the
                // user kills straight away used to end the process before the
                // wait was over, and left no line at all — the one kind of
                // freeze most worth having a line for.
                let deadline = asked + Duration::from_secs(10);
                let mut drag_cancelled = false;
                let mut menu_cancelled = false;
                loop {
                    // Before the deadline test: a sleep overshoots the
                    // deadline too, and must not be counted as a stall.
                    if tick.elapsed() >= SLEPT {
                        if stuck_since.is_some() {
                            stuck_since = Some(Instant::now());
                        }
                        tick = Instant::now();
                        break;
                    }
                    tick = Instant::now();
                    if answered.load(Ordering::SeqCst) || Instant::now() >= deadline {
                        break;
                    }
                    // Well before anything else here: a menu nobody can see is
                    // never what the user wants, and it freezes the rail too.
                    if !menu_cancelled
                        && asked.elapsed() >= INVISIBLE_MENU_AFTER
                        && cancel_invisible_menu()
                    {
                        menu_cancelled = true;
                        record(
                            "menu",
                            format!(
                                "a window menu with nothing on screen held the window for {} ms — ended it",
                                asked.elapsed().as_millis()
                            ),
                        );
                    }
                    // Long enough that only the user can say whether to wait.
                    if let Some(since) = stuck_since {
                        if since.elapsed() >= ASK_AFTER {
                            ask_to_restart(
                                format!(
                                    "The WinT window has not responded for {} seconds.",
                                    since.elapsed().as_secs()
                                ),
                                since,
                                true,
                            );
                        }
                    }
                    // A drag stuck in another program (a browser that does not
                    // answer its drop handler, seen in Windows' own hang
                    // report as AppHangXProcB1 on msedge.exe) is cancelled
                    // here, ahead of the reporting cadence below: at five
                    // seconds Windows marks the window Not Responding and a
                    // click on its ghost ends WinT, so the drag has to be over
                    // before then. Once per episode; the reports below repeat
                    // it if the drag walks straight into another stuck call.
                    if !drag_cancelled
                        && asked.elapsed() >= DRAG_CANCEL_AFTER
                        && crate::explorer::cancel_drag()
                    {
                        drag_cancelled = true;
                        record(
                            "drag",
                            format!(
                                "a drag was stuck in another program for {} ms — cancelled it",
                                asked.elapsed().as_millis()
                            ),
                        );
                    }
                    if asked.elapsed() >= Duration::from_millis(STUCK_MS) {
                        let first = stuck_since.is_none();
                        let since = *stuck_since.get_or_insert(asked);
                        if first || last_report.map_or(true, |at: Instant| at.elapsed() >= STILL_STUCK) {
                            last_report = Some(Instant::now());
                            record(
                                if first { "STUCK" } else { "still stuck" },
                                format!(
                                    "the window has not repainted for {} ms — Windows says: {} — last thing the UI said: {} — blocking calls: {} — in flight: {}",
                                    since.elapsed().as_millis(),
                                    gui_state(),
                                    last_note(),
                                    native_summary(),
                                    in_flight_summary()
                                ),
                            );
                            // A stall of a second or two is ordinary and the
                            // stack of one says nothing. Past STILL_STUCK it
                            // is a window that is not coming back, and then
                            // the stack is the whole answer.
                            if !first && !WALKED.swap(true, Ordering::SeqCst) {
                                record("stack", main_thread_stack());
                            }
                            // The one wedge this thread can do something about
                            // rather than only write down. A drag holds the
                            // window's thread for as long as the drop target
                            // takes, and a drop target in another program that
                            // stops answering holds it indefinitely. This
                            // aborts the call the drag is waiting in and ends
                            // the drag, so the window comes back within a
                            // report or two instead of when the user kills it.
                            if !first && crate::explorer::cancel_drag() {
                                record(
                                    "drag",
                                    "a drag was in the air while the window was stuck — asked \
                                     Windows to end it",
                                );
                            }
                        }
                    }
                    std::thread::sleep(Duration::from_millis(20));
                }
                let took = asked.elapsed();
                if took < Duration::from_millis(STUCK_MS) {
                    if let Some(since) = stuck_since.take() {
                        last_report = None;
                        WALKED.store(false, Ordering::SeqCst);
                        record(
                            "recovered",
                            format!("the window answers again after {} ms", since.elapsed().as_millis()),
                        );
                        *ASK_NOT_BEFORE.lock().unwrap_or_else(|e| e.into_inner()) = None;
                        if since.elapsed() >= HANG_SHOWN {
                            crate::faults::raise(
                                "WinT stopped responding for a while",
                                format!(
                                    "The window did not respond for {} seconds and has come back by itself. If something you clicked in that time did not happen, do it again.",
                                    since.elapsed().as_secs()
                                ),
                                "The cause, if WinT could see it, is in App health.",
                                None,
                            );
                        }
                    }
                    // The question is moot once the window answers.
                    dismiss_ask();
                    // Only with the drawing thread answering: every pulse
                    // reaches Rust through it, so while it is stuck every page
                    // would look stuck too, and the report above already
                    // covers that.
                    check_pages(&app);
                }
            }
        })
        .ok();
}

/// A "WinT is not responding" question is on screen.
static ASKING: AtomicBool = AtomicBool::new(false);
/// The window came back while it was: the answer means nothing.
static ASK_DISMISSED: AtomicBool = AtomicBool::new(false);
/// The question is about the window's own thread, so the window answering
/// again settles it. A question about pages is left for the user.
static ASK_ABOUT_WINDOW: AtomicBool = AtomicBool::new(false);
/// "Keep waiting" holds the next question back until then.
static ASK_NOT_BEFORE: Mutex<Option<Instant>> = Mutex::new(None);
const ASK_CAPTION: windows::core::PCWSTR = windows::core::w!("WinT is not responding");

/// Ask the user whether to restart a WinT that has stopped answering.
///
/// The question cannot come from WinT's own window - that is what is stuck -
/// so it is a plain Windows message box on a thread of its own, which has its
/// own message loop and needs nothing from the stuck one. No is the default:
/// a stray Enter must not throw away the user's windows. Yes starts a fresh
/// WinT and ends this one (`recovery::restart_after_hang`).
fn ask_to_restart(what: String, since: Instant, about_window: bool) {
    if ASK_NOT_BEFORE
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .is_some_and(|at| Instant::now() < at)
    {
        return;
    }
    if ASKING.swap(true, Ordering::SeqCst) {
        return;
    }
    ASK_DISMISSED.store(false, Ordering::SeqCst);
    ASK_ABOUT_WINDOW.store(about_window, Ordering::SeqCst);
    record("hang", format!("{what} — asking whether to restart"));
    let spawned = std::thread::Builder::new()
        .name("wint-hang-question".into())
        .spawn(move || {
            use windows::Win32::UI::WindowsAndMessaging::{
                MessageBoxW, IDYES, MB_DEFBUTTON2, MB_ICONWARNING, MB_SETFOREGROUND, MB_TOPMOST,
                MB_YESNO,
            };
            let text = windows::core::HSTRING::from(format!(
                "{what}\n\nRestart WinT now? Anything you have not saved in its windows will be lost.\n\nChoose No to keep waiting. If it is still stuck in a minute, WinT will ask again."
            ));
            let answer = unsafe {
                MessageBoxW(
                    None,
                    &text,
                    ASK_CAPTION,
                    MB_YESNO | MB_ICONWARNING | MB_DEFBUTTON2 | MB_TOPMOST | MB_SETFOREGROUND,
                )
            };
            ASKING.store(false, Ordering::SeqCst);
            if ASK_DISMISSED.load(Ordering::SeqCst) {
                record("hang", "the window answered again — closed the question");
                return;
            }
            if answer == IDYES {
                record("hang", "the user chose Restart");
                if !crate::recovery::restart_after_hang(since.elapsed().as_secs()) {
                    crate::faults::raise(
                        "WinT could not restart itself",
                        "A new WinT could not be started, so this one was left running. If it stays stuck, close it from the taskbar or Task Manager and open it again.",
                        "",
                        None,
                    );
                }
            } else {
                record("hang", "the user chose to keep waiting");
                *ASK_NOT_BEFORE.lock().unwrap_or_else(|e| e.into_inner()) =
                    Some(Instant::now() + ASK_AGAIN);
            }
        });
    if spawned.is_err() {
        ASKING.store(false, Ordering::SeqCst);
    }
}

/// Close the question if it is up: the window is answering again. Called
/// every second while it is, so a box that appeared a moment after the first
/// attempt is closed by the next.
fn dismiss_ask() {
    if !ASKING.load(Ordering::SeqCst) || !ASK_ABOUT_WINDOW.load(Ordering::SeqCst) {
        return;
    }
    // Only once the box is really there: marked any earlier, a box that
    // appeared a moment later would take the user's Yes as moot.
    unsafe {
        use windows::Win32::Foundation::{LPARAM, WPARAM};
        use windows::Win32::UI::WindowsAndMessaging::{FindWindowW, PostMessageW, IDNO, WM_COMMAND};
        if let Ok(hwnd) = FindWindowW(windows::core::w!("#32770"), ASK_CAPTION) {
            ASK_DISMISSED.store(true, Ordering::SeqCst);
            let _ = PostMessageW(Some(hwnd), WM_COMMAND, WPARAM(IDNO.0 as usize), LPARAM(0));
        }
    }
}

/// Each page's own pulse, by webview label.
///
/// The watchdog above asks the native drawing thread, and that thread can be
/// perfectly healthy while a page is not: a script that spends seconds in one
/// render leaves the window frame answering, moving and repainting, and the
/// page inside it dead to every click. That froze a Workspace window while an
/// agent streamed into it, and the log had nothing to say about it. So every
/// page also says, once a second, that its own event loop is turning, and a
/// visible page that stops saying so is written down by name.
struct Page {
    page: String,
    at: Instant,
    visible: bool,
    stuck_since: Option<Instant>,
    reported: Option<Instant>,
}
static PAGES: Mutex<Option<HashMap<String, Page>>> = Mutex::new(None);
static LAST_PAGE_CHECK: Mutex<Option<Instant>> = Mutex::new(None);
/// A pulse is due every second; three missed is a page that is not answering.
const PAGE_STUCK: Duration = Duration::from_secs(3);
/// One stretch of script this long is worth a line even when the page came
/// back by itself: it is the same fault, caught before it got worse.
const PAGE_SLOW_MS: u64 = 1_000;

/// A pulse from a page. `busiest_ms` and `busy_ms` are the longest single task
/// the page ran since its last pulse and all of its long tasks together.
pub fn page_pulse(label: &str, page: String, visible: bool, busiest_ms: u64, busy_ms: u64) {
    let mut line = None;
    {
        let mut guard = PAGES.lock().unwrap_or_else(|e| e.into_inner());
        let pages = guard.get_or_insert_with(HashMap::new);
        let entry = pages.entry(label.to_string()).or_insert_with(|| Page {
            page: page.clone(),
            at: Instant::now(),
            visible,
            stuck_since: None,
            reported: None,
        });
        if let Some(since) = entry.stuck_since.take() {
            entry.reported = None;
            line = Some((
                "page recovered",
                format!(
                    "{label} ({page}) answers again after {} ms — its longest task was {busiest_ms} ms",
                    since.elapsed().as_millis()
                ),
            ));
        } else if busiest_ms >= PAGE_SLOW_MS {
            line = Some((
                "slow page",
                format!(
                    "{label} ({page}) ran one task for {busiest_ms} ms ({busy_ms} ms of long tasks since its last pulse) — last thing the UI said: {}",
                    last_note()
                ),
            ));
        }
        entry.page = page;
        entry.at = Instant::now();
        entry.visible = visible;
    }
    if let Some((kind, text)) = line {
        record(kind, text);
    }
}

/// Run by the watchdog once a second while the drawing thread is answering.
fn check_pages(app: &tauri::AppHandle) {
    use tauri::Manager;
    // A long gap since the last check means the watchdog itself was not
    // running - the machine slept, or the drawing thread was stuck - and no
    // page could have pulsed in it. Start every page's clock again rather than
    // report them all.
    let gap = {
        let mut last = LAST_PAGE_CHECK.lock().unwrap_or_else(|e| e.into_inner());
        let gap = last.map(|at| at.elapsed());
        *last = Some(Instant::now());
        gap
    };
    // Pages stuck long enough to reload: label, page, seconds.
    let mut reload: Vec<(String, String, u64)> = Vec::new();
    // Newly stuck pages, and every stuck page when a "still" line is due.
    let mut fresh: Vec<String> = Vec::new();
    let mut still: Vec<String> = Vec::new();
    let mut visible = 0usize;
    let mut longest = Duration::ZERO;
    {
        let mut guard = PAGES.lock().unwrap_or_else(|e| e.into_inner());
        let Some(pages) = guard.as_mut() else { return };
        pages.retain(|label, _| app.get_webview(label).is_some());
        if gap.map_or(true, |gap| gap >= PAGE_STUCK) {
            for page in pages.values_mut() {
                page.at = Instant::now();
                page.stuck_since = None;
                page.reported = None;
            }
            return;
        }
        let mut stuck = 0usize;
        let mut due = false;
        for (label, page) in pages.iter_mut() {
            if page.visible
                && page.stuck_since.is_some_and(|since| since.elapsed() >= PAGE_RELOAD_AFTER)
            {
                reload.push((label.clone(), page.page.clone(), page.stuck_since.map_or(0, |at| at.elapsed().as_secs())));
            }
            // A hidden or minimised page has its timers throttled by the
            // engine; silence from it is expected, not a fault.
            if !page.visible {
                continue;
            }
            visible += 1;
            if page.at.elapsed() < PAGE_STUCK {
                continue;
            }
            stuck += 1;
            let since = *page.stuck_since.get_or_insert_with(|| {
                fresh.push(format!("{label} ({})", page.page));
                page.at
            });
            longest = longest.max(since.elapsed());
            if page.reported.map_or(true, |at| at.elapsed() >= STILL_STUCK) {
                due = true;
            }
            still.push(format!("{label} {} s", since.elapsed().as_secs()));
        }
        if due {
            for page in pages.values_mut().filter(|page| page.stuck_since.is_some()) {
                page.reported = Some(Instant::now());
            }
        } else {
            still.clear();
        }
        // Every visible page at once is the episode this was written for: not
        // one page's script, but something all of them go through.
        // At least two: with only one page on screen - the usual case, the
        // main window and nothing else - "all of them" is just that page, and
        // a page's own script is what reloading is for.
        if stuck == 0 || stuck < visible || visible < 2 {
            visible = 0;
        }
        // A page about to be reloaded starts its clock again: it gets a fresh
        // PAGE_RELOAD_AFTER to come back before it is tried again.
        if visible == 0 {
            for (label, _, _) in &reload {
                if let Some(page) = pages.get_mut(label) {
                    page.at = Instant::now();
                    page.stuck_since = None;
                    page.reported = None;
                }
            }
        }
    }
    let all = visible > 0;
    if all {
        // Not one page's script: reloading pages would only lose what is in
        // them. Whatever holds all of them is outside what a page can fix, so
        // the user decides, as for a stuck window.
        if longest >= ASK_AFTER {
            ask_to_restart(
                format!("Every WinT window has stopped responding for {} seconds.", longest.as_secs()),
                Instant::now().checked_sub(longest).unwrap_or_else(Instant::now),
                false,
            );
        }
    } else {
        for (label, page, secs) in reload {
            if !crate::recovery::reload_stuck_page(app, &label, &page, secs) {
                ask_to_restart(
                    format!("A WinT window ({page}) stopped responding, and reloading it did not help."),
                    Instant::now().checked_sub(Duration::from_secs(secs)).unwrap_or_else(Instant::now),
                    false,
                );
            }
        }
    }
    if !fresh.is_empty() {
        // One line per episode, not one per page per tick: the list of who is
        // stuck is the fact, and what was stuck around them is the cause.
        record(
            "PAGE STUCK",
            format!(
                "{} — {} — the native window answers — last thing the UI said: {} — blocking calls: {} — in flight: {}",
                fresh.join(", "),
                if all { "EVERY visible page at once" } else { "not every page" },
                last_note(),
                native_summary(),
                in_flight_summary()
            ),
        );
        record("page context", crate::freeze_probe::surroundings(app));
    } else if !still.is_empty() {
        record("pages still stuck", still.join(", "));
    }
    // Long enough to be the freeze that ends with the user killing WinT, and
    // not more often than a set of dumps is worth.
    static LAST_DUMP: Mutex<Option<Instant>> = Mutex::new(None);
    if all && longest >= PAGE_DUMP_AFTER {
        let mut last = LAST_DUMP.lock().unwrap_or_else(|e| e.into_inner());
        if last.map_or(true, |at| at.elapsed() >= DUMP_EVERY) {
            *last = Some(Instant::now());
            drop(last);
            record("page context", crate::freeze_probe::surroundings(app));
            match crate::freeze_probe::capture() {
                Ok(dir) => record(
                    "dump",
                    format!("pages stuck {} s — dumping WinT, its WebView2 engine and Explorer to {}", longest.as_secs(), dir.display()),
                ),
                Err(e) => record("dump", format!("could not start the dump helper: {e}")),
            }
        }
    }
}
/// How long every page has to be stuck before dumps are taken.
const PAGE_DUMP_AFTER: Duration = Duration::from_secs(10);
/// At most one set of dumps this often.
const DUMP_EVERY: Duration = Duration::from_secs(15 * 60);

/// What the App health page shows.
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Report {
    pub path: String,
    /// Newest last, as the file holds them.
    pub lines: Vec<String>,
    pub in_flight: String,
    /// Seconds this session has been running.
    pub uptime: u64,
}

/// The log's tail and what is happening right now.
pub fn report(limit: usize) -> Report {
    let path = log_path();
    let text = path
        .as_ref()
        .and_then(|path| std::fs::read_to_string(path).ok())
        .unwrap_or_default();
    let mut lines: Vec<String> = text.lines().map(str::to_string).collect();
    if lines.len() > limit {
        lines.drain(..lines.len() - limit);
    }
    Report {
        path: path
            .map(|path| path.display().to_string())
            .unwrap_or_default(),
        lines,
        in_flight: in_flight_summary(),
        uptime: STARTED
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .map(|at| at.elapsed().as_secs())
            .unwrap_or(0),
    }
}
