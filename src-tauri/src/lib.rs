mod ai;
pub mod analytics;
#[cfg(windows)]
mod appbar;
mod apps;
mod assistant;
mod autostart;
mod browser_assoc;
mod browser_rules;
mod browser_tabs;
#[cfg(windows)]
mod claude;
mod chkdsk;
mod cli_registration;
pub mod cockpit;
pub mod cockpit_mcp;
pub mod clipboard;
#[cfg(windows)]
mod codex;
pub mod com;
// The terminal engine lives in `term-core/`, shared with `wint-term-host.exe`;
// these keep the paths the rest of the app and the examples already use.
#[cfg(windows)]
pub use wint_term::conpty;
#[cfg(windows)]
mod copilot;
#[cfg(windows)]
mod cursor;
mod cwd;
pub mod disk_space;
pub mod dns;
mod download;
pub mod explorer;
#[cfg(windows)]
pub mod feedback;
mod focus_mode;
#[cfg(windows)]
mod gemini;
pub mod git;
pub mod github;
pub mod faults;
pub mod health;
#[cfg(windows)]
pub mod indicators;
#[cfg(windows)]
mod jump_list;
#[cfg(windows)]
mod media_control;
pub mod net_usage;
mod netmeter;
mod notepad;
pub mod network;
mod path_ping;
#[cfg(windows)]
mod picker;
pub mod procs;
mod recent;
mod freeze_probe;
mod rail;
mod recovery;
#[cfg(windows)]
mod reg;
#[cfg(windows)]
mod screenshot;
#[cfg(windows)]
mod security_audit;
#[cfg(windows)]
mod shells;
#[cfg(windows)]
mod single_instance;
mod stall_watch;
pub mod startup;
mod suggest;
mod tech;
mod term;
mod time_tracker;
pub mod todo;
mod tool_window;
#[cfg(windows)]
mod troubleshoot;
mod torrent;
mod torrent_assoc;
mod torrent_pace;
pub mod tray;
mod ui_state;
mod util;
#[cfg(windows)]
pub mod volume;
#[cfg(windows)]
pub use wint_term::vt;
pub mod wifi;
pub mod window_geometry;
pub mod windows_tools;
mod workspace;

use procs::{ProcessSnapshot, RunningProc};
use serde::Serialize;
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::mpsc::{channel, RecvTimeoutError};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};

/// Bring the shell forward on one tool.
///
/// For a sibling window that has somewhere to send the user but no shell of
/// its own — the browser chooser's "Rules…", which has to reach the Browser
/// tool in the main window from a webview that is not part of it.
#[tauri::command]
fn open_tool_window(app: AppHandle, id: String) {
    show_main_window(&app);
    let _ = app.emit("tray:open-tool", id);
}

pub(crate) fn show_main_window(app: &AppHandle) {
    if let Some(tray) = app.tray_by_id("wint-tray") {
        let _ = tray.set_visible(false);
    }
    // On the thread that owns the window, where `unminimize` and `show` happen
    // in place. From any other thread - the sidebar, a second start, a command
    // - they are only queued, and the on-screen check below would measure the
    // window while it is still minimized: a 160 x 28 stub parked at -32000,
    // which reads as lost and was "rescued" into a tiny box.
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        if let Some(window) = handle.get_window("main") {
            let _ = window.unminimize();
            let _ = window.show();
            // Showing is not the same as being seen: a window left where a
            // monitor used to be is shown perfectly well onto no screen at
            // all. Every path that brings WinT back - the tray icon, the
            // sidebar, a second start, the global shortcut - goes through
            // here, so this is the one place that can guarantee the window the
            // user just asked for is somewhere they can look at it.
            #[cfg(windows)]
            if let Ok(hwnd) = window.hwnd() {
                unsafe { appbar::ensure_on_screen(hwnd, 1400, 900, 900, 600) };
            }
            let _ = window.set_focus();
        }
    });
    // The sidebar draws WinT among the tray's apps while it is away, so it is
    // told the moment that changes rather than waiting for its next sweep.
    let _ = app.emit("sidebar:tray", ());
}

#[tauri::command]
fn minimize_to_tray(app: AppHandle) {
    if let Some(tray) = app.tray_by_id("wint-tray") {
        let _ = tray.set_visible(true);
    }
    if let Some(window) = app.get_window("main") {
        let _ = window.hide();
    }
    let _ = app.emit("sidebar:tray", ());
}

/// Set once the main window is where it belongs. Before that, every move and
/// resize it reports is WinT putting it there, and writing those down would
/// save the defaults over what the last run left.
static MAIN_GEOMETRY_READY: AtomicBool = AtomicBool::new(false);

#[derive(Default)]
struct PendingTool(Mutex<Option<String>>);

/// Torrents handed to WinT by the shell - a `.torrent` double-clicked in
/// Explorer, a `magnet:` link followed in a browser - waiting for the
/// Torrents tool to come and take them.
///
/// They are queued rather than added straight away because the window may not
/// exist yet: an association click on a WinT that is not running arrives
/// before the webview does. The tool drains this on mount and on every
/// `torrent:open`, so a cold start and a running instance take the same path.
#[derive(Default)]
struct PendingTorrents(Mutex<Vec<String>>);

#[derive(Default)]
struct SearchGlobalShortcut(Mutex<Option<u32>>);
#[derive(Default)]
struct ClipboardGlobalShortcut(Mutex<Option<u32>>);

#[tauri::command]
fn search_global_binding_set(
    state: tauri::State<'_, SearchGlobalShortcut>,
    binding: String,
) -> Result<(), String> {
    let id = if binding.trim().is_empty() {
        None
    } else {
        Some(
            binding
                .parse::<tauri_plugin_global_shortcut::Shortcut>()
                .map_err(|e| format!("That Search shortcut is invalid: {e}"))?
                .id,
        )
    };
    *state
        .0
        .lock()
        .map_err(|_| "Search shortcut state is unavailable.".to_string())? = id;
    Ok(())
}

#[tauri::command]
fn clipboard_global_binding_set(
    state: tauri::State<'_, ClipboardGlobalShortcut>,
    binding: String,
) -> Result<(), String> {
    let id = if binding.trim().is_empty() {
        None
    } else {
        Some(
            binding
                .parse::<tauri_plugin_global_shortcut::Shortcut>()
                .map_err(|e| format!("That Clipboard shortcut is invalid: {e}"))?
                .id,
        )
    };
    *state
        .0
        .lock()
        .map_err(|_| "Clipboard shortcut state is unavailable.".to_string())? = id;
    Ok(())
}

fn tool_arg(args: &[String]) -> Option<String> {
    args.iter()
        .find_map(|arg| arg.strip_prefix("--open-tool=").map(str::to_owned))
}

/// The arguments Windows passes when a registered handler is invoked: a
/// `magnet:` link, or the path of a `.torrent` file. Flags are skipped, and so
/// is argv[0] - WinT's own path ends in `.exe`, but skipping it costs nothing.
fn torrent_args(args: &[String]) -> Vec<String> {
    args.iter()
        .skip(1)
        .filter(|arg| !arg.starts_with('-') && !arg.starts_with('/'))
        .filter(|arg| {
            let lower = arg.to_ascii_lowercase();
            lower.starts_with("magnet:") || lower.ends_with(".torrent")
        })
        .cloned()
        .collect()
}

/// The web links Windows passes when WinT is the browser. Same shape as
/// `torrent_args`: flags are skipped, and so is argv[0].
///
/// Only `http:` and `https:` — every other scheme WinT claims has a tool of
/// its own to go to, and anything else on a command line is not a link at all.
fn url_args(args: &[String]) -> Vec<String> {
    args.iter()
        .skip(1)
        .filter(|arg| !arg.starts_with('-') && !arg.starts_with('/'))
        .filter(|arg| {
            let lower = arg.to_ascii_lowercase();
            lower.starts_with("http://") || lower.starts_with("https://")
        })
        .cloned()
        .collect()
}

/// Send every link the shell handed over to the browser it belongs in.
/// Returns whether there was anything, so the caller knows not to go looking
/// for a tool to open as well.
fn route_urls(app: &AppHandle, urls: Vec<String>) -> bool {
    if urls.is_empty() {
        return false;
    }
    for url in urls {
        browser_rules::dispatch(app, url);
    }
    true
}

/// Queue what the shell handed over, for the Torrents tool to collect.
/// Returns whether there was anything, so the caller knows to open the tool.
fn queue_torrents(app: &AppHandle, items: Vec<String>) -> bool {
    if items.is_empty() {
        return false;
    }
    if let Ok(mut pending) = app.state::<PendingTorrents>().0.lock() {
        pending.extend(items);
    }
    true
}

/// Whatever the shell left behind, taken once. Draining rather than reading
/// is deliberate: a torrent must never be added twice because the tool was
/// closed and opened again.
#[tauri::command]
fn take_pending_torrents(state: tauri::State<'_, PendingTorrents>) -> Vec<String> {
    state
        .0
        .lock()
        .map(|mut queue| std::mem::take(&mut *queue))
        .unwrap_or_default()
}

fn deliver_tool_arg(app: &AppHandle, args: &[String]) {
    deliver_tool_arg_for(app, args, "")
}

/// `token` names the queued request, and is what the window answers on so the
/// `wt` still waiting in the shell learns what happened. Empty for arguments
/// that arrived on a command line, where there is nobody left to tell.
fn deliver_tool_arg_for(app: &AppHandle, args: &[String], token: &str) {
    if let Some(mut request) = wt_request_arg(args) {
        request.token = token.to_string();
        let _ = app.emit("term:wt-request", request);
        return;
    }
    // A link, because WinT is the browser Windows hands links to. Nothing is
    // shown and no window is brought forward: a link that a rule already
    // covers must feel exactly like clicking a link always did, and one that
    // no rule covers puts up the chooser from inside `dispatch`.
    if route_urls(app, url_args(args)) {
        return;
    }
    // A second WinT started by double-clicking a .torrent, or by a browser
    // following a magnet link. Its arguments are handed to the copy already
    // running, which is the whole point of the single instance.
    if queue_torrents(app, torrent_args(args)) {
        // The tool the torrent belongs to may already be a window of its own.
        // Bringing that one forward is what the user means by "open it": while
        // Torrents is popped out the main window has no Torrents tool to
        // navigate to, and opening a second copy would run two of them.
        if let Some(window) = tool_window::popped_out_window(app, "torrents") {
            let _ = window.unminimize();
            let _ = window.show();
            let _ = window.set_focus();
            let _ = app.emit("torrent:open", ());
            return;
        }
        if let Ok(mut pending) = app.state::<PendingTool>().0.lock() {
            *pending = Some("torrents".into());
        }
        show_main_window(app);
        let _ = app.emit("tray:open-tool", "torrents".to_string());
        let _ = app.emit("torrent:open", ());
        return;
    }
    let Some(id) = tool_arg(args) else { return };
    if let Ok(mut pending) = app.state::<PendingTool>().0.lock() {
        *pending = Some(id.clone());
    }
    show_main_window(app);
    let _ = app.emit("tray:open-tool", id);
}

/// A request the `wt` proxy left behind is only worth acting on while the
/// terminal that sent it can still be looked at. One that nothing picked up in
/// half a minute is from a window that has gone, and is dropped rather than
/// replayed into whatever is open now.
fn wt_request_is_stale(path: &Path) -> bool {
    std::fs::metadata(path)
        .and_then(|data| data.modified())
        .map(|written| written.elapsed().unwrap_or_default() > Duration::from_secs(30))
        .unwrap_or(true)
}

/// The compatibility queue belongs to this exact app process. Installed WinT
/// and WinT Dev may run together, and both number terminals from the same
/// starting point; a shared queue therefore cannot identify the owner safely.
///
/// This is the one definition: `term.rs` hands the same path to every shell as
/// `WINT_WT_QUEUE`. It sits in the runtime folder, which for the Store build
/// is the package's own (see `shells::runtime_root`) - a folder spelled out by
/// hand here would be redirected for WinT and not for the shells writing to it.
fn wt_queue_dir() -> PathBuf {
    shells::runtime_root().join(format!("requests-{}", std::process::id()))
}

/// Queues and reply folders that earlier runs left behind. Each run makes its
/// own pair, named for its process id, and nothing took them away again: one
/// pair per launch, for good. Anything in them older than half a minute is
/// worthless (see `wt_request_is_stale`) and goes; a folder still holding
/// something newer may belong to a WinT that is running and is left alone.
/// Taking away one that is merely empty costs nothing - the next `wt` sent
/// there makes it again.
fn sweep_old_wt_queues(queue: &Path) {
    let Some(root) = queue.parent() else { return };
    let pid = std::process::id();
    let ours = [format!("requests-{pid}"), format!("replies-{pid}")];
    let Ok(entries) = std::fs::read_dir(root) else {
        return;
    };
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        let queue_like = ["requests", "replies"]
            .iter()
            .any(|kind| name == *kind || name.starts_with(&format!("{kind}-")));
        if !queue_like || ours.contains(&name) {
            continue;
        }
        if let Ok(files) = std::fs::read_dir(entry.path()) {
            for file in files.flatten() {
                if wt_request_is_stale(&file.path()) {
                    let _ = std::fs::remove_file(file.path());
                }
            }
        }
        let _ = std::fs::remove_dir(entry.path());
    }
}

fn start_wt_request_queue(app: AppHandle) {
    std::thread::spawn(move || {
        let queue = wt_queue_dir();
        sweep_old_wt_queues(&queue);
        let _ = std::fs::create_dir_all(&queue);
        let mut reported = false;
        let mut passes: u32 = 0;
        loop {
            passes = passes.wrapping_add(1);
            if passes % 50 == 0 {
                sweep_wt_replies();
            }
            // The windows are deliberately not a condition for staying here.
            // Ending this thread the first time none could be found - during
            // startup, or for the instant one is being replaced - took every
            // `wt` command for the rest of the run down with it, silently: the
            // proxy went on writing requests that nobody was left to read.
            match std::fs::read_dir(&queue) {
                Ok(entries) => {
                    reported = false;
                    for entry in entries.flatten() {
                        let path = entry.path();
                        let valid = path
                            .file_name()
                            .and_then(|name| name.to_str())
                            .is_some_and(|name| name.starts_with("wt-") && name.ends_with(".json"));
                        if !valid {
                            continue;
                        }
                        // Nothing can act on it yet. Leave it where it is and
                        // take it on a later pass rather than dropping it.
                        if app.webview_windows().is_empty() {
                            if wt_request_is_stale(&path) {
                                let _ = std::fs::remove_file(&path);
                            }
                            continue;
                        }
                        let token = path
                            .file_name()
                            .and_then(|name| name.to_str())
                            .unwrap_or_default()
                            .to_string();
                        if let Ok(bytes) = std::fs::read(&path) {
                            if let Ok(args) = serde_json::from_slice::<Vec<String>>(&bytes) {
                                deliver_tool_arg_for(&app, &args, &token);
                            }
                        }
                        // Removed last: the proxy waits for the file to go, and
                        // that is what tells the shell the command was taken.
                        let _ = std::fs::remove_file(path);
                    }
                }
                Err(error) => {
                    if !reported {
                        eprintln!(
                            "WinT: the wt request queue at {} cannot be read: {error}",
                            queue.display()
                        );
                        reported = true;
                    }
                }
            }
            std::thread::sleep(Duration::from_millis(40));
        }
    });
}

#[derive(Clone, Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
struct WtRequest {
    term_id: String,
    /// The queued file this came from. The window that acts on the request
    /// answers on this name, and `wt` is still in the shell waiting for it.
    token: String,
    window: String,
    maximized: bool,
    fullscreen: bool,
    focus: bool,
    position: Option<String>,
    dimensions: Option<String>,
    actions: Vec<WtAction>,
}

#[derive(Clone, Serialize, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
struct WtAction {
    kind: String,
    cwd: String,
    title: String,
    profile: String,
    command: String,
    direction: String,
    target: Option<usize>,
    size: Option<f64>,
    duplicate: bool,
    tab_color: String,
    color_scheme: String,
}

fn quote_windows_arg(value: &str) -> String {
    if !value.is_empty() && !value.chars().any(|c| c.is_whitespace() || c == '"') {
        return value.to_string();
    }
    let mut out = String::from("\"");
    let mut slashes = 0;
    for ch in value.chars() {
        if ch == '\\' {
            slashes += 1;
        } else if ch == '"' {
            out.push_str(&"\\".repeat(slashes * 2 + 1));
            out.push('"');
            slashes = 0;
        } else {
            out.push_str(&"\\".repeat(slashes));
            slashes = 0;
            out.push(ch);
        }
    }
    out.push_str(&"\\".repeat(slashes * 2));
    out.push('"');
    out
}

fn is_wt_action(value: &str) -> bool {
    matches!(
        value.to_ascii_lowercase().as_str(),
        "new-tab"
            | "nt"
            | "split-pane"
            | "sp"
            | "focus-tab"
            | "ft"
            | "move-focus"
            | "mf"
            | "move-pane"
            | "mp"
            | "swap-pane"
    )
}

fn wt_request_arg(args: &[String]) -> Option<WtRequest> {
    let term_id = args
        .iter()
        .find_map(|arg| arg.strip_prefix("--wint-wt="))?
        .to_string();
    let mut request = WtRequest {
        term_id,
        token: String::new(),
        window: "0".into(),
        maximized: false,
        fullscreen: false,
        focus: false,
        position: None,
        dimensions: None,
        actions: Vec::new(),
    };
    let clean = args
        .iter()
        .skip(1)
        .filter(|arg| !arg.starts_with("--wint-wt="))
        .cloned()
        .collect::<Vec<_>>();
    let mut groups = Vec::<Vec<String>>::new();
    let mut group = Vec::new();
    for arg in clean {
        if arg == ";" || arg == "\\;" {
            if !group.is_empty() {
                groups.push(group);
                group = Vec::new();
            }
        } else {
            group.push(arg);
        }
    }
    if !group.is_empty() {
        groups.push(group);
    }
    if groups.is_empty() {
        request.actions.push(WtAction {
            kind: "new-tab".into(),
            ..Default::default()
        });
        return Some(request);
    }
    for (group_index, words) in groups.into_iter().enumerate() {
        let mut action = WtAction::default();
        let mut index = 0;
        if group_index == 0 {
            while index < words.len() && !is_wt_action(&words[index]) {
                let word = &words[index];
                let next = || words.get(index + 1).cloned();
                match word.as_str() {
                    "--help" | "-h" | "-?" | "/?" => {
                        request.actions.push(WtAction {
                            kind: "help".into(),
                            ..Default::default()
                        });
                        return Some(request);
                    }
                    "--window" | "-w" => {
                        request.window = next()?;
                        index += 2;
                    }
                    "--maximized" | "-M" => {
                        request.maximized = true;
                        index += 1;
                    }
                    "--fullscreen" | "-F" => {
                        request.fullscreen = true;
                        index += 1;
                    }
                    "--focus" | "-f" => {
                        request.focus = true;
                        index += 1;
                    }
                    "--pos" => {
                        request.position = next();
                        index += 2;
                    }
                    "--size" => {
                        request.dimensions = next();
                        index += 2;
                    }
                    _ => break,
                }
            }
        }
        if words.get(index).is_some_and(|word| is_wt_action(word)) {
            action.kind = match words[index].to_ascii_lowercase().as_str() {
                "nt" => "new-tab",
                "sp" => "split-pane",
                "ft" => "focus-tab",
                "mf" => "move-focus",
                "mp" => "move-pane",
                other => other,
            }
            .into();
            index += 1;
        } else if group_index == 0 {
            action.kind = "new-tab".into();
        } else {
            return None;
        }
        let mut command = Vec::new();
        while index < words.len() {
            let word = &words[index];
            let lower = word.to_ascii_lowercase();
            let next = || words.get(index + 1).cloned();
            match lower.as_str() {
                "--profile" | "-p" => {
                    action.profile = next()?;
                    index += 2;
                }
                _ if action.kind == "split-pane" && (word == "-D" || lower == "--duplicate") => {
                    action.duplicate = true;
                    index += 1;
                }
                "--startingdirectory" | "-d" => {
                    action.cwd = next()?;
                    index += 2;
                }
                "--title" => {
                    action.title = next()?;
                    index += 2;
                }
                "--tabcolor" => {
                    action.tab_color = next()?;
                    index += 2;
                }
                "--colorscheme" => {
                    action.color_scheme = next()?;
                    index += 2;
                }
                "--horizontal" | "-h" => {
                    action.direction = "horizontal".into();
                    index += 1;
                }
                "--vertical" | "-v" => {
                    action.direction = "vertical".into();
                    index += 1;
                }
                "--size" | "-s" if action.kind == "split-pane" => {
                    action.size = next()?.parse().ok();
                    index += 2;
                }
                "--target" | "--tab" | "-t" => {
                    action.target = next()?.parse().ok();
                    index += 2;
                }
                "--suppressapplicationtitle"
                | "--useapplicationtitle"
                | "--appendcommandline"
                | "--inheritenvironment"
                | "!--reloadenvironment" => {
                    index += 1;
                }
                _ if matches!(action.kind.as_str(), "move-focus" | "swap-pane") => {
                    action.direction = word.clone();
                    index += 1;
                }
                _ => {
                    command.extend_from_slice(&words[index..]);
                    break;
                }
            }
        }
        action.command = command
            .iter()
            .map(|arg| quote_windows_arg(arg))
            .collect::<Vec<_>>()
            .join(" ");
        request.actions.push(action);
    }
    (!request.actions.is_empty()).then_some(request)
}

/// Beside the queue, under the same process id: `requests-<pid>` is answered
/// in `replies-<pid>`. The proxy works this name out from `WINT_WT_QUEUE`, so
/// the two must keep that shape.
fn wt_reply_dir() -> PathBuf {
    wt_queue_dir().with_file_name(format!("replies-{}", std::process::id()))
}

/// What became of a `wt` command, written back for the proxy still holding the
/// shell's prompt. A pane that could not start has to be reported where the
/// command was typed - a dialog in the window is no use to a script, and the
/// exit status is what a script reads.
#[tauri::command]
async fn wt_report(token: String, ok: bool, message: String) -> Result<(), String> {
    // The token names a file, and it arrives from a window. It may only ever
    // be one of the queue's own names.
    let named = token.starts_with("wt-")
        && token.ends_with(".json")
        && !token.contains(['/', '\\', ':'])
        && token.len() < 128;
    if !named {
        return Err("That is not a wt request.".into());
    }
    off_thread(move || {
        let replies = wt_reply_dir();
        std::fs::create_dir_all(&replies).map_err(|e| e.to_string())?;
        let body = serde_json::json!({ "ok": ok, "message": message }).to_string();
        // Written aside and renamed, so the proxy never reads half an answer.
        let pending = replies.join(format!(".{token}.tmp"));
        std::fs::write(&pending, body).map_err(|e| e.to_string())?;
        std::fs::rename(&pending, replies.join(&token)).map_err(|e| e.to_string())
    })
    .await
    .unwrap_or_else(|| Err("Could not answer that wt command.".into()))
}

/// Answers nobody came back for - the shell was closed while `wt` waited, or
/// the proxy was killed. They are worthless after a few seconds and must not
/// pile up in a folder WinT reads on a timer.
fn sweep_wt_replies() {
    let replies = wt_reply_dir();
    let Ok(entries) = std::fs::read_dir(&replies) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if wt_request_is_stale(&path) {
            let _ = std::fs::remove_file(path);
        }
    }
}

#[cfg(test)]
mod wt_compat_tests {
    use super::*;

    #[test]
    fn parses_the_existing_mock_server_split_command() {
        let args = [
            "wint-desktop.exe",
            "--wint-wt=t7",
            "--window",
            "0",
            "split-pane",
            "--profile",
            "PowerShell",
            "--startingDirectory",
            r"C:\code\app\client",
            "--title",
            "Angular frontend",
            "pwsh",
            "-noExit",
            "-ExecutionPolicy",
            "RemoteSigned",
            "-Command",
            "pnpm",
            "start",
        ]
        .into_iter()
        .map(str::to_string)
        .collect::<Vec<_>>();
        let request = wt_request_arg(&args).unwrap();
        assert_eq!(request.term_id, "t7");
        assert_eq!(request.actions[0].kind, "split-pane");
        assert_eq!(request.actions[0].cwd, r"C:\code\app\client");
        assert_eq!(
            request.actions[0].command,
            "pwsh -noExit -ExecutionPolicy RemoteSigned -Command pnpm start"
        );
    }
}

#[tauri::command]
fn take_startup_tool(state: tauri::State<'_, PendingTool>) -> Option<String> {
    state.0.lock().ok()?.take()
}

#[derive(serde::Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct TrayTool {
    id: String,
    name: String,
}

#[tauri::command]
fn tray_set_recent_tools(app: AppHandle, tools: Vec<TrayTool>) -> Result<(), String> {
    use tauri::menu::MenuBuilder;

    #[cfg(windows)]
    {
        let packaged_icons = app
            .path()
            .resource_dir()
            .ok()
            .map(|path| path.join("tool-icons"));
        // The Jump List is Explorer's, and this runs on the drawing thread:
        // writing it is a COM conversation with a process that is not ours,
        // and waiting for it here froze the window whenever Explorer was
        // slow. Nothing on screen depends on it having landed, so it is
        // written on a thread of its own and only a failure is noted.
        let jump_tools = tools.clone();
        std::thread::spawn(move || {
            if let Err(error) = jump_list::set_recent_tools(&jump_tools, packaged_icons) {
                health::record("jump list", error);
            }
        });
    }

    let mut menu = MenuBuilder::new(&app).text("tray-open", "Open WinT");
    for tool in tools.into_iter().take(6) {
        menu = menu.text(format!("tray-tool:{}", tool.id), tool.name);
    }
    menu = menu.separator().text("tray-quit", "Quit");
    let menu = menu.build().map_err(|error| error.to_string())?;
    let tray = app
        .tray_by_id("wint-tray")
        .ok_or_else(|| "WinT tray icon is unavailable".to_string())?;
    tray.set_menu(Some(menu)).map_err(|error| error.to_string())
}

#[tauri::command]
async fn autostart_status(app: AppHandle) -> Result<autostart::Status, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    off_thread(move || autostart::status(&dir))
        .await
        .unwrap_or_else(|| Err("Could not check whether WinT starts with Windows.".into()))
}

#[tauri::command]
async fn autostart_set(
    app: AppHandle,
    enabled: bool,
    mode: Option<autostart::Mode>,
) -> Result<autostart::Status, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    off_thread(move || autostart::set(&dir, enabled, mode))
        .await
        .unwrap_or_else(|| Err("Could not change whether WinT starts with Windows.".into()))
}

#[tauri::command]
async fn cli_status(app: AppHandle) -> Result<cli_registration::CliStatus, String> {
    off_thread(move || cli_registration::diagnose(&app))
        .await
        .unwrap_or_else(|| Err("Could not inspect the CLI registration.".into()))
}

/// Opens Windows' App execution aliases page, where the Store build's `wint`
/// alias is switched on.
#[tauri::command]
async fn cli_open_alias_settings() -> Result<(), String> {
    off_thread(cli_registration::open_alias_settings)
        .await
        .unwrap_or_else(|| Err("Could not open Windows Settings.".into()))
}

/// Opens an elevated PowerShell that installs and tests the `wint` command
/// step by step, and stays open with whatever failed.
#[tauri::command]
async fn cli_admin_terminal(app: AppHandle) -> Result<(), String> {
    off_thread(move || cli_registration::open_admin_terminal(&app))
        .await
        .unwrap_or_else(|| Err("Could not open the administrator terminal.".into()))
}

#[tauri::command]
async fn cli_install(app: AppHandle) -> Result<cli_registration::CliStatus, String> {
    off_thread(move || cli_registration::install(app))
        .await
        .unwrap_or_else(|| Err("Could not install the CLI.".into()))
}

#[tauri::command]
async fn cli_uninstall() -> Result<cli_registration::CliStatus, String> {
    off_thread(cli_registration::uninstall)
        .await
        .unwrap_or_else(|| Err("Could not remove the CLI.".into()))
}

/// Directories that are never projects themselves and are never worth
/// descending into when looking for one.
const NOISE: &[&str] = &[
    "node_modules",
    "target",
    "dist",
    "build",
    "out",
    "vendor",
    "venv",
    ".venv",
    "__pycache__",
    "bin",
    "obj",
    "coverage",
    ".next",
    ".nuxt",
    ".cache",
    ".idea",
    ".vs",
    ".vscode",
];

/// Any one of these in a directory makes it a project, even without a `.git`.
const MARKERS: &[&str] = &[
    "package.json",
    "Cargo.toml",
    "go.mod",
    "pyproject.toml",
    "requirements.txt",
    "Pipfile",
    "setup.py",
    "pom.xml",
    "build.gradle",
    "Gemfile",
    "composer.json",
    "deno.json",
    "Makefile",
    "CMakeLists.txt",
    "manifest.json",
    "Dockerfile",
    "index.html",
    "CLAUDE.md",
    ".claude",
    ".gitignore",
];

/// How many worker threads fan out over the discovered projects. Each project's
/// work is dominated by waiting on `git`, so oversubscribing the CPU count is
/// the point rather than a mistake.
const WORKERS: usize = 12;

/// Finished projects are shipped to the front end in batches, so a few hundred
/// of them do not become a few hundred separate IPC round trips.
const BATCH: usize = 16;
const BATCH_MS: u64 = 40;

/// Every scan gets a token, and starting one bumps the counter. Workers left
/// over from an earlier scan notice they are stale and stop, so a rescan never
/// has to wait for the run it replaces.
static SCAN_TOKEN: AtomicU64 = AtomicU64::new(0);

fn scan_is_current(token: u64) -> bool {
    SCAN_TOKEN.load(Ordering::SeqCst) == token
}

fn epoch_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// A window brought forward from outside - the sidebar's window list above all,
/// which activates it with `SetForegroundWindow` from another window - can end
/// up active with the keyboard focus on its own frame rather than in the page.
/// An active window gets the mouse wheel through its focus, not through
/// whatever is under the pointer, and the frame does nothing with it: the page
/// would not scroll until it was clicked once. Windows that hold more than one
/// webview (the main window's embedded tools, the Workspace's browser panel)
/// are the ones WebView2 does not hand the focus back to by itself.
///
/// So once activation has settled, if the focus is still on the frame, give it
/// to the window's own page. When it is anywhere else - a page or an embedded
/// tool the user clicked straight into - it is left exactly where it is.
#[cfg(windows)]
fn focus_page_after_activation(window: &tauri::Window) {
    use windows::Win32::UI::WindowsAndMessaging::{
        GetForegroundWindow, GetGUIThreadInfo, GetWindowThreadProcessId, GUITHREADINFO,
    };
    let Ok(hwnd) = window.hwnd() else { return };
    let hwnd = hwnd.0 as isize;
    let app = window.app_handle().clone();
    let label = window.label().to_string();
    // Off the main thread: the wait is for activation to finish, and the
    // checks below only read state Windows already keeps per thread.
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(60));
        let frame_has_focus = unsafe {
            let frame = windows::Win32::Foundation::HWND(hwnd as *mut _);
            if GetForegroundWindow() != frame {
                return;
            }
            let thread = GetWindowThreadProcessId(frame, None);
            let mut info = GUITHREADINFO {
                cbSize: std::mem::size_of::<GUITHREADINFO>() as u32,
                ..Default::default()
            };
            GetGUIThreadInfo(thread, &mut info).is_ok()
                && (info.hwndFocus == frame || info.hwndFocus.0.is_null())
        };
        if !frame_has_focus {
            return;
        }
        let Some(webview) = app.get_webview(&label) else { return };
        let _ = webview.with_webview(|platform| unsafe {
            use webview2_com::Microsoft::Web::WebView2::Win32::COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC;
            let _ = platform
                .controller()
                .MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC);
        });
    });
}

/// An exit chore, started on a thread of its own. The drawing thread is the
/// one leaving, and a chore stuck on another process must not turn closing
/// WinT into a hang. `None` when no thread could be started: then it is
/// simply not done.
fn start_chore(chore: impl FnOnce() + Send + 'static) -> Option<std::sync::mpsc::Receiver<()>> {
    let (done, finished) = std::sync::mpsc::channel::<()>();
    std::thread::Builder::new()
        .name("wint-shutdown".into())
        .spawn(move || {
            chore();
            let _ = done.send(());
        })
        .ok()
        .map(|_| finished)
}

/// Wait for a chore until `deadline`, which every chore of one exit shares.
fn finish_chore(name: &str, chore: Option<std::sync::mpsc::Receiver<()>>, deadline: std::time::Instant) {
    let Some(finished) = chore else { return };
    let left = deadline.saturating_duration_since(std::time::Instant::now());
    if finished.recv_timeout(left).is_err() {
        health::record("exit", format!("{name} had not finished shutting down — leaving without it"));
    }
}

/// Runs blocking work off the UI thread. Every command that touches the disk or
/// spawns a process goes through here, because a synchronous `#[tauri::command]`
/// runs on the main thread and freezes the window for as long as it takes.
///
/// Because everything comes through this one door, it is also where work is
/// counted: each call is noted while it runs, so that when the watchdog finds
/// the window stuck there is a list of what was in flight at that moment.
/// `#[track_caller]` means the caller's own file and line identify it, with
/// nothing to pass and nothing to keep in step.
#[track_caller]
fn off_thread<T, F>(work: F) -> impl std::future::Future<Output = Option<T>>
where
    F: FnOnce() -> T + Send + 'static,
    T: Send + 'static,
{
    let origin = off_thread_origin(std::panic::Location::caller());
    async move {
        let job = health::job_started(origin);
        let done = tauri::async_runtime::spawn_blocking(work).await.ok();
        health::job_finished(job);
        done
    }
}

/// `file:line` for a call site, leaked once per call site and never per call:
/// the set of call sites is fixed at compile time, so this is a handful of
/// short strings for the life of the process. Formatting and leaking on every
/// call instead - which is what this used to do - lost a few dozen bytes each
/// time any command ran, for as long as the app stayed in the tray.
fn off_thread_origin(at: &'static std::panic::Location<'static>) -> &'static str {
    use std::collections::HashMap;
    use std::sync::{Mutex, OnceLock};
    static ORIGINS: OnceLock<Mutex<HashMap<(&'static str, u32), &'static str>>> = OnceLock::new();
    let mut origins = ORIGINS
        .get_or_init(Default::default)
        .lock()
        .unwrap_or_else(|e| e.into_inner());
    origins.entry((at.file(), at.line())).or_insert_with(|| {
        let file = at.file().rsplit(['\\', '/']).next().unwrap_or(at.file());
        Box::leak(format!("{file}:{}", at.line()).into_boxed_str())
    })
}

/// The health log's tail, and what the app is doing right now.
#[tauri::command]
async fn health_report() -> health::Report {
    // The fallback must not read the log again: that is what just failed.
    off_thread(|| health::report(400))
        .await
        .unwrap_or_else(|| health::Report {
            path: String::new(),
            lines: vec!["The health log could not be read.".into()],
            in_flight: String::new(),
            uptime: 0,
        })
}

/// Show the health log in Explorer, so it can be read, kept or sent on.
#[tauri::command]
async fn health_reveal() -> Result<(), String> {
    off_thread(|| {
        let path = health::log_path().ok_or("Windows did not provide LOCALAPPDATA.")?;
        startup::reveal(&path.display().to_string())
    })
    .await
    .unwrap_or_else(|| Err("Could not open Explorer.".into()))
}

/// Packs the health log, what Windows recorded about WinT's crashes and a
/// description of this PC into one zip, then asks where to save it. Each step
/// is announced as `troubleshoot:phase` so the page can name it. Returns the
/// saved path, or `None` when Save As was dismissed.
#[cfg(windows)]
#[tauri::command]
async fn troubleshoot_collect(
    app: AppHandle,
    window: tauri::Window,
    webview: String,
) -> Result<Option<String>, String> {
    let owner = window.hwnd().map(|hwnd| hwnd.0 as isize).unwrap_or(0);
    let version = app.package_info().version.to_string();
    off_thread(move || {
        let announce = |text: &str| {
            let _ = app.emit("troubleshoot:phase", text);
        };
        let zip = troubleshoot::collect(&version, &webview, troubleshoot::Phase(&announce))?;
        announce("Choosing where to save it");
        let downloads = std::env::var_os("USERPROFILE")
            .map(|home| std::path::PathBuf::from(home).join("Downloads").display().to_string());
        let saved = picker::save_zip_file(owner, downloads, troubleshoot::default_name(&version), zip)?;
        if let Some(path) = &saved {
            health::record("troubleshoot", "troubleshooting files saved");
            let _ = startup::reveal(path);
        }
        Ok(saved)
    })
    .await
    .unwrap_or_else(|| Err("Collecting the troubleshooting files failed.".into()))
}

/// A line from the front end, so what the window was doing sits in the same
/// log as what the backend was doing when it stopped answering.
#[tauri::command]
async fn health_note(text: String) {
    health::note(text.chars().take(300).collect::<String>());
}

/// A page saying its own script is still running, once a second. See
/// `health::page_pulse`: this is what tells a page stuck in its own script
/// apart from a window that is not answering at all.
#[tauri::command]
async fn page_pulse(
    webview: tauri::Webview,
    page: String,
    visible: bool,
    busiest_ms: u64,
    busy_ms: u64,
) {
    health::page_pulse(
        webview.label(),
        page.chars().take(80).collect(),
        visible,
        busiest_ms,
        busy_ms,
    );
}

/// An uncaught fault from a webview.
///
/// Deliberately not `health::note`: that sets the "last thing the UI did"
/// line used to name a freeze, and a render throwing three times a second
/// would overwrite the step that actually mattered. This only appends.
#[tauri::command]
async fn ui_error(app: AppHandle, fault: UiFault) {
    health::record(
        "ui-error",
        fault.text.chars().take(1200).collect::<String>(),
    );
    // A failed <script> or <img> is a fault of the page, not of the app, and it
    // is already in the log above. Only the ones that mean code threw are worth
    // a stranger's attention.
    if !matches!(
        fault.kind.as_deref(),
        Some("error") | Some("unhandled rejection")
    ) {
        return;
    }
    let area = fault.page.clone().unwrap_or_else(|| "unknown".into());
    let title = fault
        .detail
        .clone()
        .unwrap_or_else(|| fault.text.clone());
    feedback::report_error(
        &area,
        &format!("{}: {title}", fault.kind.unwrap_or_default()),
        &fault.text,
        &environment(&app, fault.environment.as_deref()),
        &format!("/{area}"),
    );
}

/// What a webview says went wrong. Everything past `text` is what the report to
/// the feedback broker needs and the log line does not, so it is all optional -
/// a caller that only has a line of text still gets it into the log.
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct UiFault {
    text: String,
    #[serde(default)]
    kind: Option<String>,
    #[serde(default)]
    detail: Option<String>,
    #[serde(default)]
    page: Option<String>,
    #[serde(default)]
    environment: Option<String>,
}

/// The one line that says which build and which webview this came from. The
/// version is taken from the package rather than from the window, so a report
/// cannot claim a version the exe was not built as.
fn environment(app: &AppHandle, webview: Option<&str>) -> String {
    let version = app.package_info().version.to_string();
    match webview {
        Some(webview) if !webview.trim().is_empty() => {
            format!("WinT {version} / {}", webview.trim())
        }
        _ => format!("WinT {version}"),
    }
}

/// Sends one report the user wrote, and waits for the broker to take it: the
/// button that submits it has to be able to say whether it arrived.
///
/// The key never comes through here in either direction. A refusal is a
/// sentence for the form, never the body of the broker's answer.
#[tauri::command]
async fn feedback_submit(
    app: AppHandle,
    mut report: feedback::Report,
) -> Result<feedback::Receipt, String> {
    report.environment = Some(environment(&app, report.environment.as_deref()));
    off_thread(move || feedback::submit(&report))
        .await
        .unwrap_or_else(|| Err("The report could not be sent.".into()))
}

/// Send Report in the fault dialog. Waits for the broker, like the feedback
/// form, so the dialog can say whether it arrived. Unlike the automatic report
/// a script error already earns, this one is sent even if that fault was
/// reported before: the user asked for it.
#[tauri::command]
async fn fault_report(
    app: AppHandle,
    title: String,
    detail: String,
    page: String,
    environment: Option<String>,
) -> Result<(), String> {
    let report = feedback::Report {
        kind: "bug".into(),
        title: feedback::redact(&title).chars().take(200).collect(),
        description: Some(feedback::redact(&detail)),
        severity: Some("high".into()),
        area: Some(page.clone()),
        category: None,
        reporter: None,
        environment: Some(self::environment(&app, environment.as_deref())),
        page: Some(format!("/{page}")),
    };
    off_thread(move || feedback::submit(&report).map(|_| ()))
        .await
        .unwrap_or_else(|| Err("The report could not be sent.".into()))
}

/// Whether this build has somewhere to send feedback, so the form can say so
/// before the user types. Never the key, only whether there is one.
#[tauri::command]
fn feedback_configured() -> bool {
    feedback::configured()
}

/// Everything that starts with Windows, for the Startup and tray tool. It
/// reads the registry, two folders and the process list, so it goes
/// off-thread like every other read of real work.
#[tauri::command]
async fn startup_entries() -> Vec<startup::Entry> {
    off_thread(startup::entries).await.unwrap_or_default()
}

/// Switch one startup entry on or off, the way Task Manager does — by writing
/// Windows' own approval flag, never by deleting the entry.
#[tauri::command]
async fn startup_set_enabled(id: String, enabled: bool) -> Result<(), String> {
    off_thread(move || startup::set_enabled(&id, enabled))
        .await
        .unwrap_or_else(|| Err("Could not write that switch.".into()))
}

/// Every application installed on this machine, for the global search.
/// Read whole and off-thread; the front end caches it and searches its cache,
/// so typing never waits for this.
#[tauri::command]
async fn installed_apps() -> Vec<apps::InstalledApp> {
    off_thread(apps::installed).await.unwrap_or_default()
}

/// The icons for a batch of installed applications, asked for after the names
/// so the list is readable before it is pretty.
#[tauri::command]
async fn installed_app_icons(targets: Vec<String>) -> Vec<Option<String>> {
    let count = targets.len();
    off_thread(move || apps::icons(&targets))
        .await
        .unwrap_or_else(|| vec![None; count])
}

/// Start an installed application the way Explorer would.
#[tauri::command]
async fn installed_app_launch(target: String) -> Result<(), String> {
    off_thread(move || suggest::launch(&target, &[]))
        .await
        .unwrap_or_else(|| Err("Could not start it.".into()))
}

/// Every icon the notification area has a record of, and what starts it.
#[tauri::command]
async fn startup_tray_icons() -> Vec<startup::TrayIcon> {
    off_thread(startup::tray_icons).await.unwrap_or_default()
}

/// One program's icon, for a row in that tool.
#[tauri::command]
async fn startup_icon(exe: String) -> Option<String> {
    off_thread(move || startup::icon(&exe)).await.flatten()
}

/// Closing WinT from the rail is WinT's to do: the rail is a process of its
/// own, and ending it would only end the rail. `None` for any other program,
/// or when not asked from the rail.
async fn closing_wint_from_rail(cmd: &'static str, exe: &str) -> Option<Result<String, String>> {
    let own = std::env::current_exe()
        .map(|path| path.to_string_lossy().to_ascii_lowercase())
        .ok()?;
    if !rail::is_rail() || exe.to_ascii_lowercase() != own {
        return None;
    }
    Some(
        rail::ask_wint(cmd, serde_json::json!({ "exe": exe }))
            .await
            .map(|answer| answer.as_str().unwrap_or("Closing WinT.").to_string()),
    )
}

/// Close a program that is running now, by asking its windows to close.
#[tauri::command]
async fn startup_close(exe: String) -> Result<String, String> {
    if let Some(answer) = closing_wint_from_rail("startup_close", &exe).await {
        return answer;
    }
    off_thread(move || startup::close(&exe))
        .await
        .unwrap_or_else(|| Err("Could not reach that program.".into()))
}

/// End a program outright: no window is asked, the processes are ended.
///
/// WinT itself goes down its own close path instead — a process cannot
/// terminate itself, and the sessions it holds open deserve the same cleanup
/// they get from Quit.
#[tauri::command]
async fn startup_force_close(app: AppHandle, exe: String) -> Result<String, String> {
    if let Some(answer) = closing_wint_from_rail("startup_force_close", &exe).await {
        return answer;
    }
    let own = std::env::current_exe()
        .map(|path| path.to_string_lossy().to_ascii_lowercase())
        .unwrap_or_default();
    if !own.is_empty() && exe.to_ascii_lowercase() == own {
        // `get_window`: with a tool open, the main window is no longer a
        // webview window as far as Tauri is concerned.
        if let Some(window) = app.get_window("main") {
            let _ = window.destroy();
        }
        app.exit(0);
        return Ok("Closing WinT.".into());
    }
    off_thread(move || startup::force_close(&exe))
        .await
        .unwrap_or_else(|| Err("Could not reach that program.".into()))
}

/// Start the vendor uninstaller for a program. Nothing is removed here: the
/// uninstaller takes over, with its own prompts.
#[tauri::command]
async fn startup_uninstall(exe: String) -> Result<String, String> {
    off_thread(move || startup::uninstall(&exe))
        .await
        .unwrap_or_else(|| Err("Could not start the uninstaller.".into()))
}

/// Show a startup entry's program in Explorer, so it is obvious where it lives.
#[tauri::command]
async fn startup_reveal(path: String) -> Result<(), String> {
    off_thread(move || startup::reveal(&path))
        .await
        .unwrap_or_else(|| Err("Could not open Explorer.".into()))
}

#[tauri::command]
async fn assistant_status(app: AppHandle) -> assistant::Status {
    let Ok(root) = app.path().app_data_dir() else {
        return assistant::Status::default();
    };
    off_thread(move || ai::status(root))
        .await
        .unwrap_or_default()
}

#[tauri::command]
async fn assistant_cloud_status() -> ai::cloud::CloudStatus {
    off_thread(ai::cloud::status).await.unwrap_or_default()
}

#[tauri::command]
async fn assistant_cloud_configure(
    provider: String,
    key: String,
) -> Result<ai::cloud::CloudStatus, String> {
    off_thread(move || ai::cloud::configure(&provider, key))
        .await
        .unwrap_or_else(|| Err("The API key could not be saved.".into()))
}

/// Checks a key against the provider before it is trusted. Takes the typed
/// key so it can be checked before saving, or nothing to re-check a saved one.
#[tauri::command]
async fn assistant_cloud_verify(provider: String, key: String) -> Result<String, String> {
    ai::cloud::verify(&provider, key).await
}

#[tauri::command]
async fn assistant_cloud_remove(provider: String) -> Result<ai::cloud::CloudStatus, String> {
    off_thread(move || ai::cloud::remove(&provider))
        .await
        .unwrap_or_else(|| Err("The API key could not be removed.".into()))
}

#[tauri::command]
fn assistant_pull(app: AppHandle, model: String) -> Result<(), String> {
    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    ai::pull(app, root, model)
}

#[cfg(windows)]
#[tauri::command]
async fn shell_downloads() -> Vec<shells::ShellDownload> {
    off_thread(shells::catalog).await.unwrap_or_default()
}

#[cfg(windows)]
#[tauri::command]
fn shell_download_start(app: AppHandle, profile: String) -> Result<(), String> {
    shells::install(app, profile)
}

#[cfg(windows)]
#[tauri::command]
fn shell_download_cancel() {
    shells::cancel();
}

#[cfg(windows)]
#[tauri::command]
async fn shell_download_remove(profile: String) -> Result<(), String> {
    off_thread(move || shells::remove(&profile))
        .await
        .unwrap_or_else(|| Err("The shell could not be removed.".into()))
}

/// The one list of models, for every window that asks. Assembled fresh each
/// time: an agent can be installed, a key added or a model downloaded while
/// the app is open, and a cached list would be the stale one.
#[tauri::command]
async fn ai_models(app: AppHandle) -> ai::registry::ModelList {
    let root = app.path().app_data_dir().unwrap_or_default();
    let handle = app.clone();
    off_thread(move || ai::registry::list(&handle, root))
        .await
        .unwrap_or_else(|| ai::registry::ModelList {
            models: Vec::new(),
            selected: String::new(),
        })
}

/// Records the shared choice. Every window hears about it, including the
/// isolated tool webviews that cannot read the main window storage.
/// Starts an agent sign-in in its own console window.
#[tauri::command]
async fn ai_agent_signin(id: String) -> Result<(), String> {
    off_thread(move || ai::registry::signin_agent(&id))
        .await
        .unwrap_or_else(|| Err("The sign-in could not be started.".into()))
}

/// Turns one model on or off for every place that offers models.
#[tauri::command]
async fn ai_model_enabled(app: AppHandle, id: String, enabled: bool) -> Result<(), String> {
    // A settings file write: off the shared workers, like every other.
    off_thread(move || ai::registry::set_enabled(&app, id, enabled))
        .await
        .unwrap_or_else(|| Err("The setting could not be saved.".into()))
}

/// Checks one agent CLI properly: that it is there, that it runs, and where
/// WinT can tell, whether it is signed in.
#[tauri::command]
async fn ai_agent_verify(id: String) -> ai::registry::AgentCheck {
    off_thread(move || ai::registry::verify_agent(&id))
        .await
        .unwrap_or_else(|| ai::registry::AgentCheck {
            state: "broken",
            summary: "The check could not be run.".into(),
            version: String::new(),
            fix: "",
            fix_label: String::new(),
        })
}

#[tauri::command]
async fn ai_model_select(app: AppHandle, id: String) -> Result<(), String> {
    off_thread(move || ai::registry::select(&app, id))
        .await
        .unwrap_or_else(|| Err("The choice could not be saved.".into()))
}

#[tauri::command]
fn assistant_pull_cancel() {
    ai::cancel_pull();
}

#[tauri::command]
async fn assistant_model_delete(app: AppHandle, model: String) -> Result<(), String> {
    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    off_thread(move || ai::delete_model(root, model))
        .await
        .unwrap_or_else(|| Err("The model deletion did not finish.".into()))
}

/// Starting a Cursor answer spawns its CLI before returning, and
/// `CreateProcess` has no business on the window thread, so the whole start
/// runs on a pool thread. The answer itself streams back as events either way.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
async fn assistant_chat(
    app: AppHandle,
    request_id: String,
    model: String,
    question: String,
    prompt: String,
    project_context: String,
    roots: Vec<String>,
    areas: Vec<ai::RouteOption>,
    think: bool,
    tool_call_cap: usize,
) -> Result<(), String> {
    off_thread(move || {
        assistant_chat_start(
            app,
            request_id,
            model,
            question,
            prompt,
            project_context,
            roots,
            areas,
            think,
            tool_call_cap,
        )
    })
    .await
    .unwrap_or_else(|| Err("The assistant could not be started.".into()))
}

#[allow(clippy::too_many_arguments)]
fn assistant_chat_start(
    app: AppHandle,
    request_id: String,
    model: String,
    question: String,
    prompt: String,
    project_context: String,
    roots: Vec<String>,
    areas: Vec<ai::RouteOption>,
    think: bool,
    tool_call_cap: usize,
) -> Result<(), String> {
    if model.starts_with("claude:")
        || model.starts_with("codex:")
        || model.starts_with("gpt:")
        || model.starts_with("cursor:")
    {
        let cloud_prompt = format!("{}\n\nWinT project context:\n{}", prompt, project_context);
        return ai::cloud::chat(app, request_id, model, cloud_prompt, roots, tool_call_cap);
    }
    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    ai::chat(
        app,
        root,
        request_id,
        model,
        question,
        prompt,
        project_context,
        roots,
        areas,
        think,
        tool_call_cap,
    )
}

#[tauri::command]
fn assistant_chat_cancel() {
    ai::cancel_chat();
    ai::cloud::cancel();
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Project {
    pub name: String,
    pub path: String,
    /// Parent folder name when the project sits one level below the scan root,
    /// empty for a direct child.
    pub group: String,
    pub description: String,
    pub version: String,
    pub package_manager: String,
    pub scripts: Vec<[String; 2]>,
    pub dep_count: u32,
    pub dev_dep_count: u32,
    pub flags: Vec<String>,
    pub tech: Vec<tech::Tech>,
    pub git: Option<git::GitInfo>,
    /// Filled in by the process sweep, which runs beside the per-project work
    /// and arrives in its own event.
    pub running: Vec<RunningProc>,
    pub ports: Vec<u16>,
    /// The command that starts this project, empty when nothing in the folder
    /// says how to. Worked out here, once, rather than guessed in the front end.
    pub run_cmd: String,
    /// Newest mtime among the project's top-level entries, in epoch ms.
    pub touched_ms: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanResult {
    pub root: String,
    pub scanned_at_ms: u64,
    pub duration_ms: u64,
    pub projects: Vec<Project>,
    pub error: String,
}

/// One discovered folder, sent before any of its details are known so the
/// window can draw the whole list as skeletons straight away.
#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Stub {
    pub name: String,
    pub path: String,
    pub group: String,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct ProcPatch {
    path: String,
    running: Vec<RunningProc>,
    ports: Vec<u16>,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct ScanStart {
    token: u64,
    roots: Vec<String>,
    scanned_at_ms: u64,
    stubs: Vec<Stub>,
    error: String,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct ScanBatch {
    token: u64,
    projects: Vec<Project>,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct ScanProcs {
    token: u64,
    items: Vec<ProcPatch>,
}

/// A named step of the scan, so the window can say what it is actually doing
/// rather than showing an unlabelled spinner.
#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct ScanPhase {
    token: u64,
    key: String,
    label: String,
    done: bool,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct ScanDone {
    token: u64,
    duration_ms: u64,
    error: String,
    cancelled: bool,
}

/// Starts a scan and returns its token immediately. Nothing is scanned on the
/// caller's thread: the folder list arrives as `scan:start`, projects fill in
/// through `scan:project`, running processes through `scan:procs`, and
/// `scan:done` closes it out.
/// The version the app was built as - `tauri.conf.json`'s, which is the one
/// `package-msix.ps1 -BumpVersion` moves and the one the installer carries.
/// The status bar shows this rather than a copy kept in the front end, so the
/// number on screen cannot drift from the number that shipped.
#[tauri::command]
fn app_version(app: AppHandle) -> String {
    app.package_info().version.to_string()
}

/// True when this WinT was started to replace one that crashed, so the status
/// bar can say so instead of the app reappearing without a word.
#[tauri::command]
fn app_recovered() -> bool {
    recovery::recovered()
}

/// True only for binaries built by `package-msix.ps1`, which sets
/// `WINT_OFFICIAL_BUILD` for that compile. A `npm run dev` or plain release
/// build leaves it unset, so What's new never treats a local exe as a Store
/// package.
fn is_official_build() -> bool {
    option_env!("WINT_OFFICIAL_BUILD").is_some()
}

#[tauri::command]
fn app_is_official_build() -> bool {
    is_official_build()
}

/// SHA-256 of the running exe. Only meaningful for an official Store package:
/// the checksum cannot be baked into the frontend before the build (putting it
/// in `changelog.js` would change the binary), so What's new hashes this
/// process instead. `package-msix.ps1` records the same number in the source
/// after the package exists, for anyone reading the repo. Dev builds skip this.
fn hash_running_exe() -> Result<String, String> {
    use sha2::{Digest, Sha256};
    use std::io::Read;

    let path = std::env::current_exe().map_err(|e| e.to_string())?;
    let mut file = std::fs::File::open(&path).map_err(|e| e.to_string())?;
    let mut hasher = Sha256::new();
    let mut buf = [0u8; 64 * 1024];
    loop {
        let n = file.read(&mut buf).map_err(|e| e.to_string())?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(format!("{:x}", hasher.finalize()))
}

#[tauri::command]
async fn app_build_checksum() -> Result<String, String> {
    if !is_official_build() {
        return Ok(String::new());
    }
    off_thread(hash_running_exe)
        .await
        .unwrap_or_else(|| Err("The checksum did not finish.".into()))
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PageView {
    /// The anonymous id the front end keeps for this install. Never anything
    /// that could name the machine or the person at it.
    pub visitor_id: String,
    /// The screen, as a route: `/overview`, `/project`, `/settings`.
    pub path: String,
}

/// Reports one page view to PageRain. The front end owns the anonymous id and
/// the screen name; this only carries them off the UI thread and onto the
/// network, because the window's own `fetch` is refused by CORS.
///
/// Nothing waits on the answer and a failure is never surfaced: a page view
/// that does not arrive must not cost the user anything.
#[tauri::command]
async fn analytics_page_view(view: PageView) {
    off_thread(move || {
        if let Err(why) = analytics::page_view(&view.visitor_id, &view.path) {
            eprintln!("analytics: {why}");
        }
    })
    .await;
}

#[tauri::command]
fn scan(app: AppHandle, roots: Vec<String>) -> u64 {
    let token = SCAN_TOKEN.fetch_add(1, Ordering::SeqCst) + 1;
    std::thread::spawn(move || scan_stream(&app, roots, token));
    token
}

/// Retires the running scan. Its workers see a stale token on their next step
/// and stop, and nothing further is emitted for it.
#[tauri::command]
fn scan_cancel() {
    SCAN_TOKEN.fetch_add(1, Ordering::SeqCst);
}

fn emit_scan<T: Serialize + Clone>(app: &AppHandle, token: u64, event: &str, payload: T) {
    if scan_is_current(token) {
        let _ = app.emit(event, payload);
    }
}

fn flush_batch(app: &AppHandle, token: u64, batch: &mut Vec<Project>) {
    if batch.is_empty() {
        return;
    }
    let projects = std::mem::take(batch);
    emit_scan(app, token, "scan:project", ScanBatch { token, projects });
}

fn phase(app: &AppHandle, token: u64, key: &str, label: &str, done: bool) {
    emit_scan(
        app,
        token,
        "scan:phase",
        ScanPhase {
            token,
            key: key.into(),
            label: label.into(),
            done,
        },
    );
}

fn scan_stream(app: &AppHandle, roots: Vec<String>, token: u64) {
    let started = Instant::now();
    let now_ms = epoch_ms();
    let (present, missing): (Vec<String>, Vec<String>) = roots
        .iter()
        .cloned()
        .partition(|root| Path::new(root).is_dir());

    // A folder that is not there is worth saying out loud, but it only stops
    // the scan when it leaves nothing to look at.
    let error = if !missing.is_empty() {
        format!("{} does not exist.", missing.join(", "))
    } else if roots.is_empty() {
        "Add a folder to scan.".to_string()
    } else {
        String::new()
    };

    if present.is_empty() {
        emit_scan(
            app,
            token,
            "scan:start",
            ScanStart {
                token,
                roots,
                scanned_at_ms: now_ms,
                stubs: Vec::new(),
                error: error.clone(),
            },
        );
        emit_scan(
            app,
            token,
            "scan:done",
            ScanDone {
                token,
                duration_ms: 0,
                error,
                cancelled: false,
            },
        );
        return;
    }

    phase(
        app,
        token,
        "discover",
        &format!("Listing folders in {}", present.join(", ")),
        false,
    );
    let dirs = discover_roots(&present);
    if !scan_is_current(token) {
        return;
    }
    phase(
        app,
        token,
        "discover",
        &format!("Found {} folders", dirs.len()),
        true,
    );
    let stubs: Vec<Stub> = dirs
        .iter()
        .map(|(path, group)| Stub {
            name: dir_name(path),
            path: path.to_string_lossy().into_owned(),
            group: group.clone(),
        })
        .collect();
    emit_scan(
        app,
        token,
        "scan:start",
        ScanStart {
            token,
            roots,
            scanned_at_ms: now_ms,
            stubs,
            error,
        },
    );

    let (tx, rx) = channel::<Project>();
    std::thread::scope(|scope| {
        let dirs = &dirs;

        // Walking the process table is the slowest single step and nothing else
        // depends on it, so it runs beside the per-project work and patches the
        // cards whenever it lands.
        scope.spawn(move || {
            phase(app, token, "procs", "Scanning running processes", false);
            let snapshot = ProcessSnapshot::capture();
            if !scan_is_current(token) {
                return;
            }
            let items: Vec<ProcPatch> = dirs
                .iter()
                .filter_map(|(path, _)| {
                    let path = path.to_string_lossy().into_owned();
                    let running = snapshot.matching(&path);
                    if running.is_empty() {
                        return None;
                    }
                    let mut ports: Vec<u16> =
                        running.iter().flat_map(|p| p.ports.clone()).collect();
                    ports.sort_unstable();
                    ports.dedup();
                    Some(ProcPatch {
                        path,
                        running,
                        ports,
                    })
                })
                .collect();
            let matched = items.len();
            emit_scan(app, token, "scan:procs", ScanProcs { token, items });
            phase(
                app,
                token,
                "procs",
                &format!("{matched} projects have something running"),
                true,
            );
        });

        phase(
            app,
            token,
            "inspect",
            "Reading git status and project metadata",
            false,
        );

        // Fan out across a fixed pool: each worker claims whole stripes of the
        // list so no shared queue or extra dependency is needed.
        for worker in 0..WORKERS.min(dirs.len().max(1)) {
            let tx = tx.clone();
            scope.spawn(move || {
                for (path, group) in dirs.iter().skip(worker).step_by(WORKERS) {
                    if !scan_is_current(token) {
                        return;
                    }
                    if tx.send(inspect_project(path, group)).is_err() {
                        return;
                    }
                }
            });
        }
        drop(tx);

        let mut batch: Vec<Project> = Vec::with_capacity(BATCH);
        loop {
            match rx.recv_timeout(Duration::from_millis(BATCH_MS)) {
                Ok(project) => {
                    batch.push(project);
                    if batch.len() >= BATCH {
                        flush_batch(app, token, &mut batch);
                    }
                }
                Err(RecvTimeoutError::Timeout) => flush_batch(app, token, &mut batch),
                Err(RecvTimeoutError::Disconnected) => {
                    flush_batch(app, token, &mut batch);
                    phase(app, token, "inspect", "Read every project", true);
                    break;
                }
            }
        }
    });

    emit_scan(
        app,
        token,
        "scan:done",
        ScanDone {
            token,
            duration_ms: started.elapsed().as_millis() as u64,
            error: String::new(),
            cancelled: false,
        },
    );
}

/// The scan as one blocking call, for `examples/scan_cli.rs`.
pub fn scan_root(root: String) -> ScanResult {
    let started = Instant::now();
    let now_ms = epoch_ms();
    let root_path = PathBuf::from(&root);

    if !root_path.is_dir() {
        return ScanResult {
            root,
            scanned_at_ms: now_ms,
            duration_ms: 0,
            projects: Vec::new(),
            error: "That folder does not exist.".into(),
        };
    }

    let dirs = discover(&root_path);
    let snapshot = ProcessSnapshot::capture();
    let mut projects: Vec<Project> = Vec::with_capacity(dirs.len());
    std::thread::scope(|scope| {
        let dirs = &dirs;
        let handles: Vec<_> = (0..WORKERS.min(dirs.len().max(1)))
            .map(|worker| {
                scope.spawn(move || {
                    dirs.iter()
                        .skip(worker)
                        .step_by(WORKERS)
                        .map(|(path, group)| inspect_project(path, group))
                        .collect::<Vec<Project>>()
                })
            })
            .collect();
        for handle in handles {
            if let Ok(part) = handle.join() {
                projects.extend(part);
            }
        }
    });

    for project in &mut projects {
        project.running = snapshot.matching(&project.path);
        let mut ports: Vec<u16> = project
            .running
            .iter()
            .flat_map(|p| p.ports.clone())
            .collect();
        ports.sort_unstable();
        ports.dedup();
        project.ports = ports;
    }
    projects.sort_by_key(|a| a.name.to_lowercase());

    ScanResult {
        root,
        scanned_at_ms: now_ms,
        duration_ms: started.elapsed().as_millis() as u64,
        projects,
        error: String::new(),
    }
}

fn dir_name(path: &Path) -> String {
    path.file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| path.to_string_lossy().into_owned())
}

/// Everything about one project that can be learned without the process table.
fn inspect_project(path: &Path, group: &str) -> Project {
    let report = tech::inspect(path);
    let path_str = path.to_string_lossy().to_string();
    let run_cmd = detect_run(path, &report);

    Project {
        name: dir_name(path),
        path: path_str,
        group: group.to_string(),
        description: report.description,
        version: report.version,
        package_manager: report.package_manager,
        scripts: report.scripts,
        dep_count: report.dep_count,
        dev_dep_count: report.dev_dep_count,
        flags: report.flags,
        tech: report.tech,
        git: git::read(path),
        running: Vec::new(),
        ports: Vec::new(),
        run_cmd,
        touched_ms: newest_child_mtime(path),
    }
}

/// How one project is started, for a window that has a path and nothing else.
///
/// The workspace opens on a folder, not on a scan result, so it cannot read
/// the run command off the row that opened it. This is the same answer the Run
/// button on the project list gets, worked out the same way and off the main
/// thread, and it is empty when the folder says nothing about how it runs.
#[tauri::command]
async fn project_run_command(path: String) -> String {
    off_thread(move || {
        let dir = Path::new(&path);
        detect_run(dir, &tech::inspect(dir))
    })
    .await
    .unwrap_or_default()
}

/// Node scripts that mean "start this thing", best first.
const RUN_SCRIPTS: &[&str] = &["dev", "start", "develop", "serve", "watch"];

/// How this project is started, as a line to type at a shell.
///
/// The answer has to come from what is actually on disk - a `dev` script that
/// is really declared, a `Cargo.toml` that is really there - because the Run
/// button offers to type it for real. When nothing in the folder says how the
/// project runs, the answer is empty and the button says so rather than
/// guessing at something that would only fail in the user's face.
fn detect_run(path: &Path, report: &tech::TechReport) -> String {
    // Expo before the scripts. Its `start` script is usually `expo start`, but
    // going through the package manager loses the CLI's own argument handling,
    // and `npx` is how the Expo docs say to start one.
    if report.tech.iter().any(|t| t.name == "Expo") {
        return "npx expo start".into();
    }
    let mut script = "";
    for want in RUN_SCRIPTS {
        if report.scripts.iter().any(|s| s[0] == *want) {
            script = want;
            break;
        }
    }
    if !script.is_empty() {
        let pm = match report.package_manager.as_str() {
            "pnpm" => "pnpm",
            "yarn" => "yarn",
            "bun" => "bun",
            // No lockfile at all still means npm, which is what a bare
            // package.json is run with by default.
            _ => "npm",
        };
        // Classic yarn has no `run` in front of a user script.
        return if pm == "yarn" {
            format!("yarn {script}")
        } else {
            format!("{pm} run {script}")
        };
    }
    if path.join("Cargo.toml").exists() {
        return "cargo run".into();
    }
    if path.join("src-tauri/Cargo.toml").exists() {
        return "cargo tauri dev".into();
    }
    if path.join("go.mod").exists() {
        return "go run .".into();
    }
    if path.join("manage.py").exists() {
        return "python manage.py runserver".into();
    }
    for entry in ["main.py", "app.py"] {
        if path.join(entry).exists() {
            return format!("python {entry}");
        }
    }
    for compose in ["docker-compose.yml", "docker-compose.yaml", "compose.yml"] {
        if path.join(compose).exists() {
            return "docker compose up".into();
        }
    }
    // Only a target that is really declared - `make dev` on a Makefile without
    // one is just an error with extra steps.
    if let Ok(text) = std::fs::read_to_string(path.join("Makefile")) {
        for target in ["dev", "run", "start"] {
            if text
                .lines()
                .any(|line| line.starts_with(&format!("{target}:")))
            {
                return format!("make {target}");
            }
        }
    }
    String::new()
}

/// Every scan root's projects, in the order the roots were given and without
/// repeating a folder that two roots both reach.
fn discover_roots(roots: &[String]) -> Vec<(PathBuf, String)> {
    let mut found = Vec::new();
    let mut seen: HashSet<PathBuf> = HashSet::new();
    for root in roots {
        for (path, group) in discover(Path::new(root)) {
            if seen.insert(path.clone()) {
                found.push((path, group));
            }
        }
    }
    found
}

/// Projects directly under `root`, plus one extra level for folders that are
/// only containers (a group directory holding several repos).
fn discover(root: &Path) -> Vec<(PathBuf, String)> {
    let mut found = Vec::new();
    let Ok(entries) = std::fs::read_dir(root) else {
        return found;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if !is_candidate_dir(&path) {
            continue;
        }
        if is_project(&path) {
            found.push((path, String::new()));
            continue;
        }
        let group = path
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_default();
        let Ok(children) = std::fs::read_dir(&path) else {
            continue;
        };
        for child in children.flatten() {
            let child = child.path();
            if is_candidate_dir(&child) && is_project(&child) {
                found.push((child, group.clone()));
            }
        }
    }
    found
}

fn is_candidate_dir(path: &Path) -> bool {
    if !path.is_dir() {
        return false;
    }
    let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
        return false;
    };
    !name.starts_with('.') && !NOISE.iter().any(|n| n.eq_ignore_ascii_case(name))
}

fn is_project(path: &Path) -> bool {
    path.join(".git").exists() || MARKERS.iter().any(|m| path.join(m).exists())
}

/// Newest mtime among a project's top-level entries. Recursing would mean
/// walking `node_modules` and `target`, which costs far more than the extra
/// precision is worth.
fn newest_child_mtime(path: &Path) -> u64 {
    let mut newest = util::mtime_ms(path);
    if let Ok(entries) = std::fs::read_dir(path) {
        for entry in entries.flatten() {
            let child = entry.path();
            let Some(name) = child.file_name().and_then(|n| n.to_str()) else {
                continue;
            };
            if NOISE.iter().any(|n| n.eq_ignore_ascii_case(name)) {
                continue;
            }
            newest = newest.max(util::mtime_ms(&child));
        }
    }
    newest
}

/// A sensible starting folder: the common Windows code roots if one exists,
/// otherwise the user profile.
#[tauri::command]
async fn default_root() -> String {
    off_thread(default_root_sync)
        .await
        .unwrap_or_else(|| "C:\\".to_string())
}

pub fn default_root_sync() -> String {
    for candidate in ["C:\\code", "C:\\dev", "C:\\src", "C:\\projects"] {
        if Path::new(candidate).is_dir() {
            return candidate.to_string();
        }
    }
    std::env::var("USERPROFILE").unwrap_or_else(|_| "C:\\".to_string())
}

/// The native folder picker, opened from the folder editor and from the first
/// run. Returns the chosen folder, or `None` when the dialog was dismissed.
/// The dialog runs off the UI thread, so the window keeps drawing while it is
/// on screen.
#[cfg(windows)]
#[tauri::command]
async fn pick_folder(app: AppHandle, start: Option<String>) -> Result<Option<String>, String> {
    // The handle travels as an integer because `HWND` is not `Send`; the picker
    // thread only ever uses it to own the dialog.
    let owner = app
        .get_webview_window("main")
        .and_then(|w| w.hwnd().ok())
        .map(|hwnd| hwnd.0 as isize)
        .unwrap_or(0);
    off_thread(move || picker::pick_folder(owner, start))
        .await
        .unwrap_or_else(|| Err("Could not open the folder picker.".into()))
}

/// Choose one or more `.torrent` files to add. Same arrangement as the folder
/// picker: the dialog's modal loop runs on a worker thread, never on the one
/// drawing the window.
#[cfg(windows)]
#[tauri::command]
async fn pick_torrent_files(app: tauri::AppHandle) -> Result<Vec<String>, String> {
    let owner = app
        .get_webview_window("main")
        .and_then(|w| w.hwnd().ok())
        .map(|hwnd| hwnd.0 as isize)
        .unwrap_or(0);
    off_thread(move || picker::pick_torrent_files(owner))
        .await
        .unwrap_or_else(|| Err("Could not open the file picker.".into()))
}

/// Off Windows there is no picker to show, so the typed path is all there is.
#[cfg(not(windows))]
#[tauri::command]
async fn pick_folder(_start: Option<String>) -> Result<Option<String>, String> {
    Err("Choosing a folder is only available on Windows - type the path instead.".into())
}

/// Native Save As for utility-tool output. Returns the path written, or `None`
/// when the dialog was dismissed. Dialog + write run off the UI thread.
#[cfg(windows)]
#[tauri::command]
async fn save_text_file(
    app: AppHandle,
    text: String,
    default_name: String,
) -> Result<Option<String>, String> {
    let owner = app
        .get_webview_window("main")
        .and_then(|w| w.hwnd().ok())
        .map(|hwnd| hwnd.0 as isize)
        .unwrap_or(0);
    off_thread(move || picker::save_text_file(owner, default_name, text))
        .await
        .unwrap_or_else(|| Err("Could not open the save dialog.".into()))
}

#[cfg(not(windows))]
#[tauri::command]
async fn save_text_file(_text: String, _default_name: String) -> Result<Option<String>, String> {
    Err("Saving a file is only available on Windows.".into())
}

/// Opens a project in Explorer, VS Code or a terminal. `target` is validated
/// against a fixed set so the front end can never name an arbitrary program.
/// `context`, only used for `"vscode"`, is the project folder `path` belongs
/// to when `path` is a file inside a workspace - without it VS Code opens the
/// file in whatever window it last had active, project or not.
#[tauri::command]
async fn open_in(path: String, target: String, context: Option<String>) -> Result<(), String> {
    off_thread(move || open_in_sync(path, target, context))
        .await
        .unwrap_or_else(|| Err("Could not start that program.".into()))
}

pub fn open_in_sync(path: String, target: String, context: Option<String>) -> Result<(), String> {
    if !Path::new(&path).exists() {
        return Err("That item no longer exists.".into());
    }
    let ok = match target.as_str() {
        "explorer" => util::run_lossy("explorer", &[&path], None).is_some(),
        "reveal" => util::run_lossy("explorer", &["/select,", &path], None).is_some(),
        "default" => open_with_default_app(&path),
        "vscode" => util::open_vscode(&path, context.as_deref()),
        "terminal" => util::run_lossy(
            "cmd",
            &["/c", "start", "cmd", "/K", &format!("cd /d \"{path}\"")],
            None,
        )
        .is_some(),
        other => return Err(format!("Unknown target: {other}")),
    };
    if ok {
        Ok(())
    } else {
        Err(format!("Could not open with {target}."))
    }
}

#[cfg(windows)]
fn open_with_default_app(path: &str) -> bool {
    use windows::core::{HSTRING, PCWSTR};
    use windows::Win32::UI::Shell::ShellExecuteW;
    use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

    let verb = HSTRING::from("open");
    let file = HSTRING::from(path);
    let result = unsafe {
        ShellExecuteW(
            None,
            PCWSTR(verb.as_ptr()),
            PCWSTR(file.as_ptr()),
            PCWSTR::null(),
            PCWSTR::null(),
            SW_SHOWNORMAL,
        )
    };
    result.0 as isize > 32
}

#[cfg(not(windows))]
fn open_with_default_app(path: &str) -> bool {
    util::run_lossy("open", &[path], None).is_some()
}

#[tauri::command]
async fn explorer_roots() -> Vec<explorer::Root> {
    off_thread(explorer::roots).await.unwrap_or_default()
}

#[tauri::command]
async fn explorer_list(
    path: String,
    dirs_only: bool,
    include_created: Option<bool>,
) -> Result<explorer::Listing, String> {
    off_thread(move || explorer::list(path, dirs_only, include_created.unwrap_or(false)))
        .await
        .unwrap_or_else(|| Err("The folder listing did not finish.".into()))
}

#[tauri::command]
async fn explorer_watch(window: tauri::Window, path: String) -> Result<(), String> {
    // Opening a watch is a directory handle on the folder, and the folder can
    // be a share that went away or a USB stick that is spinning up: seconds,
    // on a thread of its own rather than one of the few every command shares.
    off_thread(move || explorer_watch_now(window, path))
        .await
        .unwrap_or_else(|| Err("The folder watcher stopped unexpectedly.".into()))
}

fn explorer_watch_now(window: tauri::Window, path: String) -> Result<(), String> {
    use notify::{RecommendedWatcher, RecursiveMode, Watcher};
    use std::collections::HashMap;
    use std::sync::{Mutex, OnceLock};
    // label -> (the newest request's number, the watcher it installed)
    type Watchers = HashMap<String, (u64, Option<RecommendedWatcher>)>;
    static WATCHERS: OnceLock<Mutex<Watchers>> = OnceLock::new();
    static NEXT: AtomicU64 = AtomicU64::new(1);
    let label = window.label().to_string();
    let watchers = WATCHERS.get_or_init(|| Mutex::new(HashMap::new()));
    // Requests are not awaited by the page and run on pool threads, so two
    // quick navigations can finish in either order. Each takes a number, and
    // only the newest may install its watcher: an older one finishing late
    // would otherwise leave the window watching the folder it left - holding
    // a handle open on it, which is enough to stop a USB stick ejecting.
    let generation = NEXT.fetch_add(1, Ordering::SeqCst);
    // Every Files window shares this map, so it is only held to take a
    // watcher out or put one in. Dropping a watcher waits for its thread, and
    // making one opens the folder; neither happens with the map locked, or one
    // window's slow drive would hold up every other window's navigation.
    let previous = watchers
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .insert(label.clone(), (generation, None));
    drop(previous);
    if path.is_empty() || !std::path::Path::new(&path).is_dir() {
        return Ok(());
    }
    let watched_path = path.clone();
    let event_window = window.clone();
    let last_notice = std::sync::Arc::new(std::sync::Mutex::new(None::<std::time::Instant>));
    let mut watcher = notify::recommended_watcher(move |result: notify::Result<notify::Event>| {
        if result.is_ok() {
            let Ok(mut last) = last_notice.lock() else {
                return;
            };
            let now = std::time::Instant::now();
            if last.is_some_and(|previous| now.duration_since(previous).as_millis() < 100) {
                return;
            }
            *last = Some(now);
            let _ = event_window.emit("explorer-external-change", &watched_path);
        }
    })
    .map_err(|error| error.to_string())?;
    watcher
        .watch(std::path::Path::new(&path), RecursiveMode::NonRecursive)
        .map_err(|error| format!("That folder cannot be watched. {error}"))?;
    let mut held = watchers.lock().unwrap_or_else(|e| e.into_inner());
    match held.get_mut(&label) {
        Some((newest, slot)) if *newest == generation => {
            let replaced = slot.replace(watcher);
            drop(held);
            drop(replaced);
        }
        // A newer request came in while this one was opening the folder:
        // this watcher is already out of date.
        _ => {
            drop(held);
            drop(watcher);
        }
    }
    Ok(())
}

/// The stop flag of the search each Files window has running. Keyed by an id
/// the page mints for itself, so a new search in one window stops that
/// window's last one and never another window's.
type SearchStops = Mutex<std::collections::HashMap<String, std::sync::Arc<AtomicBool>>>;

fn explorer_searches() -> &'static SearchStops {
    static SEARCHES: std::sync::OnceLock<SearchStops> = std::sync::OnceLock::new();
    SEARCHES.get_or_init(Default::default)
}

fn explorer_search_stop(owner: &str) {
    if let Ok(mut held) = explorer_searches().lock() {
        if let Some(flag) = held.remove(owner) {
            flag.store(true, Ordering::Relaxed);
        }
    }
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct ExplorerSearchBatch {
    token: String,
    entries: Vec<explorer::Entry>,
    folders: u64,
    current: String,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct ExplorerSearchDone {
    token: String,
    summary: explorer::SearchSummary,
}

/// Starts a search under `roots` and returns at once. The walk runs on its own
/// thread and streams `explorer-search:batch` events as it goes, then one
/// `explorer-search:done`; `token` tells the page which search they belong to.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
fn explorer_search(
    app: AppHandle,
    owner: String,
    token: String,
    roots: Vec<String>,
    query: String,
    show_hidden: bool,
    include_created: bool,
) {
    explorer_search_stop(&owner);
    let stop = std::sync::Arc::new(AtomicBool::new(false));
    if let Ok(mut held) = explorer_searches().lock() {
        held.insert(owner.clone(), stop.clone());
    }
    std::thread::spawn(move || {
        let batch_app = app.clone();
        let batch_token = token.clone();
        let summary = explorer::search(
            roots,
            &query,
            show_hidden,
            include_created,
            &stop,
            |entries, folders, current| {
                let _ = batch_app.emit(
                    "explorer-search:batch",
                    ExplorerSearchBatch {
                        token: batch_token.clone(),
                        entries,
                        folders,
                        current: current.to_string(),
                    },
                );
            },
        );
        if let Ok(mut held) = explorer_searches().lock() {
            if held.get(&owner).is_some_and(|flag| std::sync::Arc::ptr_eq(flag, &stop)) {
                held.remove(&owner);
            }
        }
        let _ = app.emit("explorer-search:done", ExplorerSearchDone { token, summary });
    });
}

#[tauri::command]
fn explorer_search_cancel(owner: String) {
    explorer_search_stop(&owner);
}

/// The stop flag of each delete under way, keyed by the token its page minted.
fn explorer_deletes() -> &'static SearchStops {
    static DELETES: std::sync::OnceLock<SearchStops> = std::sync::OnceLock::new();
    DELETES.get_or_init(Default::default)
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct ExplorerDeleteProgress {
    token: String,
    #[serde(flatten)]
    progress: explorer::DeleteProgress,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct ExplorerDeleteDone {
    token: String,
    results: Vec<explorer::DeleteResult>,
    stopped: bool,
}

/// Starts deleting `items` and returns at once. The work runs on its own
/// thread and streams `explorer-delete:progress` - which item, how many files
/// of how many, the file under way - then one `explorer-delete:done` with
/// what became of each item.
#[tauri::command]
fn explorer_delete_start(app: AppHandle, token: String, items: Vec<explorer::DeleteItem>) {
    let stop = std::sync::Arc::new(AtomicBool::new(false));
    if let Ok(mut held) = explorer_deletes().lock() {
        held.insert(token.clone(), stop.clone());
    }
    std::thread::spawn(move || {
        let progress_app = app.clone();
        let progress_token = token.clone();
        let (results, stopped) = explorer::delete_with_progress(items, &stop, |progress| {
            let _ = progress_app.emit(
                "explorer-delete:progress",
                ExplorerDeleteProgress {
                    token: progress_token.clone(),
                    progress: progress.clone(),
                },
            );
        });
        if let Ok(mut held) = explorer_deletes().lock() {
            held.remove(&token);
        }
        let _ = app.emit(
            "explorer-delete:done",
            ExplorerDeleteDone {
                token,
                results,
                stopped,
            },
        );
    });
}

/// Deletes one item as an administrator, after a normal delete was refused.
/// The UAC prompt and the wait for it happen on a pool thread.
#[tauri::command]
async fn explorer_delete_elevated(path: String) -> Result<(), String> {
    off_thread(move || explorer::delete_elevated(&path))
        .await
        .unwrap_or_else(|| Err("The delete as administrator did not finish.".into()))
}

#[tauri::command]
fn explorer_delete_cancel(token: String) {
    if let Ok(held) = explorer_deletes().lock() {
        if let Some(flag) = held.get(&token) {
            flag.store(true, Ordering::Relaxed);
        }
    }
}

#[tauri::command]
async fn explorer_bookmarks(app: AppHandle) -> Vec<String> {
    let Ok(dir) = app.path().app_data_dir() else {
        return Vec::new();
    };
    off_thread(move || explorer::bookmarks(&dir))
        .await
        .unwrap_or_default()
}

#[tauri::command]
async fn explorer_bookmarks_set(app: AppHandle, paths: Vec<String>) -> Result<Vec<String>, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    off_thread(move || explorer::bookmarks_set(&dir, paths))
        .await
        .unwrap_or_else(|| Err("The bookmarks could not be saved.".into()))
}

#[tauri::command]
async fn explorer_last_path(app: AppHandle) -> Option<String> {
    let Ok(dir) = app.path().app_data_dir() else {
        return None;
    };
    off_thread(move || explorer::last_path(&dir))
        .await
        .flatten()
}

#[tauri::command]
async fn explorer_last_path_set(app: AppHandle, path: String) -> Result<(), String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    off_thread(move || explorer::last_path_set(&dir, path))
        .await
        .unwrap_or_else(|| Err("The last folder could not be saved.".into()))
}

#[tauri::command]
async fn explorer_layout(app: AppHandle) -> explorer::Layout {
    let Ok(dir) = app.path().app_data_dir() else {
        return explorer::Layout {
            side_width: 268,
            preview_width: 320,
            column_widths: Default::default(),
            created_column: false,
            thumbs_on: false,
            preview_pane: false,
            show_hidden: false,
            sort: "name".into(),
            desc: false,
            window_width: 960,
            window_height: 720,
        };
    };
    off_thread(move || explorer::layout(&dir))
        .await
        .unwrap_or(explorer::Layout {
            side_width: 268,
            preview_width: 320,
            column_widths: Default::default(),
            created_column: false,
            thumbs_on: false,
            preview_pane: false,
            show_hidden: false,
            sort: "name".into(),
            desc: false,
            window_width: 960,
            window_height: 720,
        })
}

#[tauri::command]
async fn explorer_layout_set(
    app: AppHandle,
    layout: explorer::Layout,
) -> Result<explorer::Layout, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    off_thread(move || explorer::layout_set(&dir, layout))
        .await
        .unwrap_or_else(|| Err("The layout could not be saved.".into()))
}

#[tauri::command]
async fn explorer_thumbnail(path: String, size: u32) -> Result<Option<String>, String> {
    off_thread(move || explorer::thumbnail(path, size))
        .await
        .unwrap_or_else(|| Err("The thumbnail did not arrive.".into()))
}

#[tauri::command]
async fn explorer_text_preview(path: String) -> Result<explorer::TextPreview, String> {
    off_thread(move || explorer::text_preview(path))
        .await
        .unwrap_or_else(|| Err("The file could not be read.".into()))
}

#[tauri::command]
async fn explorer_delete(paths: Vec<String>, recycle: bool) -> Result<(), String> {
    off_thread(move || explorer::delete(paths, recycle))
        .await
        .unwrap_or_else(|| Err("The delete did not finish.".into()))
}

#[tauri::command]
async fn explorer_materialize(path: String) -> Result<String, String> {
    off_thread(move || explorer::materialize(path))
        .await
        .unwrap_or_else(|| Err("The file could not be unpacked.".into()))
}

#[tauri::command]
async fn explorer_rename(path: String, new_name: String) -> Result<String, String> {
    off_thread(move || explorer::rename(path, new_name))
        .await
        .unwrap_or_else(|| Err("The rename did not finish.".into()))
}

#[tauri::command]
async fn explorer_rename_many(paths: Vec<String>, base: String) -> Result<Vec<String>, String> {
    off_thread(move || explorer::rename_many(paths, base))
        .await
        .unwrap_or_else(|| Err("The batch rename did not finish.".into()))
}

#[tauri::command]
async fn explorer_new_folder(dir: String) -> Result<String, String> {
    off_thread(move || explorer::new_folder(dir))
        .await
        .unwrap_or_else(|| Err("The folder was not made.".into()))
}

#[tauri::command]
async fn explorer_transfer(paths: Vec<String>, dest: String, copy: bool) -> Result<(), String> {
    off_thread(move || explorer::transfer(paths, dest, copy))
        .await
        .unwrap_or_else(|| Err("The copy did not finish.".into()))
}

/// The clipboard, via the process that owns the window, for when the page's
/// own clipboard is refused. See `explorer::clipboard_set_text`.
#[tauri::command]
async fn clipboard_copy_text(text: String) -> Result<(), String> {
    off_thread(move || explorer::clipboard_set_text(&text))
        .await
        .unwrap_or_else(|| Err("The text could not be copied.".into()))
}

#[tauri::command]
async fn explorer_clipboard_set(paths: Vec<String>, cut: bool) -> Result<(), String> {
    off_thread(move || explorer::clipboard_set(paths, cut))
        .await
        .unwrap_or_else(|| Err("The clipboard was not set.".into()))
}

#[tauri::command]
async fn explorer_clipboard_get() -> Result<Option<explorer::Clip>, String> {
    off_thread(explorer::clipboard_get)
        .await
        .unwrap_or_else(|| Err("The clipboard could not be read.".into()))
}

/// The one Files call that runs on the window's thread: a drag belongs to the
/// thread the mouse is held on, because that is the only thread whose input
/// queue knows the button is still down. See `explorer::drag_run` for what
/// running it anywhere else costs. Windows pumps messages throughout, so the
/// window keeps drawing while the drag is in the air; this command itself only
/// waits for the answer, off the window's thread like every other one.
#[tauri::command]
async fn explorer_drag_out(
    app: AppHandle,
    paths: Vec<String>,
    copy_only: Option<bool>,
) -> Result<String, String> {
    // `copy_only` is for files something else still needs where they are, such
    // as a torrent that is seeding them: Explorer turns a same-drive drop into
    // a move unless the source says a copy is all it offers.
    let copy_only = copy_only.unwrap_or(false);
    #[cfg(windows)]
    {
        // Everything that touches the disk happens here, off the window's
        // thread, so the thread that draws the window is only ever handed a
        // drag that is ready to go. A drive that has stopped answering is
        // refused at this point rather than wedging the window later.
        let items = off_thread(move || explorer::drag_prepare(&paths))
            .await
            .unwrap_or_else(|| Err("The drag could not be prepared.".into()))?;
        let (tx, rx) = std::sync::mpsc::channel();
        app.run_on_main_thread(move || {
            let _ = tx.send(explorer::drag_run(items, copy_only));
        })
        .map_err(|e| e.to_string())?;
        off_thread(move || {
            rx.recv()
                .unwrap_or_else(|_| Err("The drag did not finish.".into()))
        })
        .await
        .unwrap_or_else(|| Err("The drag did not finish.".into()))
        .map(str::to_string)
    }
    #[cfg(not(windows))]
    {
        let _ = (app, paths, copy_only);
        Err("Dragging files out is only available on Windows.".into())
    }
}

#[tauri::command]
async fn disk_space_drives() -> Result<Vec<disk_space::Drive>, String> {
    off_thread(disk_space::drives)
        .await
        .unwrap_or_else(|| Err("Could not read the available drives.".into()))
}

#[tauri::command]
async fn disk_space_scan(path: String) -> Result<disk_space::SpaceScan, String> {
    off_thread(move || disk_space::scan(path))
        .await
        .unwrap_or_else(|| Err("The disk scan did not finish.".into()))
}

static DISK_SCAN_ID: AtomicU64 = AtomicU64::new(1);

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct DiskSpaceGrowingEvent {
    token: String,
    sizes: Vec<DiskSpaceGrowing>,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct DiskSpaceGrowing {
    path: String,
    bytes: u64,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct DiskSpaceListedEvent {
    token: String,
    entries: Vec<DiskSpaceListed>,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct DiskSpaceListed {
    name: String,
    path: String,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct DiskSpaceItemEvent {
    scan_id: u64,
    token: String,
    /// Entries measured since the last event, batched.
    items: Vec<disk_space::SpaceItem>,
    /// Areas that could not be read while measuring these.
    skipped: u64,
    /// Top-level entries measured so far, and how many there are.
    measured: usize,
    total: usize,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct DiskSpaceDoneEvent {
    scan_id: u64,
    token: String,
    result: Option<disk_space::SpaceScan>,
    error: Option<String>,
}

/// The newest scan as the backend knows it: its token, whether it is still
/// running, and how it ended. A window that missed the events - a pop-out
/// still loading, a webview that was busy - asks for this instead of waiting
/// on an end that has already happened.
static DISK_SCAN_LAST: std::sync::Mutex<Option<(String, bool, Option<DiskSpaceDoneEvent>)>> =
    std::sync::Mutex::new(None);

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DiskSpaceScanStatus {
    /// False when the backend has no record of this token at all.
    known: bool,
    running: bool,
    done: Option<DiskSpaceDoneEvent>,
}

#[tauri::command]
fn disk_space_scan_status(token: String) -> DiskSpaceScanStatus {
    let last = DISK_SCAN_LAST.lock().unwrap_or_else(|e| e.into_inner());
    match last.as_ref() {
        Some((known, running, done)) if *known == token => DiskSpaceScanStatus {
            known: true,
            running: *running,
            done: done.clone(),
        },
        _ => DiskSpaceScanStatus { known: false, running: false, done: None },
    }
}

#[tauri::command]
fn disk_space_scan_start(
    app: AppHandle,
    path: String,
    token: String,
    known: Option<Vec<String>>,
) -> u64 {
    let known: std::collections::HashSet<String> = known
        .unwrap_or_default()
        .into_iter()
        .map(|path| path.to_lowercase())
        .collect();
    let scan_id = DISK_SCAN_ID.fetch_add(1, Ordering::Relaxed);
    *DISK_SCAN_LAST.lock().unwrap_or_else(|e| e.into_inner()) = Some((token.clone(), true, None));
    std::thread::spawn(move || {
        let item_app = app.clone();
        let item_token = token.clone();
        let listed_app = app.clone();
        let listed_token = token.clone();
        let growing_app = app.clone();
        let growing_token = token.clone();
        // A panic anywhere in the walk must still end the scan in the window;
        // otherwise it says "Scanning" for ever.
        let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            disk_space::scan_stream(
                path,
                known,
                |entries| {
                    let _ = listed_app.emit(
                        "disk-space:listed",
                        DiskSpaceListedEvent {
                            token: listed_token,
                            entries: entries
                                .into_iter()
                                .map(|(name, path)| DiskSpaceListed { name, path })
                                .collect(),
                        },
                    );
                },
                |sizes| {
                    let _ = growing_app.emit(
                        "disk-space:growing",
                        DiskSpaceGrowingEvent {
                            token: growing_token.clone(),
                            sizes: sizes
                                .into_iter()
                                .map(|(path, bytes)| DiskSpaceGrowing { path, bytes })
                                .collect(),
                        },
                    );
                },
                |progress| {
                    let _ = item_app.emit(
                        "disk-space:item",
                        DiskSpaceItemEvent {
                            scan_id,
                            token: item_token.clone(),
                            items: progress.items,
                            skipped: progress.skipped,
                            measured: progress.measured,
                            total: progress.total,
                        },
                    );
                },
                move || DISK_SCAN_ID.load(Ordering::Relaxed) == scan_id + 1,
            )
        }))
        .unwrap_or_else(|_| Err("The scan stopped because of an internal error. Try again.".into()));
        let payload = match result {
            Ok(result) => DiskSpaceDoneEvent {
                scan_id,
                token: token.clone(),
                result: Some(result),
                error: None,
            },
            Err(error) => DiskSpaceDoneEvent {
                scan_id,
                token: token.clone(),
                result: None,
                error: Some(error),
            },
        };
        {
            let mut last = DISK_SCAN_LAST.lock().unwrap_or_else(|e| e.into_inner());
            if last.as_ref().is_some_and(|(known, _, _)| *known == token) {
                *last = Some((token.clone(), false, Some(payload.clone())));
            }
        }
        let _ = app.emit("disk-space:done", payload);
    });
    scan_id
}

#[tauri::command]
async fn disk_space_cache_get(app: AppHandle, path: String) -> Option<disk_space::CachedScan> {
    let dir = app.path().app_data_dir().ok()?;
    off_thread(move || disk_space::cache_get(&dir, &path)).await.flatten()
}

#[tauri::command]
async fn disk_space_cache_put(
    app: AppHandle,
    scan: Option<disk_space::CachedScan>,
    last: Option<disk_space::LastPlace>,
) -> Result<(), String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    off_thread(move || disk_space::cache_put(&dir, scan, last))
        .await
        .unwrap_or_else(|| Err("The disk space cache could not be saved.".into()))
}

#[tauri::command]
async fn disk_space_cache_forget(app: AppHandle, path: String) -> Result<(), String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    off_thread(move || disk_space::cache_forget(&dir, &path))
        .await
        .unwrap_or_else(|| Err("The disk space cache could not be updated.".into()))
}

#[tauri::command]
async fn disk_space_last(app: AppHandle) -> Option<disk_space::LastPlace> {
    let dir = app.path().app_data_dir().ok()?;
    off_thread(move || disk_space::last_place(&dir)).await.flatten()
}

#[tauri::command]
fn disk_space_now() -> u64 {
    disk_space::now()
}

#[tauri::command]
fn disk_space_scan_cancel() {
    DISK_SCAN_ID.fetch_add(1, Ordering::Relaxed);
}

/// A patch big enough to be worth reading and small enough to hand a webview
/// in one piece. Past this the front end says so rather than pretending the
/// part it got is all there was.
const MAX_DIFF_BYTES: usize = 400 * 1024;

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Diff {
    /// The unified patch, staged and unstaged together.
    pub text: String,
    pub truncated: bool,
    pub files: u32,
}

/// The working tree's actual patch - what changed, not just how much.
#[tauri::command]
async fn git_diff(path: String) -> Result<Diff, String> {
    off_thread(move || git_diff_sync(path))
        .await
        .unwrap_or_else(|| Err("Could not read the diff.".into()))
}

pub fn git_diff_sync(path: String) -> Result<Diff, String> {
    let dir = PathBuf::from(&path);
    if !dir.join(".git").exists() {
        return Err("Not a git repository.".into());
    }
    // Two calls rather than one against `HEAD`, so a repository with nothing
    // committed yet still shows its staged work instead of failing on a
    // revision that does not exist.
    let unstaged = util::run_lossy("git", &["diff", "--no-color"], Some(&dir)).unwrap_or_default();
    let staged =
        util::run_lossy("git", &["diff", "--cached", "--no-color"], Some(&dir)).unwrap_or_default();

    let mut text = String::new();
    if !staged.trim().is_empty() {
        text.push_str(staged.trim_end());
        text.push('\n');
    }
    text.push_str(&unstaged);
    let files = text
        .lines()
        .filter(|l| l.starts_with("diff --git "))
        .count() as u32;

    let truncated = text.len() > MAX_DIFF_BYTES;
    if truncated {
        // Cut on a character boundary, or the webview is handed invalid UTF-8.
        let mut end = MAX_DIFF_BYTES;
        while end > 0 && !text.is_char_boundary(end) {
            end -= 1;
        }
        text.truncate(end);
    }
    Ok(Diff {
        text,
        truncated,
        files,
    })
}

/// What `git pull` did: whether it worked, the line worth showing for it, and
/// the project re-read afterwards so the card stops claiming it is behind.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PullResult {
    pub ok: bool,
    pub summary: String,
    pub project: Option<Project>,
}

/// `git pull` in one project's folder.
#[tauri::command]
async fn git_pull(path: String, group: String) -> Result<PullResult, String> {
    off_thread(move || git_pull_sync(path, group))
        .await
        .unwrap_or_else(|| Err("Could not run git pull.".into()))
}

pub fn git_pull_sync(path: String, group: String) -> Result<PullResult, String> {
    let dir = PathBuf::from(&path);
    if !dir.join(".git").exists() {
        return Err("Not a git repository.".into());
    }

    let mut cmd = std::process::Command::new("git");
    cmd.arg("pull").current_dir(&dir);
    // Nothing here may sit waiting for a human: no editor for a merge message,
    // no credential or host-key prompt. A pull that would need one fails and
    // says so instead of hanging a window that must never block.
    cmd.env("GIT_EDITOR", "true")
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GCM_INTERACTIVE", "never");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let out = cmd
        .output()
        .map_err(|_| "Could not start git.".to_string())?;
    let ok = out.status.success();
    let stdout = String::from_utf8_lossy(&out.stdout).into_owned();
    let stderr = String::from_utf8_lossy(&out.stderr).into_owned();
    let summary = pull_summary(&stdout, &stderr, ok);

    // Only a pull that worked can have changed anything worth re-reading.
    let project = ok.then(|| inspect_project(&dir, &group));
    Ok(PullResult {
        ok,
        summary,
        project,
    })
}

/// The one line of git's output worth putting in the status bar.
fn pull_summary(stdout: &str, stderr: &str, ok: bool) -> String {
    if ok && stdout.contains("Already up to date") {
        return "Already up to date".to_string();
    }
    let pick = |text: &str| {
        text.lines()
            .map(str::trim)
            .find(|line| {
                !line.is_empty()
                    && !line.starts_with("From ")
                    && !line.starts_with("remote:")
                    && !line.starts_with("Receiving")
                    && !line.starts_with("Resolving")
                    && !line.starts_with("Unpacking")
                    && !line.starts_with("Counting")
                    && !line.starts_with("Compressing")
                    && !line.starts_with("hint:")
                    && !line.starts_with("warning:")
            })
            .map(str::to_string)
    };
    let line = if ok {
        pick(stdout).or_else(|| pick(stderr))
    } else {
        pick(stderr).or_else(|| pick(stdout))
    };
    line.unwrap_or_else(|| {
        if ok {
            "Pulled".into()
        } else {
            "git pull failed".into()
        }
    })
}

/// Every `TODO` / `FIXME` left in a project's own source.
#[tauri::command]
async fn todos(path: String) -> Result<todo::TodoReport, String> {
    off_thread(move || {
        let dir = PathBuf::from(&path);
        if !dir.is_dir() {
            return Err("Folder no longer exists.".into());
        }
        Ok(todo::scan(&dir))
    })
    .await
    .unwrap_or_else(|| Err("Could not read the project.".into()))
}

/// The source around one TODO, so a note can be read in the code it was left in.
#[tauri::command]
async fn todo_excerpt(path: String, file: String, line: u32) -> Result<todo::Excerpt, String> {
    off_thread(move || {
        let dir = PathBuf::from(&path);
        if !dir.is_dir() {
            return Err("Folder no longer exists.".into());
        }
        todo::excerpt(&dir, &file, line)
    })
    .await
    .unwrap_or_else(|| Err("Could not read the file.".into()))
}

/* --------------------------------------------- the Projects cockpit store */

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct CockpitList {
    dir: String,
    observations: Vec<cockpit::Observation>,
    report: Option<cockpit::Report>,
}

fn cockpit_snapshot() -> CockpitList {
    CockpitList {
        dir: cockpit::dir().map(|d| d.display().to_string()).unwrap_or_default(),
        observations: cockpit::read_all(),
        report: cockpit::read_report(),
    }
}

/// Everything agents have observed about the projects, as it stands now.
#[tauri::command]
async fn cockpit_list() -> CockpitList {
    off_thread(cockpit_snapshot).await.unwrap_or(CockpitList {
        dir: String::new(),
        observations: Vec::new(),
        report: None,
    })
}

/// Follows the cockpit folder and sends `cockpit:changed` to every window
/// whenever an agent writes to it. Started once; later calls are free.
///
/// A burst of writes (temp file, rename, lock) becomes one read: the first
/// event arms a short wait and everything during it rides along.
#[tauri::command]
async fn cockpit_watch(app: AppHandle) -> Result<(), String> {
    use notify::{RecommendedWatcher, RecursiveMode, Watcher};
    use std::sync::OnceLock;
    static WATCHER: OnceLock<Mutex<Option<RecommendedWatcher>>> = OnceLock::new();
    static PENDING: AtomicBool = AtomicBool::new(false);
    off_thread(move || {
        // Agents reach the cockpit through the installed `wint.exe`, which an
        // update of WinT leaves at its old version. Bring it up to date while
        // we are here - Projects opening is the moment the cockpit matters.
        if let Err(error) = cli_registration::refresh(&app) {
            health::record("cockpit", format!("Could not refresh the wint command: {error}"));
        }
        let held = WATCHER.get_or_init(|| Mutex::new(None));
        let mut held = held.lock().map_err(|_| "The cockpit watcher is unavailable.".to_string())?;
        if held.is_some() {
            return Ok(());
        }
        let folder = cockpit::projects_dir()?;
        std::fs::create_dir_all(&folder)
            .map_err(|e| format!("Could not create {}: {e}", folder.display()))?;
        let mut watcher = notify::recommended_watcher(move |result: notify::Result<notify::Event>| {
            if result.is_err() || PENDING.swap(true, Ordering::SeqCst) {
                return;
            }
            let app = app.clone();
            std::thread::spawn(move || {
                std::thread::sleep(Duration::from_millis(200));
                PENDING.store(false, Ordering::SeqCst);
                let _ = app.emit("cockpit:changed", cockpit_snapshot());
            });
        })
        .map_err(|e| e.to_string())?;
        // The whole cockpit folder: the report sits beside `projects`.
        let root = cockpit::dir()?;
        watcher
            .watch(&root, RecursiveMode::Recursive)
            .map_err(|e| format!("The cockpit folder cannot be watched. {e}"))?;
        *held = Some(watcher);
        Ok(())
    })
    .await
    .unwrap_or_else(|| Err("Could not start watching the cockpit folder.".into()))
}

/// The front end's list of projects, written where agents can read it.
#[tauri::command]
async fn cockpit_publish_index(
    roots: Vec<String>,
    projects: Vec<cockpit::IndexEntry>,
) -> Result<(), String> {
    off_thread(move || cockpit::write_index(roots, projects))
        .await
        .unwrap_or_else(|| Err("Could not write the project index.".into()))
}

/// A change made from WinT itself: dismissing a note, clearing a project.
#[tauri::command]
async fn cockpit_update(
    project: String,
    update: serde_json::Value,
) -> Result<cockpit::Observation, String> {
    off_thread(move || cockpit::apply(&project, &update, "You"))
        .await
        .unwrap_or_else(|| Err("Could not update the project.".into()))
}

#[tauri::command]
async fn cockpit_clear(project: String) -> Result<bool, String> {
    off_thread(move || cockpit::clear(&project))
        .await
        .unwrap_or_else(|| Err("Could not clear the project.".into()))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct CockpitConnect {
    dir: String,
    cli_path: String,
    cli_installed: bool,
    cli_on_path: bool,
    claude: cockpit::ClaudeDesktop,
}

fn cockpit_connect_snapshot() -> Result<CockpitConnect, String> {
    let mut cli = cli_registration::status()?;
    // The Store build's `wint` is an app alias, which Claude Desktop cannot be
    // pointed at by path; it gets the private copy (`ensure_copy`) instead.
    if cli.packaged {
        let copy = std::env::var_os("LOCALAPPDATA")
            .map(|local| PathBuf::from(local).join("WinT").join("bin").join("wint.exe"))
            .ok_or("Windows did not provide LOCALAPPDATA.")?;
        cli.installed = copy.is_file() || cli.installed;
        if copy.is_file() {
            cli.path = copy.display().to_string();
        }
    }
    let cli_path = shells::seen_from_outside(Path::new(&cli.path));
    Ok(CockpitConnect {
        dir: cockpit::dir()?.display().to_string(),
        claude: cockpit::claude_status(&cli_path),
        cli_path: cli_path.display().to_string(),
        cli_installed: cli.installed,
        cli_on_path: cli.on_path,
    })
}

/// What the "Connect agents" panel needs to write its snippets.
#[tauri::command]
async fn cockpit_connect_info() -> Result<CockpitConnect, String> {
    off_thread(cockpit_connect_snapshot)
        .await
        .unwrap_or_else(|| Err("Could not read how agents connect.".into()))
}

/// The one-click route: install the `wint` command if it is missing, then
/// add it to Claude Desktop's config.
#[tauri::command]
async fn cockpit_connect_claude(app: AppHandle) -> Result<CockpitConnect, String> {
    off_thread(move || {
        let exe = if shells::is_packaged() {
            cli_registration::ensure_copy(&app)?
        } else {
            if cli_registration::status()?.installed {
                cli_registration::refresh(&app)?;
            } else {
                cli_registration::install(app)?;
            }
            PathBuf::from(cli_registration::status()?.path)
        };
        cockpit::connect_claude(&shells::seen_from_outside(&exe))?;
        cockpit_connect_snapshot()
    })
    .await
    .unwrap_or_else(|| Err("Could not connect Claude Desktop.".into()))
}

#[tauri::command]
async fn port_list() -> Vec<procs::ProcessEntry> {
    off_thread(procs::port_list).await.unwrap_or_default()
}

#[tauri::command]
async fn port_kill(
    pid: u32,
    expected_executable: String,
    expected_process: String,
    tree: bool,
) -> Result<(), String> {
    off_thread(move || {
        if tree {
            procs::kill_tree(pid, &expected_executable, &expected_process)
        } else {
            procs::kill(pid, &expected_executable, &expected_process)
        }
    })
    .await
    .unwrap_or_else(|| Err("Could not terminate the process.".into()))
}

/// The live readings behind the explorer's sparklines. Called every couple of
/// seconds with only the PIDs on screen, so it stays a handful of native calls.
#[tauri::command]
async fn port_sample(pids: Vec<u32>) -> Vec<procs::ProcSample> {
    off_thread(move || procs::sample(pids))
        .await
        .unwrap_or_default()
}

#[tauri::command]
async fn term_close_snapshot(id: String) -> Result<Vec<procs::ProcessIdentity>, String> {
    off_thread(move || {
        let descendants = procs::descendants(term::term_pid(&id)?);
        term::term_close_now(id)?;
        Ok(descendants)
    })
    .await
    .unwrap_or_else(|| Err("Could not close the terminal.".into()))
}

#[tauri::command]
async fn process_survivors(expected: Vec<procs::ProcessIdentity>) -> Vec<procs::ProcessIdentity> {
    off_thread(move || procs::survivors(expected))
        .await
        .unwrap_or_default()
}

/* ------------------------------------------------------------------- dns

Every one of these talks to the network, the process table or a file in
System32, so every one of them is `async` and does its work on a pool
thread. A DNS query that times out must cost the window nothing. */

/// Every record type for one name, from one resolver. `server` is an IP, or
/// empty for whatever Windows is configured to use.
#[tauri::command]
async fn dns_lookup(name: String, server: String, types: Vec<String>) -> dns::Lookup {
    off_thread(move || dns::lookup(&name, &server, &types))
        .await
        // Not a second lookup on this thread after the first one failed.
        .unwrap_or_else(|| dns::Lookup {
            name: String::new(),
            server: String::new(),
            server_label: String::new(),
            ms: 0,
            rcode: String::new(),
            records: Vec::new(),
            error: "The lookup stopped because of an internal error.".into(),
        })
}

/// The same question put to this machine's resolver and to the public ones, so
/// disagreement is visible rather than guessed at.
#[tauri::command]
async fn dns_compare(name: String, rtype: String) -> Vec<dns::ResolverAnswer> {
    off_thread(move || dns::compare(&name, &rtype))
        .await
        .unwrap_or_default()
}

#[tauri::command]
async fn dns_reverse(address: String) -> dns::Lookup {
    off_thread(move || dns::reverse(&address))
        .await
        .unwrap_or_else(|| dns::reverse(""))
}

#[tauri::command]
async fn dns_flush() -> String {
    off_thread(dns::flush_cache)
        .await
        .unwrap_or_else(|| "Could not flush the cache".into())
}

#[tauri::command]
async fn dns_hosts_read() -> dns::HostsFile {
    off_thread(dns::hosts_read)
        .await
        .unwrap_or_else(|| hosts_unread("The hosts file could not be read."))
}

/// Writes the hosts file back, taking a copy first and asking Windows for
/// administrator rights only if the plain write is refused.
#[tauri::command]
async fn dns_hosts_write(request: dns::HostsWrite) -> dns::HostsWriteResult {
    off_thread(move || dns::hosts_write(request))
        .await
        .unwrap_or_else(|| dns::HostsWriteResult {
            ok: false,
            elevated: false,
            backup: String::new(),
            error: "The write did not finish.".into(),
            file: hosts_unread("The hosts file could not be read back."),
        })
}

/// What the hosts tool is given when reading the file failed outright. The
/// read is not tried again here: that would be the same work, inline, on one
/// of the threads every command shares, right after it went wrong.
fn hosts_unread(error: &str) -> dns::HostsFile {
    dns::HostsFile {
        path: String::new(),
        text: String::new(),
        lines: Vec::new(),
        writable: false,
        elevated: false,
        backups: Vec::new(),
        error: error.into(),
    }
}

/// The text of one of the copies this tool took, so a restore can be staged
/// and looked at before it is applied like any other edit.
#[tauri::command]
async fn dns_hosts_backup(id: String) -> Result<String, String> {
    off_thread(move || dns::backup_text(&id))
        .await
        .unwrap_or_else(|| Err("Could not read the backup.".into()))
}

/// The names the scanned projects talk to, so the tool opens on something
/// worth looking up rather than an empty field.
#[tauri::command]
async fn dns_project_domains(paths: Vec<String>, names: Vec<String>) -> Vec<dns::ProjectDomain> {
    off_thread(move || dns::project_domains(paths, names))
        .await
        .unwrap_or_default()
}

/* --------------------------------------------------------- Windows tools */

#[tauri::command]
async fn event_log_query(
    query: windows_tools::EventQuery,
) -> Result<Vec<windows_tools::EventRecord>, String> {
    off_thread(move || windows_tools::event_query(query))
        .await
        .unwrap_or_else(|| Err("The Event Log query did not finish.".into()))
}

#[tauri::command]
async fn registry_list(path: String) -> Result<Vec<windows_tools::RegistryItem>, String> {
    off_thread(move || windows_tools::registry_list(&path))
        .await
        .unwrap_or_else(|| Err("The registry query did not finish.".into()))
}

#[tauri::command]
async fn registry_change(change: windows_tools::RegistryChange) -> windows_tools::ToolResult {
    off_thread(move || windows_tools::registry_change(change))
        .await
        .unwrap_or_default()
}

#[tauri::command]
async fn system_report() -> Result<windows_tools::SystemReport, String> {
    off_thread(windows_tools::system_report)
        .await
        .unwrap_or_else(|| Err("The system scan did not finish.".into()))
}

#[tauri::command]
async fn repair_run(id: String) -> windows_tools::ToolResult {
    off_thread(move || windows_tools::repair_run(&id))
        .await
        .unwrap_or_default()
}

#[tauri::command]
async fn log_tail(path: String, lines: u32) -> Result<windows_tools::LogTail, String> {
    off_thread(move || windows_tools::log_tail(&path, lines))
        .await
        .unwrap_or_else(|| Err("The log read did not finish.".into()))
}

#[tauri::command]
async fn lock_inspect(path: String) -> Result<Vec<windows_tools::LockProcess>, String> {
    off_thread(move || windows_tools::lock_inspect(&path))
        .await
        .unwrap_or_else(|| Err("The lock inspection did not finish.".into()))
}

#[tauri::command]
async fn audio_devices() -> Result<Vec<windows_tools::AudioDevice>, String> {
    off_thread(windows_tools::audio_devices)
        .await
        .unwrap_or_else(|| Err("The audio device scan did not finish.".into()))
}

#[tauri::command]
async fn audio_set_default(id: String) -> windows_tools::ToolResult {
    off_thread(move || windows_tools::audio_set_default(&id))
        .await
        .unwrap_or_default()
}

#[tauri::command]
async fn audio_set_volume(id: String, volume: u32) -> windows_tools::ToolResult {
    off_thread(move || windows_tools::audio_set_volume(&id, volume))
        .await
        .unwrap_or_default()
}

#[tauri::command]
async fn audio_set_muted(id: String, muted: bool) -> windows_tools::ToolResult {
    off_thread(move || windows_tools::audio_set_muted(&id, muted))
        .await
        .unwrap_or_default()
}

#[tauri::command]
async fn audio_test(id: String, flow: String) -> windows_tools::ToolResult {
    off_thread(move || windows_tools::audio_test(&id, &flow))
        .await
        .unwrap_or_default()
}

#[tauri::command]
async fn repair_targets(id: String) -> Result<Vec<windows_tools::RepairTarget>, String> {
    off_thread(move || windows_tools::repair_targets(&id))
        .await
        .unwrap_or_else(|| Err("The device scan did not finish.".into()))
}

#[tauri::command]
async fn repair_target_run(id: String, target: String) -> windows_tools::ToolResult {
    off_thread(move || windows_tools::repair_target_run(&id, &target))
        .await
        .unwrap_or_default()
}

#[tauri::command]
async fn active_window_snapshot() -> Result<windows_tools::ActiveWindow, String> {
    off_thread(windows_tools::active_window)
        .await
        .unwrap_or_else(|| Err("The active-window check did not finish.".into()))
}

/* ----------------------------------------------------------- the clipboard

The history itself is recorded by a Windows clipboard listener that runs from
startup (see `clipboard.rs`); these commands only read and edit what it kept.

*/

#[cfg(windows)]
#[tauri::command]
fn clipboard_recording() -> bool {
    clipboard::recording()
}

#[cfg(windows)]
#[tauri::command]
async fn clipboard_recording_set(on: bool) -> bool {
    off_thread(move || clipboard::set_recording(on))
        .await
        .unwrap_or_else(clipboard::recording)
}

#[cfg(windows)]
#[tauri::command]
async fn clipboard_history() -> Vec<clipboard::Clip> {
    off_thread(clipboard::history).await.unwrap_or_default()
}

#[cfg(windows)]
#[tauri::command]
async fn clipboard_capture() -> Result<Option<clipboard::Clip>, String> {
    off_thread(clipboard::capture)
        .await
        .unwrap_or_else(|| Err("The clipboard could not be read.".into()))
}

#[cfg(windows)]
#[tauri::command]
async fn clipboard_pin(id: String, pinned: bool) -> Vec<clipboard::Clip> {
    off_thread(move || clipboard::set_pinned(&id, pinned))
        .await
        .unwrap_or_default()
}

#[cfg(windows)]
#[tauri::command]
async fn clipboard_forget(id: String) -> Vec<clipboard::Clip> {
    off_thread(move || clipboard::forget(&id))
        .await
        .unwrap_or_default()
}

#[cfg(windows)]
#[tauri::command]
async fn clipboard_clear() -> Vec<clipboard::Clip> {
    off_thread(clipboard::clear).await.unwrap_or_default()
}

/// The hold lives in the backend, not in the tool that started it: the tool
/// window can close, or the tool can be swapped for another, and the machine
/// stays awake until the timer runs out or somebody releases it.
///
/// Like the schedule, this waits on the keep-awake worker, so it waits on a
/// pool thread.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
async fn keep_awake_set(
    system: bool,
    display: bool,
    away_mode: bool,
    minutes: Option<u64>,
    nudge: Option<bool>,
    nudge_seconds: Option<u64>,
    reason: Option<String>,
) -> Result<windows_tools::KeepAwakeResult, String> {
    off_thread(move || {
        windows_tools::keep_awake_set(
            system,
            display,
            away_mode,
            minutes.unwrap_or(0),
            nudge.unwrap_or(false),
            nudge_seconds.unwrap_or(120),
            reason.unwrap_or_default(),
        )
    })
    .await
    .unwrap_or_else(|| Err("The keep-awake hold did not finish.".into()))
}

/// Async, so it never runs on the drawing thread: the first call reads the
/// saved schedule and starts the keep-awake worker.
#[tauri::command]
async fn keep_awake_status() -> windows_tools::KeepAwakeResult {
    off_thread(windows_tools::keep_awake_status)
        .await
        .unwrap_or_default()
}

/// The hours to hold the machine awake, from the tool or from settings. Both
/// read and write the same one, because there is only one.
///
/// Waits for the keep-awake worker to store it, and that worker may be in the
/// middle of its own tick, so the wait is on a pool thread.
#[tauri::command]
async fn keep_awake_schedule_set(
    schedule: windows_tools::KeepAwakeSchedule,
) -> Result<windows_tools::KeepAwakeResult, String> {
    off_thread(move || windows_tools::keep_awake_schedule_set(schedule))
        .await
        .unwrap_or_else(|| Err("Saving the keep-awake hours did not finish.".into()))
}

/* ------------------------------------------------------------- the network

Every one of these drives `pktmon`, which means spawning a process and, for
the capture itself, reading a pipe for as long as it runs. That reading has
a thread of its own inside `network`; the commands here only ever start,
stop or ask, and none of them holds the window. */

/// Whether pktmon is here, and whether it will talk to us. Asked when the tool
/// is opened, so the page can explain itself before offering a button that was
/// never going to work.
#[tauri::command]
async fn net_capability() -> network::Capability {
    off_thread(network::capability).await.unwrap_or_default()
}

#[tauri::command]
async fn net_components() -> Result<Vec<network::Component>, String> {
    off_thread(network::components)
        .await
        .unwrap_or_else(|| Err("The component list did not finish.".into()))
}

/// Starts a capture. Returns once pktmon is up; the frames themselves arrive
/// as `net:frames` events.
#[tauri::command]
async fn net_start(
    app: AppHandle,
    options: network::StartOptions,
) -> Result<network::Started, String> {
    off_thread(move || network::start(app, options))
        .await
        .unwrap_or_else(|| Err("The capture did not start.".into()))
}

#[tauri::command]
async fn net_stop() -> Result<String, String> {
    off_thread(network::stop)
        .await
        .unwrap_or_else(|| Err("The capture did not stop cleanly.".into()))
}

#[tauri::command]
async fn net_clear() {
    off_thread(network::clear).await;
}

/// The frames already in the ring, for a tool opened onto a capture that was
/// running before anybody looked at it.
#[tauri::command]
async fn net_backlog(limit: usize) -> Vec<network::Frame> {
    off_thread(move || network::backlog(limit))
        .await
        .unwrap_or_default()
}

#[tauri::command]
async fn net_rate() -> network::Rate {
    off_thread(network::rate).await.unwrap_or_default()
}

/// Writes the ring out as pcapng. An empty `path` puts it under the captures
/// folder under a stamped name.
#[tauri::command]
async fn net_export(path: String) -> Result<network::Exported, String> {
    off_thread(move || network::export(Some(path)))
        .await
        .unwrap_or_else(|| Err("The export did not finish.".into()))
}

#[tauri::command]
async fn chkdsk_volumes() -> Result<chkdsk::Survey, String> {
    off_thread(chkdsk::survey)
        .await
        .unwrap_or_else(|| Err("Reading the drive list did not finish.".into()))
}

#[tauri::command]
fn chkdsk_start(app: AppHandle, options: chkdsk::Options) -> Result<u64, String> {
    chkdsk::start(app, options)
}

#[tauri::command]
fn chkdsk_cancel() {
    chkdsk::cancel();
}

#[tauri::command]
fn path_ping_start(app: AppHandle, options: path_ping::Options) -> Result<u64, String> {
    path_ping::start(app, options)
}

#[tauri::command]
fn path_ping_cancel() {
    path_ping::cancel();
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // An elevated WinT started to be one administrator terminal. It must not
    // register as the single instance: it would hand its arguments to the
    // WinT already running - unelevated - and exit, which is the one thing it
    // exists not to do. See `term::admin_request`.
    let argv = std::env::args().collect::<Vec<_>>();
    // A WinT started only to write memory dumps of a frozen one: it does that
    // and nothing else - no window, no single-instance lock, no tray.
    if let Some(code) = freeze_probe::helper(&argv) {
        std::process::exit(code);
    }
    // A WinT started to replace one that crashed waits for that one to be
    // gone before anything below asks for the single-instance lock.
    recovery::before_start(&argv);
    let admin = term::admin_request(&argv);
    let is_admin = admin.is_some();
    // A WinT started by WinT to draw the docked rail and nothing else (see
    // `rail.rs`). Like the administrator terminal it must not take the
    // single-instance lock: it would hand itself to the WinT that started it
    // and exit.
    let is_rail = !is_admin && rail::requested(&argv);
    if is_rail {
        rail::enter();
    }
    // Windows opens a link by starting a whole new WinT with the URL on its
    // command line; that copy hands the URL to the WinT already running and
    // exits. In a debug build it is a console program with no console to
    // share, so Windows gives it one - and that is the black box that flashes
    // up next to the chooser. It is let go for the same reason as the
    // elevated case below: this copy is never going to print anything, it is
    // going to forward one URL and die.
    let carries_url = argv
        .iter()
        .skip(1)
        .any(|arg| arg.starts_with("http://") || arg.starts_with("https://"));
    // A debug build is a console program (see main.rs), and started through
    // `runas` it has no `npm run dev` console to share, so Windows gives it an
    // empty one of its own. The terminal is the window; that console is
    // nothing, so it is let go. A release build never had one.
    #[cfg(windows)]
    if is_admin || carries_url || is_rail {
        unsafe {
            let _ = windows::Win32::System::Console::FreeConsole();
        }
    }
    // This copy was started by the app the link was clicked in, so it holds
    // the right to take the foreground. It is about to hand the link over and
    // exit, so it passes that right on, and the WinT already running can put
    // the chooser in front without attaching to that app's input queue (see
    // `tool_window::foreground_chooser_window`).
    #[cfg(windows)]
    if carries_url && !is_admin {
        unsafe {
            let _ = windows::Win32::UI::WindowsAndMessaging::AllowSetForegroundWindow(
                windows::Win32::UI::WindowsAndMessaging::ASFW_ANY,
            );
        }
    }
    let builder = tauri::Builder::default()
        .manage(PendingTool::default())
        .manage(PendingTorrents::default())
        .manage(browser_rules::PendingUrls::default())
        .manage(SearchGlobalShortcut::default())
        .manage(ClipboardGlobalShortcut::default());
    // One WinT per session (see `single_instance.rs`). The administrator
    // terminal and the rail are WinTs started by WinT, and stay out of it.
    #[cfg(windows)]
    if admin.is_none() && !is_rail && !single_instance::claim(&argv) {
        std::process::exit(0);
    }
    let builder = builder
        // Every webview, whichever module builds it, gets its renderer
        // watched and is reloaded when that renderer dies.
        .plugin(recovery::plugin())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, shortcut, event| {
                    use tauri_plugin_global_shortcut::ShortcutState;
                    if event.state != ShortcutState::Pressed {
                        return;
                    }
                    let search_id = app
                        .state::<SearchGlobalShortcut>()
                        .0
                        .lock()
                        .ok()
                        .and_then(|value| *value);
                    if search_id == Some(shortcut.id) {
                        tool_window::focus_search_from_global(app);
                        return;
                    }
                    let clipboard_id = app
                        .state::<ClipboardGlobalShortcut>()
                        .0
                        .lock()
                        .ok()
                        .and_then(|value| *value);
                    if clipboard_id == Some(shortcut.id) {
                        tool_window::focus_clipboard_from_global(app);
                        return;
                    }
                    #[cfg(windows)]
                    screenshot::handle_hotkey(app, shortcut.id);
                })
                .build(),
        )
        .plugin(tauri_plugin_opener::init())
        .setup(move |app| {
            use tauri::menu::{Menu, MenuItem};
            use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};

            // Before anything else can go wrong: the panic hook and the log
            // this run writes to, then the watchdog on the thread that draws
            // the window.
            health::start(&app.package_info().version.to_string());
            faults::start(app.handle().clone());
            health::watch(app.handle().clone());
            // And the way back up: a relaunch from a fatal panic, and Windows
            // asked to restart WinT after a crash it did not see coming. The
            // one-shot administrator terminal is meant to end, so it is not
            // brought back.
            if admin.is_none() && !is_rail {
                recovery::start();
            }

            // The rail: its own window and its line to WinT, and nothing else.
            // WinT puts the taskbar and Focus mode right at its own start; the
            // rail doing it too would undo what WinT had just asked of it.
            #[cfg(windows)]
            if is_rail {
                if let Some(main) = app.get_webview_window("main") {
                    let _ = main.destroy();
                }
                appbar::restore_geometry();
                rail::serve(app.handle().clone())?;
                return Ok(());
            }

            // A run that hid the taskbar and then died without undocking left
            // it hidden. Put it back before anything else can dock again.
            #[cfg(windows)]
            std::thread::spawn(appbar::recover_taskbar);
            // Windows Focus mode hid before a crash come back; start remembering windows for its list.
            #[cfg(windows)]
            std::thread::spawn(focus_mode::recover);

            // One terminal and nothing else: no main window, no tray, no
            // clipboard watcher, no `wt` queue. Closing the terminal ends this
            // process, so one prompt buys exactly one window and no elevated
            // WinT lingers out of sight.
            if let Some(request) = &admin {
                if let Some(main) = app.get_webview_window("main") {
                    let _ = main.destroy();
                }
                term::open_admin_window(app.handle(), request)?;
                return Ok(());
            }

            // Where the main window was left, before anything can see it. The
            // window is built hidden (see `visible` in tauri.conf.json) exactly
            // so this can happen without it appearing centred and then jumping.
            // The read is on this thread on purpose: it is one small file, and
            // nothing may be drawn until the answer is in.
            let main_placement = app.get_window("main").map(|window| {
                let placement = window_geometry::fit(
                    app.handle(),
                    window_geometry::load(app.handle(), window_geometry::MAIN),
                    window_geometry::Defaults {
                        width: 1400.0,
                        height: 900.0,
                        min_width: 900.0,
                        min_height: 600.0,
                    },
                    // WinT bringing itself back is the one case where a window
                    // left minimized comes back minimized. Every other window
                    // is opened because somebody clicked something, and a click
                    // that produces no visible window looks like a broken click.
                    true,
                );
                window_geometry::apply(&window, &placement);
                placement
            });

            let args: Vec<String> = std::env::args().collect();
            start_wt_request_queue(app.handle().clone());
            clipboard::start(app.handle().clone());
            #[cfg(windows)]
            {
                rail::start_listening(app.handle());
                appbar::dock_at_start(app.handle().clone());
            }
            // Starts the keep-awake worker so a saved schedule opens its own
            // window from the moment WinT is up, whether or not anybody opens
            // the tool that wrote it.
            windows_tools::keep_awake_status();
            // A stall watch left on keeps watching from the moment WinT is up.
            stall_watch::resume(app.handle().clone());
            // So does a tracker: the sampler is the backend’s, not a window’s.
            time_tracker::resume(app.handle().clone());
            // The torrent engine is a child process, and this only hands the
            // supervisor a handle to talk to the windows with. Nothing is
            // spawned until the tool asks, so an install that never touches
            // torrents never pays for one.
            torrent::init(app.handle().clone());
            torrent_pace::init(app.handle());
            // Started by the shell to open a torrent: the tool is queued the
            // same way `--open-tool=` is, so the window comes up on Torrents
            // with the file already waiting for it.
            // Started by the shell to open a link, because WinT is the
            // browser. Nothing is queued for a tool: the link goes to the
            // browser its rule names, or to the chooser if it has none.
            let opened_link = route_urls(app.handle(), url_args(&args));
            let opened_torrents = queue_torrents(app.handle(), torrent_args(&args));
            if let Some(id) =
                tool_arg(&args).or_else(|| opened_torrents.then(|| "torrents".to_string()))
            {
                if let Ok(mut pending) = app.state::<PendingTool>().0.lock() {
                    *pending = Some(id);
                }
            }

            let open = MenuItem::with_id(app, "tray-open", "Open WinT", true, None::<&str>)?;
            let restart =
                MenuItem::with_id(app, "tray-restart", "Restart WinT", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "tray-quit", "Quit", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&open, &restart, &quit])?;
            let mut tray = TrayIconBuilder::with_id("wint-tray")
                .tooltip("WinT")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| {
                    let id = event.id().as_ref();
                    if id == "tray-open" {
                        show_main_window(app);
                    } else if id == "tray-restart" {
                        recovery::restart(app);
                    } else if id == "tray-quit" {
                        // Follow the normal close path so terminal and network
                        // sessions are cleaned up before the process exits.
                        if let Some(window) = app.get_webview_window("main") {
                            let _ = window.destroy();
                        }
                        app.exit(0);
                    } else if let Some(tool_id) = id.strip_prefix("tray-tool:") {
                        show_main_window(app);
                        let _ = app.emit("tray:open-tool", tool_id);
                    }
                })
                .on_tray_icon_event(|tray, event| {
                    if matches!(
                        event,
                        TrayIconEvent::Click {
                            button: MouseButton::Left,
                            button_state: MouseButtonState::Up,
                            ..
                        }
                    ) {
                        show_main_window(tray.app_handle());
                    }
                });
            if let Some(icon) = app.default_window_icon() {
                tray = tray.icon(icon.clone());
            }
            let tray = tray.build(app)?;
            // Started by Windows at sign-in: WinT shows itself the way the
            // user picked when they turned it on (the notification area when
            // nothing was picked).
            let start = if opened_link {
                // This WinT exists only because somebody clicked a link. The
                // window they wanted is the browser's, not this one's, so WinT
                // stays in the notification area it would otherwise live in.
                autostart::Mode::Tray
            } else if autostart::launched_at_startup(&args) {
                app.path()
                    .app_data_dir()
                    .map(|dir| autostart::mode(&dir))
                    .unwrap_or_default()
            } else {
                autostart::Mode::Normal
            };
            // The window is built hidden, so every branch that is not the tray
            // has to show it. A window that is only minimized was never shown,
            // and Windows gives it no taskbar button to bring it back from.
            match start {
                autostart::Mode::Tray => minimize_to_tray(app.handle().clone()),
                autostart::Mode::Minimized => {
                    tray.set_visible(false)?;
                    if let Some(window) = app.get_window("main") {
                        let _ = window.show();
                        let _ = window.minimize();
                    }
                }
                autostart::Mode::Normal => {
                    tray.set_visible(false)?;
                    if let Some(window) = app.get_window("main") {
                        let _ = window.show();
                        // Left minimized last time, so that is how it comes back.
                        // How WinT starts at sign-in is the user's own setting
                        // above, and that outranks whatever the last run did.
                        if main_placement.is_some_and(|placement| placement.minimized) {
                            let _ = window.minimize();
                        }
                    }
                }
            }
            // Only from here is what the main window reports worth writing down.
            // Until now every move and resize is WinT placing the window itself,
            // and saving those would write the defaults back over what was saved.
            MAIN_GEOMETRY_READY.store(true, Ordering::Relaxed);
            // Command lines other copies handed over while this one was
            // starting, and every one from now on.
            #[cfg(windows)]
            single_instance::attach(app.handle().clone());
            Ok(())
        });

    #[cfg(windows)]
    let builder = builder
        .invoke_handler(tauri::generate_handler![
            scan,
            screenshot::screenshot_global_bindings_set,
            screenshot::screenshot_bindings,
            screenshot::screenshot_magnifier_set,
            screenshot::screenshot_start,
            screenshot::screenshot_image,
            screenshot::screenshot_copy,
            screenshot::screenshot_save,
            screenshot::screenshot_reveal,
            screenshot::screenshot_binding_request,
            screenshot::screenshot_recording,
            screenshot::screenshot_open_print_screen_setting,
            minimize_to_tray,
            tray_set_recent_tools,
            take_startup_tool,
            wt_report,
            cli_status,
            autostart_status,
            autostart_set,
            autostart_status,
            autostart_set,
            cli_install,
            cli_uninstall,
            cli_open_alias_settings,
            cli_admin_terminal,
            assistant_status,
            assistant_cloud_status,
            assistant_cloud_configure,
            assistant_cloud_remove,
            assistant_cloud_verify,
            assistant_pull,
            assistant_pull_cancel,
            assistant_model_delete,
            assistant_chat,
            assistant_chat_cancel,
            ai_models,
            ai_model_select,
            ai_model_enabled,
            ai_agent_verify,
            ai_agent_signin,
            app_version,
            app_recovered,
            faults::faults_pending,
            faults::fault_claim,
            fault_report,
            feedback_submit,
            feedback_configured,
            project_run_command,
            app_is_official_build,
            app_build_checksum,
            explorer_roots,
            explorer_list,
            explorer_watch,
            explorer_bookmarks,
            explorer_bookmarks_set,
            explorer_last_path,
            explorer_last_path_set,
            explorer_layout,
            explorer_layout_set,
            explorer_thumbnail,
            explorer_text_preview,
            explorer_delete,
            explorer_delete_start,
            explorer_delete_cancel,
            explorer_delete_elevated,
            explorer_materialize,
            explorer_rename,
            explorer_rename_many,
            explorer_new_folder,
            explorer_transfer,
            explorer_drag_out,
            explorer_clipboard_set,
            clipboard_copy_text,
            explorer_clipboard_get,
            explorer_search,
            explorer_search_cancel,
            disk_space_drives,
            disk_space_scan,
            disk_space_scan_start,
            disk_space_scan_cancel,
            disk_space_scan_status,
            disk_space_cache_get,
            disk_space_cache_put,
            disk_space_cache_forget,
            disk_space_last,
            disk_space_now,
            analytics_page_view,
            scan_cancel,
            default_root,
            pick_folder,
            save_text_file,
            open_in,
            git_diff,
            git_pull,
            git::git_workspace,
            git::git_workspace_stamp,
            git::git_file_diff,
            git::git_action,
            todos,
            todo_excerpt,
            cockpit_list,
            cockpit_watch,
            cockpit_publish_index,
            cockpit_update,
            cockpit_clear,
            cockpit_connect_info,
            cockpit_connect_claude,
            port_list,
            port_kill,
            port_sample,
            term_close_snapshot,
            term::term_command_history,
            term::term_prune_history,
            process_survivors,
            term::term_shell_availability,
            shell_downloads,
            shell_download_start,
            shell_download_cancel,
            shell_download_remove,
            term::term_open,
            term::term_attach,
            term::term_serving,
            workspace::workspace_open,
            claude::claude_status,
            claude::claude_send,
            claude::claude_cancel,
            claude::claude_install,
            claude::claude_terminal_command,
            claude::claude_sessions,
            claude::claude_transcript,
            copilot::copilot_status,
            copilot::copilot_send,
            copilot::copilot_cancel,
            copilot::copilot_install,
            copilot::copilot_terminal_command,
            copilot::copilot_sessions,
            copilot::copilot_transcript,
            codex::codex_status,
            codex::codex_send,
            codex::codex_cancel,
            codex::codex_install,
            codex::codex_terminal_command,
            codex::codex_sessions,
            codex::codex_transcript,
            cursor::cursor_status,
            cursor::cursor_send,
            cursor::cursor_cancel,
            cursor::cursor_install,
            cursor::cursor_terminal_command,
            cursor::cursor_sessions,
            cursor::cursor_transcript,
            gemini::gemini_status,
            gemini::gemini_send,
            gemini::gemini_cancel,
            gemini::gemini_install,
            gemini::gemini_terminal_command,
            gemini::gemini_sessions,
            gemini::gemini_transcript,
            stall_watch::stall_watch_status,
            stall_watch::stall_watch_set,
            stall_watch::stall_watch_mark,
            stall_watch::stall_watch_clear,
            stall_watch::stall_watch_events,
            pick_torrent_files,
            torrent::torrent_status,
            torrent::torrent_start,
            torrent::torrent_stop,
            torrent::torrent_autostart_set,
            torrent::torrent_restart,
            torrent::torrent_recheck,
            torrent::torrent_add,
            torrent::torrent_action,
            torrent::torrent_only_files,
            torrent::torrent_move_start,
            torrent::torrent_move_preview,
            torrent::torrent_move_cancel,
            torrent::torrent_move_status,
            torrent::torrent_details,
            torrent::torrent_peers,
            window_geometry::window_remember_geometry,
            notepad::notepad_default_folder,
            notepad::notepad_list,
            notepad::notepad_read,
            notepad::notepad_read_part,
            notepad::notepad_save,
            notepad::notepad_rename,
            notepad::notepad_delete,
            notepad::notepad_pick,
            ui_state::ui_state_get,
            ui_state::ui_state_set,
            torrent::torrent_marks,
            torrent::torrent_marks_save,
            torrent::torrent_paths,
            torrent::torrent_file_path,
            torrent::torrent_settings,
            torrent::torrent_history,
            torrent_pace::torrent_pace,
            torrent_pace::torrent_pace_set,
            torrent_pace::torrent_pace_measure,
            netmeter::net_throughput,
            netmeter::net_throughput_reset,
            netmeter::net_speed_test,
            net_usage::net_app_usage,
            net_usage::net_app_usage_reset,
            net_usage::net_app_usage_measure,
            net_usage::net_app_usage_measure_stop,
            take_pending_torrents,
            open_tool_window,
            browser_assoc::browser_assoc_status,
            browser_assoc::browser_assoc_register,
            browser_assoc::browser_assoc_unregister,
            browser_assoc::browser_assoc_choose_default,
            browser_assoc::browser_assoc_should_ask,
            browser_assoc::browser_assoc_mark_asked,
            browser_rules::browser_list,
            browser_rules::browser_list_all,
            browser_rules::browser_icons,
            browser_rules::browser_rules_load,
            browser_rules::browser_rules_save,
            browser_rules::browser_rules_test,
            browser_rules::browser_pending_urls,
            browser_rules::browser_open_url,
            browser_tabs::browser_open_tabs,
            tool_window::browser_ask_hide,
            torrent_assoc::torrent_assoc_status,
            torrent_assoc::torrent_assoc_register,
            torrent_assoc::torrent_assoc_unregister,
            torrent_assoc::torrent_assoc_choose_default,
            torrent_assoc::torrent_assoc_should_ask,
            torrent_assoc::torrent_assoc_mark_asked,
            time_tracker::time_tracker_status,
            time_tracker::time_tracker_sessions,
            time_tracker::time_tracker_set,
            time_tracker::time_tracker_clear,
            security_audit::audit_agents,
            security_audit::audit_begin,
            security_audit::audit_turn,
            security_audit::audit_save,
            security_audit::audit_history,
            security_audit::audit_load,
            security_audit::audit_delete,
            security_audit::audit_cancel,
            security_audit::audit_end,
            security_audit::audit_repair,
            security_audit::audit_sign_in,
            security_audit::audit_repo_preflight,
            workspace::workspace_browser_show,
            workspace::workspace_browser_hide,
            workspace::workspace_browser_navigate,
            workspace::workspace_browser_reload,
            workspace::workspace_browser_back,
            workspace::workspace_browser_forward,
            workspace::workspace_browser_close,
            workspace::workspace_teardown,
            workspace::workspace_list_dir,
            workspace::workspace_read_file,
            workspace::workspace_write_file,
            workspace::workspace_read_image,
            workspace::workspace_attach_path,
            workspace::workspace_attach_bytes,
            workspace::workspace_attach_text,
            term::term_write,
            term::term_resize,
            term::term_close,
            term::term_list,
            term::term_popout,
            term::sidebar_open_terminal,
            term::term_open_admin,
            term::term_drag_preview,
            term::term_dock,
            tool_window::tool_popout,
            tool_window::tool_focus,
            tool_window::tool_drag_preview,
            tool_window::tool_dock,
            tool_window::tool_embedded_show,
            tool_window::tool_embedded_warm,
            tool_window::tool_embedded_hide,
            tool_window::tool_embedded_destroy,
            tool_window::tools_set_language,
            tool_window::tool_bridge_state_put,
            tool_window::tool_bridge_state_take,
            appbar::sidebar_state,
            focus_mode::focus_mode_toggle,
            focus_mode::focus_mode_state,
            focus_mode::focus_mode_windows,
            focus_mode::focus_mode_settings,
            focus_mode::focus_mode_settings_set,
            focus_mode::focus_mode_icon,
            focus_mode::focus_mode_show,
            appbar::sidebar_open,
            appbar::sidebar_configure,
            appbar::sidebar_resize_preview,
            appbar::sidebar_close,
            appbar::sidebar_windows,
            appbar::sidebar_activate,
            appbar::sidebar_window_icon,
            appbar::sidebar_window_menu,
            appbar::sidebar_launch_new,
            appbar::sidebar_window_command,
            appbar::sidebar_window_recent,
            appbar::sidebar_start_menu,
            appbar::sidebar_hidden_icons,
            appbar::sidebar_suggestions,
            appbar::sidebar_suggest_icon,
            appbar::sidebar_suggest_launch,
            appbar::sidebar_network,
            appbar::sidebar_wifi_networks,
            appbar::sidebar_wifi_connect,
            appbar::sidebar_wifi_disconnect,
            appbar::sidebar_wifi_picker,
            appbar::sidebar_connections,
            appbar::sidebar_tray_apps,
            appbar::sidebar_volume,
            appbar::sidebar_set_volume,
            appbar::sidebar_set_muted,
            appbar::sidebar_battery,
            appbar::sidebar_layouts,
            appbar::sidebar_set_layout,
            appbar::sidebar_open_settings,
            media_control::media_state,
            media_control::media_command,
            media_control::media_focus,
            media_control::media_audio_streams,
            media_control::media_audio_mute,
            media_control::audio_apps,
            media_control::audio_levels,
            health_report,
            health_reveal,
            troubleshoot_collect,
            health_note,
            page_pulse,
            ui_error,
            startup_entries,
            startup_set_enabled,
            startup_tray_icons,
            startup_icon,
            installed_apps,
            installed_app_icons,
            installed_app_launch,
            startup_reveal,
            startup_close,
            startup_force_close,
            startup_uninstall,
            appbar::sidebar_reveal,
            appbar::sidebar_settings,
            appbar::sidebar_settings_set,
            rail::rail_forward,
            tool_window::feedback_show,
            tool_window::feedback_hide,
            tool_window::search_show,
            tool_window::search_hide,
            tool_window::search_prepare,
            tool_window::changelog_show,
            tool_window::changelog_hide,
            tool_window::maturity_show,
            tool_window::maturity_hide,
            tool_window::calendar_show,
            tool_window::calendar_hide,
            tool_window::calendar_visible,
            search_global_binding_set,
            clipboard_global_binding_set,
            tool_window::clipboard_picker_prepare,
            tool_window::clipboard_picker_show,
            tool_window::clipboard_picker_hide,
            tool_window::clipboard_picker_paste,
            dns_lookup,
            dns_compare,
            dns_reverse,
            dns_flush,
            dns_hosts_read,
            dns_hosts_write,
            dns_hosts_backup,
            dns_project_domains,
            net_capability,
            net_components,
            net_start,
            net_stop,
            net_clear,
            net_backlog,
            net_rate,
            net_export,
            path_ping_start,
            path_ping_cancel,
            chkdsk_volumes,
            chkdsk_start,
            chkdsk_cancel,
            event_log_query,
            registry_list,
            registry_change,
            system_report,
            repair_run,
            log_tail,
            lock_inspect,
            audio_devices,
            audio_set_default,
            audio_set_volume,
            audio_set_muted,
            audio_test,
            repair_targets,
            repair_target_run,
            active_window_snapshot,
            keep_awake_set,
            keep_awake_status,
            keep_awake_schedule_set,
            clipboard_history,
            clipboard_capture,
            clipboard_pin,
            clipboard_forget,
            clipboard_clear,
            clipboard_recording,
            clipboard_recording_set,
            github::github_status,
            github::github_api
        ])
        .on_window_event(move |window, event| {
            // The rail's process is its window: when that goes, so does it.
            // Its `main` was destroyed on purpose at startup and says nothing.
            #[cfg(windows)]
            if is_rail {
                if window.label() == appbar::SIDEBAR_LABEL
                    && matches!(event, tauri::WindowEvent::Destroyed)
                {
                    rail::closed(window.app_handle());
                }
                return;
            }
            // What the main window is left in. Tool, workspace and terminal
            // windows report their own from the page that owns them; the main
            // window has no such page to trust, and this catches a minimize,
            // which no page is told about.
            if window.label() == "main"
                && MAIN_GEOMETRY_READY.load(Ordering::Relaxed)
                && matches!(
                    event,
                    tauri::WindowEvent::Moved(_)
                        | tauri::WindowEvent::Resized(_)
                        | tauri::WindowEvent::CloseRequested { .. }
                )
            {
                let app = window.app_handle();
                let previous = window_geometry::load(app, window_geometry::MAIN);
                let now = window_geometry::capture(window, previous);
                window_geometry::remember(app, window_geometry::MAIN, now);
                // On the way out there is no settling left to wait for.
                if matches!(event, tauri::WindowEvent::CloseRequested { .. }) {
                    window_geometry::flush_bounded(app, std::time::Duration::from_millis(300));
                }
            }
            #[cfg(windows)]
            if matches!(event, tauri::WindowEvent::Focused(true)) {
                focus_page_after_activation(window);
            }
            if !matches!(event, tauri::WindowEvent::Destroyed) {
                return;
            }
            // An administrator terminal is the whole app, so it closing is the
            // app closing - the elevated process must not outlive its window.
            // Its `main` was destroyed on purpose at startup and says nothing.
            if is_admin {
                if window.label() == "term-admin" {
                    term::shutdown();
                    window.app_handle().exit(0);
                }
                return;
            }
            // The main window going away means the app is going away, so every
            // shell goes with it — a popped-out terminal must never outlive it.
            if window.label() == "main" {
                // Leaving on purpose: nothing from here on is a crash to come
                // back from.
                recovery::disarm();
                // Destroy bypasses each pop-out's close-to-dock handler; there
                // is no main window left to receive that handoff.
                for (label, child) in window.app_handle().webview_windows() {
                    if label.starts_with("term-") {
                        let _ = child.destroy();
                    }
                }
                tool_window::destroy_all(window.app_handle());
                // Whatever any window was still settling into when the app was
                // told to go. Every other shutdown chore below is about things
                // that must not outlive WinT; this is the one about something
                // that must.
                window_geometry::flush_bounded(window.app_handle(), std::time::Duration::from_millis(500));
                // The sidebar is a shell appbar: leaving it registered would keep
                // the work area shrunk, and the taskbar auto-hidden, after the
                // process is gone.
                #[cfg(windows)]
                appbar::teardown();
                // Nothing Focus mode hid may outlive WinT.
                #[cfg(windows)]
                focus_mode::teardown();
                // Ending shells, stopping a capture and writing the tracker
                // down are waits on other processes and on the disk, and this
                // is the drawing thread: a terminal whose writer was stuck in
                // a full pipe used to hold the exit for good, with a window
                // that would neither answer nor close. They run on a thread
                // of their own and get a few seconds; what has not finished
                // by then is left behind rather than the user kept waiting.
                // Side by side, each on its own thread, so one that is stuck
                // costs only itself and never the others their turn.
                let deadline = std::time::Instant::now() + std::time::Duration::from_secs(3);
                // The tracker flushes on a timer while it samples; whatever the
                // last flush missed is written down here.
                let tracker = start_chore(time_tracker::shutdown);
                let shells = start_chore(term::shutdown);
                // A pktmon session outliving the window would go on filtering
                // this machine's traffic with nothing left to show for it.
                let capture = start_chore(network::shutdown);
                for (name, chore) in [("time tracker", tracker), ("terminals", shells), ("packet capture", capture)] {
                    finish_chore(name, chore, deadline);
                }
                // Closing the window is closing the app. The hidden Search and
                // Clipboard windows would otherwise hold the event loop open,
                // leaving a process with no way back to a window: the tray icon
                // is hidden, and everything that reopens the app goes through
                // `show_main_window`, which has no "main" left to find.
                window.app_handle().exit(0);
            }
        });

    #[cfg(not(windows))]
    let builder = builder.invoke_handler(tauri::generate_handler![
        scan,
        minimize_to_tray,
        tray_set_recent_tools,
        take_startup_tool,
        wt_report,
        cli_status,
        autostart_status,
        autostart_set,
        cli_install,
        cli_uninstall,
        cli_open_alias_settings,
        cli_admin_terminal,
        assistant_status,
        assistant_cloud_status,
        assistant_cloud_configure,
        assistant_cloud_remove,
        assistant_cloud_verify,
        assistant_pull,
        assistant_pull_cancel,
        assistant_model_delete,
        assistant_chat,
        assistant_chat_cancel,
        ai_models,
        ai_model_select,
        ai_model_enabled,
        ai_agent_verify,
        ai_agent_signin,
        app_version,
        app_recovered,
        faults::faults_pending,
        faults::fault_claim,
        fault_report,
        feedback_submit,
        feedback_configured,
        project_run_command,
        app_is_official_build,
        app_build_checksum,
        explorer_roots,
        explorer_list,
        explorer_watch,
        explorer_bookmarks,
        explorer_bookmarks_set,
        explorer_last_path,
        explorer_last_path_set,
        explorer_layout,
        explorer_layout_set,
        explorer_thumbnail,
        explorer_text_preview,
        explorer_delete,
        explorer_delete_start,
        explorer_delete_cancel,
        explorer_delete_elevated,
        explorer_materialize,
        explorer_rename,
        explorer_rename_many,
        explorer_new_folder,
        explorer_transfer,
        explorer_drag_out,
        explorer_clipboard_set,
        explorer_clipboard_get,
        explorer_search,
        explorer_search_cancel,
        disk_space_drives,
        disk_space_scan,
        disk_space_scan_start,
        disk_space_scan_cancel,
        analytics_page_view,
        scan_cancel,
        default_root,
        pick_folder,
        save_text_file,
        open_in,
        git_diff,
        git_pull,
        git::git_workspace,
        git::git_workspace_stamp,
        git::git_file_diff,
        git::git_action,
        todos,
        todo_excerpt,
        cockpit_list,
        cockpit_watch,
        cockpit_publish_index,
        cockpit_update,
        cockpit_clear,
        cockpit_connect_info,
        cockpit_connect_claude,
        notepad::notepad_default_folder,
        notepad::notepad_list,
        notepad::notepad_read,
        notepad::notepad_read_part,
        notepad::notepad_save,
        notepad::notepad_rename,
        notepad::notepad_delete,
        notepad::notepad_pick,
        dns_lookup,
        dns_compare,
        dns_reverse,
        dns_flush,
        dns_hosts_read,
        dns_hosts_write,
        dns_hosts_backup,
        dns_project_domains,
        net_capability,
        net_components,
        net_start,
        net_stop,
        net_clear,
        net_backlog,
        net_rate,
        net_export,
        path_ping_start,
        path_ping_cancel,
        chkdsk_volumes,
        chkdsk_start,
        chkdsk_cancel,
        event_log_query,
        registry_list,
        registry_change,
        system_report,
        repair_run,
        log_tail,
        lock_inspect,
        github::github_status,
        github::github_api,
        audio_devices,
        audio_set_default,
        audio_set_volume,
        audio_set_muted,
        audio_test,
        repair_targets,
        repair_target_run,
        tool_window::tool_popout,
        tool_window::tool_focus,
        tool_window::tool_drag_preview,
        tool_window::tool_dock,
        tool_window::tool_embedded_show,
        tool_window::tool_embedded_warm,
        tool_window::tool_embedded_hide,
        tool_window::tool_embedded_destroy,
        tool_window::tools_set_language,
        tool_window::tool_bridge_state_put,
        tool_window::tool_bridge_state_take,
        tool_window::feedback_show,
        tool_window::feedback_hide,
        tool_window::search_show,
        tool_window::search_hide,
        tool_window::search_prepare,
        tool_window::changelog_show,
        tool_window::changelog_hide,
        tool_window::maturity_show,
        tool_window::maturity_hide,
        tool_window::calendar_show,
        tool_window::calendar_hide,
        tool_window::calendar_visible,
        search_global_binding_set,
        term::term_serving,
        workspace::workspace_open,
        claude::claude_status,
        claude::claude_send,
        claude::claude_cancel,
        claude::claude_install,
        claude::claude_terminal_command,
        claude::claude_sessions,
        claude::claude_transcript,
        copilot::copilot_status,
        copilot::copilot_send,
        copilot::copilot_cancel,
        copilot::copilot_install,
        copilot::copilot_terminal_command,
        copilot::copilot_sessions,
        copilot::copilot_transcript,
        codex::codex_status,
        codex::codex_send,
        codex::codex_cancel,
        codex::codex_install,
        codex::codex_terminal_command,
        codex::codex_sessions,
        codex::codex_transcript,
        cursor::cursor_status,
        cursor::cursor_send,
        cursor::cursor_cancel,
        cursor::cursor_install,
        cursor::cursor_terminal_command,
        cursor::cursor_sessions,
        cursor::cursor_transcript,
        gemini::gemini_status,
        gemini::gemini_send,
        gemini::gemini_cancel,
        gemini::gemini_install,
        gemini::gemini_terminal_command,
        gemini::gemini_sessions,
        gemini::gemini_transcript,
        stall_watch::stall_watch_status,
        stall_watch::stall_watch_set,
        stall_watch::stall_watch_mark,
        stall_watch::stall_watch_clear,
        stall_watch::stall_watch_events,
        time_tracker::time_tracker_status,
        time_tracker::time_tracker_sessions,
        time_tracker::time_tracker_set,
        time_tracker::time_tracker_clear,
        security_audit::audit_agents,
        security_audit::audit_begin,
        security_audit::audit_turn,
        security_audit::audit_save,
        security_audit::audit_history,
        security_audit::audit_load,
        security_audit::audit_delete,
        security_audit::audit_cancel,
        security_audit::audit_end,
        security_audit::audit_repair,
        security_audit::audit_sign_in,
        security_audit::audit_repo_preflight,
        workspace::workspace_browser_show,
        workspace::workspace_browser_hide,
        workspace::workspace_browser_navigate,
        workspace::workspace_browser_reload,
        workspace::workspace_browser_back,
        workspace::workspace_browser_forward,
        workspace::workspace_browser_close,
        workspace::workspace_teardown,
        workspace::workspace_list_dir,
        workspace::workspace_read_file,
        workspace::workspace_write_file,
        workspace::workspace_read_image,
        workspace::workspace_attach_path,
        workspace::workspace_attach_bytes,
        workspace::workspace_attach_text
    ]);

    // A start that fails is said, not panicked: `expect` here ended in a panic
    // on the drawing thread, which the crash recovery took for a crash and
    // answered by starting WinT again - into the same failure.
    let app = match builder.build(tauri::generate_context!()) {
        Ok(app) => app,
        Err(error) => {
            recovery::disarm();
            health::record("start", format!("WinT could not start: {error}"));
            #[cfg(windows)]
            unsafe {
                use windows::Win32::UI::WindowsAndMessaging::{MessageBoxW, MB_ICONERROR, MB_OK};
                let text = windows::core::HSTRING::from(format!(
                    "WinT could not start.\n\n{error}\n\nThe details are in WinT's health log."
                ));
                MessageBoxW(None, &text, windows::core::w!("WinT"), MB_OK | MB_ICONERROR);
            }
            std::process::exit(1);
        }
    };
    app.run(move |_app, event| {
        // The rail's process starts with no window (its `main` is destroyed
        // before the rail's own is built), and Tauri ends a process whose last
        // window has closed. It ends when its rail does instead, through
        // `rail::closed`, which asks with an exit code.
        if is_rail {
            if let tauri::RunEvent::ExitRequested { api, code: None, .. } = &event {
                api.prevent_exit();
            }
            return;
        }
        // The torrent engine is a child process, so it has to be told to go;
        // otherwise it outlives WinT and keeps seeding invisibly. Bounded like
        // the other exit chores: a stuck engine must not keep WinT alive.
        if matches!(event, tauri::RunEvent::Exit) {
            recovery::disarm();
            let deadline = std::time::Instant::now() + std::time::Duration::from_secs(2);
            finish_chore("torrent engine", start_chore(torrent::shutdown), deadline);
        }
    });
}
