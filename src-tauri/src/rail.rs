//! The docked rail, in a WinT process of its own.
//!
//! Every window of a Tauri app is drawn by one thread. While the rail shared
//! that thread with the rest of WinT, anything that held it - a window menu, a
//! slow command, a pop-out waiting on the monitor list - froze the rail along
//! with everything else, and the rail is the one window that stands in for the
//! taskbar: a click on it has to answer whatever the rest of WinT is doing.
//! So WinT starts a second copy of itself with `--rail`. That copy draws the
//! rail and nothing else, on a thread nothing else uses, with a WebView2
//! browser of its own.
//!
//! The two talk over the rail's standard input and output, one JSON object a
//! line:
//!
//! - `{"hello": {"window": hwnd}}` from each side: WinT's main window (the rail
//!   draws it when WinT has gone to the tray), and the rail's own window once it
//!   exists (Focus mode and the watchdog leave it out of what they touch).
//! - `{"call": id, "cmd": name, "args": {...}}`, answered by
//!   `{"reply": id, "ok": value}` or `{"reply": id, "err": text}`.
//! - `{"event": name, "payload": value}`: an event raised on one side and
//!   raised again on the other, so pages on both sides hear it.
//!
//! Everything is written by a thread of its own, so neither side's window
//! thread ever waits for the other to read.
//!
//! The rail lives exactly as long as WinT. When the pipe closes - WinT quit,
//! crashed or was killed - the rail undocks, puts the taskbar back and exits.
//! A rail that ends while still docked is put right by WinT the way a crashed
//! run is put right at start, and started again.

use std::cell::Cell;
use std::collections::HashMap;
use std::io::{BufRead, BufReader, Read, Write};
use std::sync::atomic::{AtomicBool, AtomicIsize, AtomicU64, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::time::{Duration, Instant};

use serde::de::DeserializeOwned;
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Listener, Manager};

/// The argument that makes a WinT the rail.
pub const FLAG: &str = "--rail";

/// What the rail may ask WinT to do: the windows that belong to WinT itself.
/// Everything else the rail does, it does in its own process.
const WINT_COMMANDS: &[&str] = &[
    "search_show",
    "clipboard_picker_show",
    "calendar_show",
    "calendar_hide",
    "calendar_visible",
    "focus_mode_state",
    "focus_mode_toggle",
    "sidebar_open_terminal",
];

/// Events each side passes on to the other.
const FROM_WINT: &[&str] = &["sidebar:settings", "focus-mode:state", "sidebar:tray"];
const FROM_RAIL: &[&str] = &[
    "sidebar:settings",
    "sidebar:state",
    "sidebar:open-tool",
    "sidebar:open-settings",
];

/// How long a call may take before the caller stops waiting. Docking asks
/// Explorer, which can be slow; nothing here should take longer.
const CALL_WAIT: Duration = Duration::from_secs(30);
/// How long a new rail has to say hello before it is given up on.
const START_WAIT: Duration = Duration::from_secs(20);

static RAIL: AtomicBool = AtomicBool::new(false);

/// Whether this command line asks for the rail.
pub fn requested(argv: &[String]) -> bool {
    argv.iter().skip(1).any(|arg| arg == FLAG)
}

/// Mark this process as the rail. Called once, before anything is built.
pub fn enter() {
    RAIL.store(true, Ordering::SeqCst);
}

/// True in the rail's own process.
pub fn is_rail() -> bool {
    RAIL.load(Ordering::Relaxed)
}

/// The other side's window: in the rail, WinT's main window; in WinT, the
/// rail. 0 while not known.
static PEER_WINDOW: AtomicIsize = AtomicIsize::new(0);
/// Whether the other side has said hello on the current link.
static GREETED: AtomicBool = AtomicBool::new(false);

pub fn peer_window() -> isize {
    PEER_WINDOW.load(Ordering::SeqCst)
}

// ---- the link -------------------------------------------------------------------

struct Link {
    out: Mutex<mpsc::Sender<String>>,
    pending: Mutex<HashMap<u64, mpsc::Sender<Result<Value, String>>>>,
    next: AtomicU64,
}

impl Link {
    /// Start the writer thread for `output` and hand back the link that feeds it.
    fn new(mut output: impl Write + Send + 'static) -> Arc<Link> {
        let (sender, lines) = mpsc::channel::<String>();
        std::thread::Builder::new()
            .name("wint-rail-out".into())
            .spawn(move || {
                for line in lines {
                    if output
                        .write_all(line.as_bytes())
                        .and_then(|_| output.flush())
                        .is_err()
                    {
                        break;
                    }
                }
            })
            .ok();
        Arc::new(Link {
            out: Mutex::new(sender),
            pending: Mutex::new(HashMap::new()),
            next: AtomicU64::new(1),
        })
    }

    /// Queue one message. Never waits on the other side.
    fn send(&self, message: &Value) {
        let mut line = message.to_string();
        line.push('\n');
        let _ = self.out.lock().unwrap_or_else(|e| e.into_inner()).send(line);
    }
}

static LINK: Mutex<Option<Arc<Link>>> = Mutex::new(None);

fn link() -> Option<Arc<Link>> {
    LINK.lock().unwrap_or_else(|e| e.into_inner()).clone()
}

/// True while WinT has a rail process to talk to.
pub fn running() -> bool {
    link().is_some()
}

fn other_side() -> &'static str {
    if is_rail() {
        "WinT"
    } else {
        "The sidebar"
    }
}

/// Ask the other side to run `cmd` and wait for the answer. Blocking: call it
/// off the window thread.
fn call(cmd: &str, args: Value, wait: Duration) -> Result<Value, String> {
    let link = link().ok_or_else(|| format!("{} is not running.", other_side()))?;
    let id = link.next.fetch_add(1, Ordering::Relaxed);
    let (answer, answered) = mpsc::channel();
    link.pending
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .insert(id, answer);
    link.send(&json!({ "call": id, "cmd": cmd, "args": args }));
    match answered.recv_timeout(wait) {
        Ok(result) => result,
        Err(mpsc::RecvTimeoutError::Timeout) => {
            link.pending
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .remove(&id);
            Err(format!(
                "{} did not answer within {} seconds.",
                other_side(),
                wait.as_secs()
            ))
        }
        Err(mpsc::RecvTimeoutError::Disconnected) => {
            Err(format!("{} closed before it answered.", other_side()))
        }
    }
}

async fn call_async(cmd: String, args: Value) -> Result<Value, String> {
    if is_rail() {
        let_wint_take_foreground();
    }
    crate::off_thread(move || call(&cmd, args, CALL_WAIT))
        .await
        .unwrap_or_else(|| Err(format!("{} could not be reached.", other_side())))
}

thread_local! {
    /// Set while an event from the other side is raised here, so it is not
    /// sent straight back.
    static RELAYING: Cell<bool> = const { Cell::new(false) };
}

/// Pass the events this side raises on to the other. Rust listeners run on
/// the thread that raised the event, which is what lets `RELAYING` tell a
/// relayed event from one raised here.
fn pass_on(app: &AppHandle) {
    let names = if is_rail() { FROM_RAIL } else { FROM_WINT };
    for &name in names {
        app.listen_any(name, move |event| {
            if RELAYING.with(Cell::get) {
                return;
            }
            let Some(link) = link() else { return };
            // A tool opened from the rail is shown by WinT.
            if is_rail() && name.starts_with("sidebar:open-") {
                let_wint_take_foreground();
            }
            let payload = serde_json::from_str::<Value>(event.payload()).unwrap_or(Value::Null);
            link.send(&json!({ "event": name, "payload": payload }));
        });
    }
}

/// Raise an event the other side passed on.
fn relay(app: &AppHandle, name: &str, payload: Value) {
    if name == "sidebar:settings" {
        crate::appbar::adopt_settings(payload.clone());
    }
    if !is_rail() && name == "sidebar:state" {
        DOCKED.store(
            payload["docked"].as_bool().unwrap_or(false),
            Ordering::SeqCst,
        );
    }
    RELAYING.with(|relaying| relaying.set(true));
    let _ = app.emit(name, payload);
    RELAYING.with(|relaying| relaying.set(false));
}

/// Read the other side's messages until the pipe closes, then `ended`.
fn read(app: AppHandle, input: impl Read + Send + 'static, link: Arc<Link>, ended: fn(&AppHandle)) {
    std::thread::Builder::new()
        .name("wint-rail-in".into())
        .spawn(move || {
            for line in BufReader::new(input).lines() {
                let Ok(line) = line else { break };
                let Ok(message) = serde_json::from_str::<Value>(&line) else {
                    continue;
                };
                take(&app, &link, message);
            }
            // Only this link's own state: a new rail may already be running.
            {
                let mut current = LINK.lock().unwrap_or_else(|e| e.into_inner());
                if current.as_ref().is_some_and(|now| Arc::ptr_eq(now, &link)) {
                    *current = None;
                    PEER_WINDOW.store(0, Ordering::SeqCst);
                    GREETED.store(false, Ordering::SeqCst);
                }
            }
            for (_, waiting) in link
                .pending
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .drain()
            {
                let _ = waiting.send(Err(format!("{} has closed.", other_side())));
            }
            ended(&app);
        })
        .ok();
}

fn take(app: &AppHandle, link: &Arc<Link>, message: Value) {
    if let Some(hello) = message.get("hello") {
        PEER_WINDOW.store(
            hello["window"].as_i64().unwrap_or(0) as isize,
            Ordering::SeqCst,
        );
        GREETED.store(true, Ordering::SeqCst);
        return;
    }
    if let Some(id) = message.get("reply").and_then(Value::as_u64) {
        let result = match message.get("err") {
            Some(error) => Err(error.as_str().unwrap_or("Something went wrong.").to_string()),
            None => Ok(message.get("ok").cloned().unwrap_or(Value::Null)),
        };
        if let Some(waiting) = link
            .pending
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .remove(&id)
        {
            let _ = waiting.send(result);
        }
        return;
    }
    if let Some(name) = message.get("event").and_then(Value::as_str) {
        relay(app, name, message.get("payload").cloned().unwrap_or(Value::Null));
        return;
    }
    if let Some(id) = message.get("call").and_then(Value::as_u64) {
        let cmd = message["cmd"].as_str().unwrap_or_default().to_string();
        let args = message.get("args").cloned().unwrap_or(Value::Null);
        let app = app.clone();
        let link = link.clone();
        tauri::async_runtime::spawn(async move {
            let result = if is_rail() {
                for_rail(&app, &cmd, args).await
            } else {
                for_wint(&app, &cmd, args).await
            };
            link.send(&match result {
                Ok(value) => json!({ "reply": id, "ok": value }),
                Err(error) => json!({ "reply": id, "err": error }),
            });
        });
    }
}

/// Let WinT bring a window to the front. Windows gives the foreground only to
/// the process that received the last input, and a click on the rail is input
/// to the rail's process, not WinT's: without this the search box, the
/// clipboard picker or a tool opened from the rail could come up behind the
/// window it was opened over. The rail, holding that right, passes it on.
fn let_wint_take_foreground() {
    #[cfg(windows)]
    unsafe {
        use windows::Win32::Foundation::HWND;
        use windows::Win32::UI::WindowsAndMessaging::{
            AllowSetForegroundWindow, GetWindowThreadProcessId,
        };
        let raw = peer_window();
        if raw == 0 {
            return;
        }
        let mut pid = 0u32;
        GetWindowThreadProcessId(HWND(raw as *mut std::ffi::c_void), Some(&mut pid));
        if pid != 0 {
            let _ = AllowSetForegroundWindow(pid);
        }
    }
}

fn text(args: &Value, key: &str) -> Option<String> {
    args.get(key).and_then(Value::as_str).map(str::to_string)
}

fn number(args: &Value, key: &str) -> Option<f64> {
    args.get(key).and_then(Value::as_f64)
}

fn flag(args: &Value, key: &str) -> Option<bool> {
    args.get(key).and_then(Value::as_bool)
}

fn to_value(value: impl serde::Serialize) -> Result<Value, String> {
    serde_json::to_value(value).map_err(|e| e.to_string())
}

// ---- WinT's side ----------------------------------------------------------------

/// The rail's dock state as it last reported it, so a rail that goes away
/// while docked is told from one that was closed.
static DOCKED: AtomicBool = AtomicBool::new(false);
static CHILD: Mutex<Option<std::process::Child>> = Mutex::new(None);
static STARTING: Mutex<()> = Mutex::new(());
/// When the rail was last started again after ending on its own.
static RESTARTS: Mutex<Vec<Instant>> = Mutex::new(Vec::new());

/// Called once by WinT at start.
pub fn start_listening(app: &AppHandle) {
    pass_on(app);
}

/// Start the rail process if it is not running, and wait until it answers.
/// Blocking: call it off the window thread.
fn ensure_started(app: &AppHandle) -> Result<(), String> {
    let _one_at_a_time = STARTING.lock().unwrap_or_else(|e| e.into_inner());
    if running() {
        return Ok(());
    }
    let exe = std::env::current_exe().map_err(|e| format!("Could not find WinT itself: {e}"))?;
    let mut command = std::process::Command::new(exe);
    command
        .arg(FLAG)
        .stdin(std::process::Stdio::piped())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // A debug build is a console program; the rail has no use for one.
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    let mut child = command
        .spawn()
        .map_err(|e| format!("Could not start the sidebar: {e}"))?;
    let (Some(output), Some(input)) = (child.stdin.take(), child.stdout.take()) else {
        let _ = child.kill();
        return Err("Could not connect to the sidebar.".into());
    };
    let link = Link::new(output);
    PEER_WINDOW.store(0, Ordering::SeqCst);
    GREETED.store(false, Ordering::SeqCst);
    DOCKED.store(false, Ordering::SeqCst);
    *LINK.lock().unwrap_or_else(|e| e.into_inner()) = Some(link.clone());
    *CHILD.lock().unwrap_or_else(|e| e.into_inner()) = Some(child);
    let main = app
        .get_window("main")
        .and_then(|window| window.hwnd().ok())
        .map_or(0, |hwnd| hwnd.0 as isize);
    link.send(&json!({ "hello": { "window": main } }));
    read(app.clone(), input, link, wint_lost_rail);

    let deadline = Instant::now() + START_WAIT;
    while !GREETED.load(Ordering::SeqCst) {
        if !running() {
            return Err("The sidebar closed as it started.".into());
        }
        if Instant::now() >= deadline {
            if let Some(mut child) = CHILD.lock().unwrap_or_else(|e| e.into_inner()).take() {
                let _ = child.kill();
            }
            return Err("The sidebar did not start within 20 seconds.".into());
        }
        std::thread::sleep(Duration::from_millis(20));
    }
    crate::health::record("rail", "the sidebar is running in its own process");
    Ok(())
}

/// Ask the rail to do something with its dock, starting it first when `start`
/// says so. `Ok(None)` when it is not running and was not to be started.
pub async fn ask<T: DeserializeOwned + Send + 'static>(
    app: &AppHandle,
    cmd: &'static str,
    args: Value,
    start: bool,
) -> Result<Option<T>, String> {
    if !start && !running() {
        return Ok(None);
    }
    let app = app.clone();
    crate::off_thread(move || {
        if start {
            ensure_started(&app)?;
        }
        let value = call(cmd, args, CALL_WAIT)?;
        serde_json::from_value(value)
            .map(Some)
            .map_err(|e| format!("The sidebar answered in a way WinT did not understand: {e}"))
    })
    .await
    .unwrap_or_else(|| Err("Could not reach the sidebar.".into()))
}

/// The pipe to the rail has closed.
fn wint_lost_rail(app: &AppHandle) {
    if let Some(mut child) = CHILD.lock().unwrap_or_else(|e| e.into_inner()).take() {
        // Reaped on a thread of its own: it has closed its end, so it is on its
        // way out, but nothing here should wait for that.
        std::thread::spawn(move || {
            let _ = child.wait();
        });
    }
    let was_docked = DOCKED.swap(false, Ordering::SeqCst);
    // Pages on this side still think it is there.
    let _ = app.emit("sidebar:state", crate::appbar::state_here_now());
    if !was_docked {
        return;
    }
    // It ended without undocking: crashed or was killed. Its work area and the
    // taskbar it hid are put back the way a crashed run's are at start, and it
    // is started again - but not in a loop.
    let again = {
        let mut restarts = RESTARTS.lock().unwrap_or_else(|e| e.into_inner());
        restarts.retain(|at| at.elapsed() < Duration::from_secs(120));
        restarts.push(Instant::now());
        restarts.len() <= 3
    };
    crate::health::record(
        "rail",
        if again {
            "the sidebar's process ended while docked - put the taskbar back and started it again"
        } else {
            "the sidebar's process ended while docked for the fourth time in two minutes - put the taskbar back and left it closed"
        },
    );
    crate::appbar::recover_taskbar();
    if again {
        crate::appbar::dock_again(app.clone());
    }
}

/// What WinT does for the rail.
async fn for_wint(app: &AppHandle, cmd: &str, args: Value) -> Result<Value, String> {
    let app = app.clone();
    match cmd {
        "search_show" => to_value(
            crate::tool_window::search_show(app, text(&args, "theme"), number(&args, "x"), number(&args, "y"))
                .await?,
        ),
        "clipboard_picker_show" => to_value(
            crate::tool_window::clipboard_picker_show(
                app,
                text(&args, "theme"),
                text(&args, "binding"),
                flag(&args, "activate"),
            )
            .await?,
        ),
        "calendar_show" => to_value(
            crate::tool_window::calendar_show(
                app,
                text(&args, "theme"),
                number(&args, "x").unwrap_or(0.0),
                number(&args, "y").unwrap_or(0.0),
            )
            .await?,
        ),
        "calendar_hide" => {
            crate::off_thread(move || crate::tool_window::calendar_hide(app))
                .await
                .unwrap_or_else(|| Err("Could not close the calendar.".into()))?;
            Ok(Value::Null)
        }
        "calendar_visible" => to_value(
            crate::off_thread(move || crate::tool_window::calendar_visible(app))
                .await
                .unwrap_or(false),
        ),
        "focus_mode_state" => to_value(crate::focus_mode::focus_mode_state().await),
        "focus_mode_toggle" => to_value(crate::focus_mode::focus_mode_toggle(app).await?),
        "sidebar_open_terminal" => to_value(crate::term::sidebar_open_terminal(app).await?),
        "show_main" => {
            crate::show_main_window(&app);
            Ok(Value::Null)
        }
        "startup_close" => to_value(crate::startup_close(text(&args, "exe").unwrap_or_default()).await?),
        "startup_force_close" => to_value(
            crate::startup_force_close(app, text(&args, "exe").unwrap_or_default()).await?,
        ),
        other => Err(format!("WinT does not know \"{other}\".")),
    }
}

// ---- the rail's side ------------------------------------------------------------

/// Pass a command from the rail page to WinT. Only the commands that open
/// WinT's own windows go this way; see `WINT_COMMANDS`.
#[tauri::command]
pub async fn rail_forward(cmd: String, args: Option<Value>) -> Result<Value, String> {
    if !is_rail() {
        return Err("Only the sidebar passes commands on.".into());
    }
    if !WINT_COMMANDS.contains(&cmd.as_str()) {
        return Err(format!("The sidebar does not pass \"{cmd}\" on."));
    }
    call_async(cmd, args.unwrap_or(Value::Null)).await
}

/// Ask WinT for something from the rail's own Rust code.
pub async fn ask_wint(cmd: &'static str, args: Value) -> Result<Value, String> {
    call_async(cmd.to_string(), args).await
}

/// Tell WinT the rail's window, once it exists.
pub fn announce_window(hwnd: isize) {
    if let Some(link) = link() {
        link.send(&json!({ "hello": { "window": hwnd } }));
    }
}

/// Start talking to WinT over this process's standard input and output.
/// Called once, from the rail's setup.
pub fn serve(app: AppHandle) -> Result<(), String> {
    let (input, output) = take_stdio()?;
    let link = Link::new(output);
    *LINK.lock().unwrap_or_else(|e| e.into_inner()) = Some(link.clone());
    pass_on(&app);
    link.send(&json!({ "hello": { "window": 0 } }));
    read(app, input, link, rail_lost_wint);
    Ok(())
}

/// The pipe to WinT has closed: WinT is gone, and the rail goes with it.
fn rail_lost_wint(app: &AppHandle) {
    crate::health::record("rail", "WinT has gone - undocking and closing the sidebar");
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        // Undocked while the window is still whole, then closed; closing it
        // ends the process (see `closed`).
        crate::appbar::teardown();
        match handle.get_webview_window(crate::appbar::SIDEBAR_LABEL) {
            Some(window) => {
                let _ = window.destroy();
            }
            None => handle.exit(0),
        }
    });
    // A window thread that never gets to that must not keep a rail with no
    // WinT behind it on screen.
    std::thread::spawn(|| {
        std::thread::sleep(Duration::from_secs(10));
        std::process::exit(0);
    });
}

/// The rail's window is gone: give the edge and the taskbar back, and end the
/// process a moment later, once the last reply has gone out. Called on the
/// window thread.
pub fn closed(app: &AppHandle) {
    CLOSING.store(true, Ordering::SeqCst);
    crate::appbar::teardown();
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(500));
        app.exit(0);
    });
}

/// Set once the rail's window is gone and the process is about to end.
static CLOSING: AtomicBool = AtomicBool::new(false);

/// What the rail does for WinT.
async fn for_rail(app: &AppHandle, cmd: &str, args: Value) -> Result<Value, String> {
    // A dock asked for in the half second a closing rail has left would be
    // built and then ended with the process.
    if CLOSING.load(Ordering::SeqCst) && cmd != "state" {
        return Err("The sidebar is still closing. Try again in a moment.".into());
    }
    let width = args
        .get("width")
        .and_then(Value::as_u64)
        .map(|width| width as u32);
    let state = match cmd {
        "open" => {
            crate::appbar::open_here(
                app.clone(),
                text(&args, "edge"),
                width,
                flag(&args, "hideTaskbar"),
                flag(&args, "hideCompletely"),
            )
            .await?
        }
        "configure" => {
            crate::appbar::configure_here(
                app.clone(),
                text(&args, "edge"),
                width,
                flag(&args, "hideTaskbar"),
                flag(&args, "hideCompletely"),
            )
            .await?
        }
        "close" => crate::appbar::close_here(app.clone()).await?,
        "state" => crate::appbar::state_here().await,
        other => return Err(format!("The sidebar does not know \"{other}\".")),
    };
    to_value(state)
}

/// Take the pipes WinT handed this process as its standard input and output,
/// and leave nothing behind for anything else to write into them: a stray
/// `println!` would otherwise land in the middle of a message. Neither is
/// inherited by the programs the rail starts, or a program launched from the
/// rail would hold WinT's end open after the rail itself had gone.
#[cfg(windows)]
fn take_stdio() -> Result<(std::fs::File, std::fs::File), String> {
    use std::os::windows::io::FromRawHandle;
    use windows::Win32::Foundation::{SetHandleInformation, HANDLE, HANDLE_FLAGS, HANDLE_FLAG_INHERIT};
    use windows::Win32::System::Console::{
        GetStdHandle, SetStdHandle, STD_INPUT_HANDLE, STD_OUTPUT_HANDLE,
    };
    unsafe {
        let input = GetStdHandle(STD_INPUT_HANDLE).map_err(|e| e.to_string())?;
        let output = GetStdHandle(STD_OUTPUT_HANDLE).map_err(|e| e.to_string())?;
        if input.is_invalid() || output.is_invalid() || input.0.is_null() || output.0.is_null() {
            return Err("The sidebar was started without a line to WinT.".into());
        }
        let _ = SetHandleInformation(input, HANDLE_FLAG_INHERIT.0, HANDLE_FLAGS(0));
        let _ = SetHandleInformation(output, HANDLE_FLAG_INHERIT.0, HANDLE_FLAGS(0));
        let _ = SetStdHandle(STD_INPUT_HANDLE, HANDLE::default());
        let _ = SetStdHandle(STD_OUTPUT_HANDLE, HANDLE::default());
        Ok((
            std::fs::File::from_raw_handle(input.0),
            std::fs::File::from_raw_handle(output.0),
        ))
    }
}

#[cfg(not(windows))]
fn take_stdio() -> Result<(std::fs::File, std::fs::File), String> {
    Err("The sidebar runs on Windows only.".into())
}
