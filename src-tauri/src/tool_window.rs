//! Popped-out tool windows.
//!
//! Unlike terminals, a tool has no Rust-owned session to attach to — each
//! window mounts its own copy of the tool. These commands only create, focus
//! and destroy the webview that hosts it.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
#[cfg(windows)]
use std::sync::atomic::{AtomicIsize, Ordering};
use std::sync::{Mutex, OnceLock};

use tauri::image::Image;
use tauri::webview::WebviewBuilder;
use tauri::{
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, WebviewUrl, WebviewWindowBuilder,
};

use crate::off_thread;

const SEARCH_LABEL: &str = "global-search";
const CLIPBOARD_LABEL: &str = "clipboard-picker";
const CHANGELOG_LABEL: &str = "version-history";
const BROWSER_ASK_LABEL: &str = "browser-ask";

#[cfg(windows)]
static CLIPBOARD_RETURN_HWND: AtomicIsize = AtomicIsize::new(0);

#[cfg(windows)]
fn remember_clipboard_return_window(window: &tauri::WebviewWindow) {
    use windows::Win32::UI::WindowsAndMessaging::GetForegroundWindow;
    let foreground = unsafe { GetForegroundWindow() };
    let picker = window.hwnd().ok();
    if !foreground.0.is_null() && (picker != Some(foreground)) {
        CLIPBOARD_RETURN_HWND.store(foreground.0 as isize, Ordering::Relaxed);
    }
}

/// Bring Search (or the clipboard picker) to the front from a global shortcut.
///
/// This runs inside the hotkey callback, on the thread that draws every WinT
/// window, so nothing in it may wait on another process. It used to attach
/// this thread's input queue to the foreground app's to get round the
/// foreground lock — and the foreground app is whatever the user was in when
/// they pressed the shortcut, busy or hung as often as not. Attached, its
/// stall was this thread's stall: the window and every tool froze until that
/// app answered (`bring_forward` in `appbar.rs` and `foreground_chooser_window`
/// below had already learned this the same way).
///
/// The attach is not needed. Windows gives the foreground right to the
/// process that receives a registered hotkey, for the length of the callback,
/// so a plain `SetForegroundWindow` is allowed here; `SwitchToThisWindow`
/// still follows it for the case where it is refused anyway. Our window belongs to this
/// thread, so `SetActiveWindow` and `SetFocus` need no borrowed queue either.
#[cfg(windows)]
fn foreground_search_window(window: &tauri::WebviewWindow) -> Result<(), String> {
    use windows::Win32::UI::Input::KeyboardAndMouse::{SetActiveWindow, SetFocus};
    use windows::Win32::UI::WindowsAndMessaging::{
        BringWindowToTop, SetForegroundWindow, SetWindowPos, ShowWindow, ShowWindowAsync,
        SwitchToThisWindow, HWND_TOPMOST, SWP_NOMOVE, SWP_NOSIZE, SWP_SHOWWINDOW, SW_RESTORE,
    };

    window.show().map_err(|e| e.to_string())?;
    let hwnd = window.hwnd().map_err(|e| e.to_string())?;
    unsafe {
        let _ = ShowWindow(hwnd, SW_RESTORE);
        let _ = ShowWindowAsync(hwnd, SW_RESTORE);
        let _ = SetWindowPos(
            hwnd,
            Some(HWND_TOPMOST),
            0,
            0,
            0,
            0,
            SWP_NOMOVE | SWP_NOSIZE | SWP_SHOWWINDOW,
        );
        let _ = BringWindowToTop(hwnd);
        let _ = SetForegroundWindow(hwnd);
        // SetForegroundWindow may be denied when Windows hands a registered
        // hotkey to a background process. This is the native shell-switch path
        // used only for the explicitly configured global Search shortcut.
        SwitchToThisWindow(hwnd, true);
        // These only act on a window of the calling thread's own queue, which
        // ours is; from any other thread they fail quietly rather than wait.
        let _ = SetActiveWindow(hwnd);
        let _ = SetFocus(Some(hwnd));
    }
    Ok(())
}

#[cfg(windows)]
pub(crate) fn focus_search_window(window: &tauri::WebviewWindow) -> Result<(), String> {
    foreground_search_window(window)?;
    window.set_focus().map_err(|e| e.to_string())?;
    let webview: &tauri::Webview = window.as_ref();
    webview.set_focus().map_err(|e| e.to_string())?;
    // WebViewWindow::set_focus targets the outer HWND and Webview::set_focus
    // asks Wry to focus its host. WebView2 still has its own keyboard-focus
    // state; MoveFocus is the controller operation that makes document focus
    // real (and therefore allows text and Escape events into the page).
    window
        .with_webview(|platform| unsafe {
            use webview2_com::Microsoft::Web::WebView2::Win32::
                COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC;
            let _ = platform
                .controller()
                .MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC);
        })
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[cfg(not(windows))]
pub(crate) fn focus_search_window(window: &tauri::WebviewWindow) -> Result<(), String> {
    window.show().map_err(|e| e.to_string())?;
    window.set_focus().map_err(|e| e.to_string())?;
    let webview: &tauri::Webview = window.as_ref();
    webview.set_focus().map_err(|e| e.to_string())
}

pub(crate) fn focus_search_from_global(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(SEARCH_LABEL) {
        // This runs inside the plugin's native hotkey callback, potentially on
        // Tauri's UI thread. Never call with_webview here: it dispatches to that
        // same thread and can deadlock the entire application.
        #[cfg(windows)]
        let _ = foreground_search_window(&window);
        #[cfg(not(windows))]
        let _ = focus_search_window(&window);
    }
}

pub(crate) fn focus_clipboard_from_global(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(CLIPBOARD_LABEL) {
        let already_open = window.is_visible().unwrap_or(false);
        #[cfg(windows)]
        if !already_open {
            remember_clipboard_return_window(&window);
        }
        #[cfg(windows)]
        let _ = foreground_search_window(&window);
        #[cfg(not(windows))]
        let _ = focus_search_window(&window);
        let _ = window.emit(
            "clipboard-picker:activate",
            serde_json::json!({ "cycle": already_open }),
        );
    }
}

/// Create the Search HWND before registering a global shortcut. Windows only
/// grants foreground activation during the native hotkey callback; having the
/// window ready lets that callback focus it synchronously.
#[tauri::command]
pub async fn search_prepare(app: AppHandle) -> Result<(), String> {
    if app.get_webview_window(SEARCH_LABEL).is_some() {
        return Ok(());
    }
    let build_app = app.clone();
    off_thread(move || {
        WebviewWindowBuilder::new(
            &app,
            SEARCH_LABEL,
            WebviewUrl::App("search.html?theme=dark&prepared=1".into()),
        )
        .title("Search WinT")
        .inner_size(680.0, 520.0)
        .min_inner_size(520.0, 320.0)
        .decorations(false)
        .transparent(false)
        .resizable(true)
        .always_on_top(true)
        .skip_taskbar(true)
        .visible(false)
        .center()
        .background_color(tauri::webview::Color(18, 18, 17, 255))
        .initialization_script(theme_script("dark"))
        .build()
        .map(|_| ())
        .map_err(|e| format!("Could not prepare Search: {e}"))
    })
    .await
    .unwrap_or_else(|| Err("Could not prepare Search.".to_string()))?;
    if build_app.get_webview_window(SEARCH_LABEL).is_none() {
        return Err("Search was prepared without a window.".into());
    }
    Ok(())
}

/// JavaScript that sets the theme on the document, safely.
///
/// `document.documentElement` is null at document-creation time — which is
/// precisely when an initialization script runs — and again for a moment
/// while a page is being torn down and replaced on a reload. Reading
/// `.dataset` off it there throws `Cannot read properties of null`, and a
/// throw inside an initialization script can take the rest of that document's
/// bootstrap down with it, Tauri's own IPC included. What is left then looks
/// almost right and is the worst kind of broken: the page loads, draws, and
/// highlights under the pointer, but every tool script died on
/// `window.__TAURI__` being undefined, so nothing answers a click.
///
/// So the write is attempted, and if there is no document yet it is deferred
/// to the moment there is one.
pub fn theme_script(theme: &str) -> String {
    let theme = if theme == "light" { "light" } else { "dark" };
    format!(
        r#"(function(){{var t="{theme}";function s(){{var e=document.documentElement;if(!e){{return false}}e.dataset.theme=t;return true}}if(!s()){{document.addEventListener("DOMContentLoaded",s,{{once:true}})}}}})();"#
    )
}

/// Open the shell-owned command palette in its own native window. It is a
/// sibling of the main window, so it can sit above isolated child webviews
/// without hiding or resizing them.
#[tauri::command]
pub async fn search_show(
    app: AppHandle,
    theme: Option<String>,
    x: Option<f64>,
    y: Option<f64>,
) -> Result<(), String> {
    if let Some(window) = app.get_webview_window(SEARCH_LABEL) {
        let light = theme.as_deref() == Some("light");
        window
            .eval(theme_script(if light { "light" } else { "dark" }))
            .map_err(|e| e.to_string())?;
        if let (Some(x), Some(y)) = (x, y) {
            window
                .set_position(LogicalPosition::new(x, y))
                .map_err(|e| e.to_string())?;
        } else {
            window.center().map_err(|e| e.to_string())?;
        }
        focus_search_window(&window)?;
        return Ok(());
    }
    let light = theme.as_deref() == Some("light");
    let background = if light {
        tauri::webview::Color(246, 245, 241, 255)
    } else {
        tauri::webview::Color(18, 18, 17, 255)
    };
    let page = format!("search.html?theme={}", if light { "light" } else { "dark" });
    let init_theme = theme_script(if light { "light" } else { "dark" });
    let build_app = app.clone();
    off_thread(move || {
        let mut builder =
            WebviewWindowBuilder::new(&app, SEARCH_LABEL, WebviewUrl::App(page.into()))
                .title("Search WinT")
                .inner_size(680.0, 520.0)
                .min_inner_size(520.0, 320.0)
                .decorations(false)
                .transparent(false)
                .resizable(true)
                .always_on_top(true)
                .skip_taskbar(true)
                .visible(false)
                .background_color(background)
                .initialization_script(&init_theme);
        builder = if let (Some(x), Some(y)) = (x, y) {
            builder.position(x, y)
        } else {
            builder.center()
        };
        builder
            .build()
            .map(|_| ())
            .map_err(|e| format!("Could not open Search: {e}"))
    })
    .await
    .unwrap_or_else(|| Err("Could not open Search.".to_string()))?;
    let window = build_app
        .get_webview_window(SEARCH_LABEL)
        .ok_or_else(|| "Search was created without a window.".to_string())?;
    focus_search_window(&window)
}

#[tauri::command]
pub fn search_hide(app: AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window(SEARCH_LABEL) {
        window.hide().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub async fn clipboard_picker_prepare(app: AppHandle, theme: Option<String>) -> Result<(), String> {
    if app.get_webview_window(CLIPBOARD_LABEL).is_some() {
        return Ok(());
    }
    let light = theme.as_deref() == Some("light");
    let page = format!(
        "clipboard-picker.html?prepared=1&theme={}",
        if light { "light" } else { "dark" }
    );
    let background = if light {
        tauri::webview::Color(246, 245, 241, 255)
    } else {
        tauri::webview::Color(18, 18, 17, 255)
    };
    off_thread(move || {
        WebviewWindowBuilder::new(&app, CLIPBOARD_LABEL, WebviewUrl::App(page.into()))
            .title("Clipboard history")
            .inner_size(520.0, 430.0)
            .min_inner_size(420.0, 280.0)
            .decorations(false)
            .resizable(true)
            .always_on_top(true)
            .skip_taskbar(true)
            .visible(false)
            .center()
            .background_color(background)
            .build()
            .map(|_| ())
            .map_err(|e| format!("Could not prepare Clipboard history: {e}"))
    })
    .await
    .unwrap_or_else(|| Err("Could not prepare Clipboard history.".into()))
}

#[tauri::command]
pub async fn clipboard_picker_show(
    app: AppHandle,
    theme: Option<String>,
    binding: Option<String>,
    activate: Option<bool>,
) -> Result<(), String> {
    if app.get_webview_window(CLIPBOARD_LABEL).is_none() {
        clipboard_picker_prepare(app.clone(), theme.clone()).await?;
    }
    let window = app
        .get_webview_window(CLIPBOARD_LABEL)
        .ok_or("Clipboard history was not created.")?;
    let already_open = window.is_visible().unwrap_or(false);
    #[cfg(windows)]
    if !already_open {
        remember_clipboard_return_window(&window);
    }
    let light = theme.as_deref() == Some("light");
    let binding = serde_json::to_string(&binding.unwrap_or_else(|| "Ctrl+Shift+V".into()))
        .map_err(|e| e.to_string())?;
    window
        .eval(theme_script(if light { "light" } else { "dark" }))
        .map_err(|e| e.to_string())?;
    window
        .eval(format!("window.wintClipboardBinding={binding};"))
        .map_err(|e| e.to_string())?;
    if !already_open {
        window.center().map_err(|e| e.to_string())?;
    }
    focus_search_window(&window)?;
    if activate.unwrap_or(true) {
        window
            .emit(
                "clipboard-picker:activate",
                serde_json::json!({ "cycle": already_open }),
            )
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub fn clipboard_picker_hide(app: AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window(CLIPBOARD_LABEL) {
        window.hide().map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Put the "which browser?" chooser in front of the user, for a link no rule
/// claimed.
///
/// Called from `browser_rules::ask`, on the thread that link is being handled
/// on — never on the thread that draws the window. The window is kept once
/// built and hidden rather than destroyed, because the second link of a
/// session must not pay for a webview again.
///
/// The URL is queued in `PendingUrls` before this is called, so a chooser that
/// is still building finds it on mount; the event is for the one that was
/// already open.
pub(crate) fn browser_ask_open(app: &AppHandle, url: &str) -> Result<(), String> {
    if app.get_webview_window(BROWSER_ASK_LABEL).is_none() {
        WebviewWindowBuilder::new(
            app,
            BROWSER_ASK_LABEL,
            WebviewUrl::App("browser-ask.html".into()),
        )
        .title("Open link with")
        .inner_size(620.0, 560.0)
        .min_inner_size(460.0, 360.0)
        .decorations(false)
        .resizable(true)
        .always_on_top(true)
        .skip_taskbar(true)
        .visible(false)
        .center()
        .background_color(tauri::webview::Color(18, 18, 17, 255))
        .build()
        .map_err(|e| format!("Could not open the browser chooser: {e}"))?;
    }
    let window = app
        .get_webview_window(BROWSER_ASK_LABEL)
        .ok_or_else(|| "The browser chooser was created without a window.".to_string())?;
    let _ = window.emit("browser-ask:url", url.to_string());
    #[cfg(windows)]
    {
        foreground_chooser_window(&window)
    }
    #[cfg(not(windows))]
    {
        focus_search_window(&window)
    }
}

/// Bring the chooser forward without borrowing anybody's input queue.
///
/// `foreground_search_window` used to attach to the foreground thread to get
/// round the foreground lock; it no longer does, for the reason this learned
/// first. For the chooser that thread belongs to the app the link was clicked
/// in, and that app is often busy right then, waiting
/// for the launch it just made to return. Attaching to a thread that is not
/// pumping ties WinT's window thread to it, and the chooser (all of WinT, in
/// fact) stopped answering until that app came back. Attaching is not needed
/// here: the short-lived WinT that forwarded the link was started by the
/// foreground app, and it hands that right on (`AllowSetForegroundWindow` in
/// `lib.rs::run`), so a plain `SetForegroundWindow` is allowed.
///
/// This runs on the link's own thread, never the one that draws, so
/// `with_webview` (which waits on that thread) is safe. That call is what gives
/// the page keyboard focus, so arrows, Enter and Esc work without a click.
#[cfg(windows)]
fn foreground_chooser_window(window: &tauri::WebviewWindow) -> Result<(), String> {
    use windows::Win32::UI::WindowsAndMessaging::{
        SetForegroundWindow, SetWindowPos, HWND_TOPMOST, SWP_NOMOVE, SWP_NOSIZE, SWP_SHOWWINDOW,
    };
    let _ = window.unminimize();
    window.show().map_err(|e| e.to_string())?;
    let hwnd = window.hwnd().map_err(|e| e.to_string())?;
    unsafe {
        let _ = SetWindowPos(
            hwnd,
            Some(HWND_TOPMOST),
            0,
            0,
            0,
            0,
            SWP_NOMOVE | SWP_NOSIZE | SWP_SHOWWINDOW,
        );
        let _ = SetForegroundWindow(hwnd);
    }
    let _ = window.set_focus();
    let _ = window.with_webview(|platform| unsafe {
        use webview2_com::Microsoft::Web::WebView2::Win32::COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC;
        let _ = platform
            .controller()
            .MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC);
    });
    Ok(())
}

/// The chooser hides rather than closes: the next link reuses this webview.
#[tauri::command]
pub fn browser_ask_hide(app: AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window(BROWSER_ASK_LABEL) {
        window.hide().map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Return focus to the window that owned the caret before the picker opened,
/// then send its ordinary Ctrl+V gesture. The picker keeps focus while it is
/// open so arrows and Enter remain normal keyboard controls.
#[tauri::command]
pub async fn clipboard_picker_paste(app: AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window(CLIPBOARD_LABEL) {
        window.hide().map_err(|e| e.to_string())?;
    }
    #[cfg(windows)]
    off_thread(move || -> Result<(), String> {
        use windows::Win32::Foundation::HWND;
        use windows::Win32::UI::Input::KeyboardAndMouse::{
            SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_KEYUP, VK_CONTROL,
            VK_V,
        };
        use windows::Win32::UI::WindowsAndMessaging::SetForegroundWindow;
        let raw = CLIPBOARD_RETURN_HWND.load(Ordering::Relaxed);
        if raw == 0 {
            return Err("The previous window is no longer available.".into());
        }
        let target = HWND(raw as *mut core::ffi::c_void);
        if !unsafe { SetForegroundWindow(target) }.as_bool() {
            return Err("Windows could not return focus to the previous window.".into());
        }
        std::thread::sleep(std::time::Duration::from_millis(45));
        let key = |code, flags| INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 {
                ki: KEYBDINPUT {
                    wVk: code,
                    wScan: 0,
                    dwFlags: flags,
                    time: 0,
                    dwExtraInfo: 0,
                },
            },
        };
        let inputs = [
            key(VK_CONTROL, Default::default()),
            key(VK_V, Default::default()),
            key(VK_V, KEYEVENTF_KEYUP),
            key(VK_CONTROL, KEYEVENTF_KEYUP),
        ];
        let sent = unsafe { SendInput(&inputs, std::mem::size_of::<INPUT>() as i32) };
        if sent == inputs.len() as u32 {
            Ok(())
        } else {
            Err("Windows could not send the paste command.".into())
        }
    })
    .await
    .unwrap_or_else(|| Err("The paste command could not run.".into()))?;
    Ok(())
}

/// Show release history in a native sibling window so child tool webviews can
/// never cover it.
#[tauri::command]
pub async fn changelog_show(app: AppHandle, theme: Option<String>) -> Result<(), String> {
    if let Some(window) = app.get_webview_window(CHANGELOG_LABEL) {
        let light = theme.as_deref() == Some("light");
        window
            .eval(theme_script(if light { "light" } else { "dark" }))
            .map_err(|e| e.to_string())?;
        focus_search_window(&window)?;
        return Ok(());
    }
    let light = theme.as_deref() == Some("light");
    let background = if light {
        tauri::webview::Color(246, 245, 241, 255)
    } else {
        tauri::webview::Color(18, 18, 17, 255)
    };
    let page = format!(
        "changelog.html?theme={}",
        if light { "light" } else { "dark" }
    );
    let build_app = app.clone();
    off_thread(move || {
        WebviewWindowBuilder::new(&app, CHANGELOG_LABEL, WebviewUrl::App(page.into()))
            .title("What's new in WinT")
            .inner_size(560.0, 680.0)
            .min_inner_size(440.0, 360.0)
            .decorations(false)
            .resizable(true)
            .always_on_top(true)
            .skip_taskbar(true)
            .visible(false)
            .center()
            .background_color(background)
            .build()
            .map(|_| ())
            .map_err(|e| format!("Could not open What's new: {e}"))
    })
    .await
    .unwrap_or_else(|| Err("Could not open What's new.".to_string()))?;
    let window = build_app
        .get_webview_window(CHANGELOG_LABEL)
        .ok_or_else(|| "What's new was created without a window.".to_string())?;
    focus_search_window(&window)
}

const MATURITY_LABEL: &str = "maturity-note";
const CALENDAR_LABEL: &str = "calendar-flyout";

/// What Alpha and Beta mean, in a native sibling window.
///
/// The same reason as the release history above: an isolated tool is a child
/// webview floating over the page, so anything the shell draws in HTML lands
/// behind it. The explanation belongs next to the badge that was clicked, and
/// the tool must not have to be hidden for it to be read.
#[tauri::command]
pub async fn maturity_show(
    app: AppHandle,
    stage: String,
    theme: Option<String>,
    x: f64,
    y: f64,
) -> Result<(), String> {
    if !matches!(stage.as_str(), "alpha" | "beta") {
        return Err("That is not a stage.".into());
    }
    let light = theme.as_deref() == Some("light");
    let position = LogicalPosition::new(x.max(0.0), y.max(0.0));
    if let Some(window) = app.get_webview_window(MATURITY_LABEL) {
        window
            .eval(format!(
                r#"{}window.wintMaturityNote?.show("{}");"#,
                theme_script(if light { "light" } else { "dark" }),
                stage
            ))
            .map_err(|e| e.to_string())?;
        window.set_position(position).map_err(|e| e.to_string())?;
        return focus_search_window(&window);
    }
    let background = if light {
        tauri::webview::Color(246, 245, 241, 255)
    } else {
        tauri::webview::Color(18, 18, 17, 255)
    };
    let page = format!(
        "maturity.html?stage={}&theme={}",
        stage,
        if light { "light" } else { "dark" }
    );
    let build_app = app.clone();
    off_thread(move || {
        WebviewWindowBuilder::new(&app, MATURITY_LABEL, WebviewUrl::App(page.into()))
            .title("How finished is this?")
            .inner_size(460.0, 300.0)
            .decorations(false)
            .resizable(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .visible(false)
            .position(position.x, position.y)
            .background_color(background)
            .build()
            .map(|_| ())
            .map_err(|e| format!("Could not open the badge explanation: {e}"))
    })
    .await
    .unwrap_or_else(|| Err("Could not open the badge explanation.".to_string()))?;
    let window = build_app
        .get_webview_window(MATURITY_LABEL)
        .ok_or_else(|| "The badge explanation was created without a window.".to_string())?;
    focus_search_window(&window)
}

#[tauri::command]
pub fn maturity_hide(app: AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window(MATURITY_LABEL) {
        window.hide().map_err(|e| e.to_string())?;
    }
    Ok(())
}

const FEEDBACK_LABEL: &str = "feedback-report";

/// Saying what is broken or what is missing, in a window of its own.
///
/// The same reason as the release history and the badge explanation above: an
/// isolated tool is a child webview floating over the page, so a form drawn in
/// the shell's HTML lands behind it. Hiding the tool to make room would be
/// worse than useless here - the tool is the thing being reported on, and it
/// has to stay on screen while it is described.
///
/// `area` and `page` are what the shell worked out about the screen the user
/// was on. They arrive as a call into the page rather than as a rebuild, so a
/// half-written report survives being put away and taken out again.
#[tauri::command]
pub async fn feedback_show(
    app: AppHandle,
    theme: Option<String>,
    area: Option<String>,
    page: Option<String>,
    x: f64,
    y: f64,
) -> Result<(), String> {
    let light = theme.as_deref() == Some("light");
    let position = LogicalPosition::new(x.max(0.0), y.max(0.0));
    // Serialised rather than pasted in: a tool name is not hostile, but a name
    // with an apostrophe in it would end the string and break the call.
    let context = serde_json::json!({
        "area": area.clone().unwrap_or_default(),
        "page": page.clone().unwrap_or_default(),
    })
    .to_string();

    if let Some(window) = app.get_webview_window(FEEDBACK_LABEL) {
        window
            .eval(format!(
                r#"{}window.wintFeedbackReport?.show({context});"#,
                theme_script(if light { "light" } else { "dark" })
            ))
            .map_err(|e| e.to_string())?;
        window.set_position(position).map_err(|e| e.to_string())?;
        return focus_search_window(&window);
    }

    let background = if light {
        tauri::webview::Color(246, 245, 241, 255)
    } else {
        tauri::webview::Color(18, 18, 17, 255)
    };
    let page_url = format!(
        "feedback.html?theme={}&area={}&page={}",
        if light { "light" } else { "dark" },
        urlencoding(area.as_deref().unwrap_or_default()),
        urlencoding(page.as_deref().unwrap_or_default())
    );
    let build_app = app.clone();
    off_thread(move || {
        WebviewWindowBuilder::new(&app, FEEDBACK_LABEL, WebviewUrl::App(page_url.into()))
            .title("Tell us about it")
            .inner_size(470.0, 530.0)
            .min_inner_size(380.0, 420.0)
            .decorations(false)
            .resizable(true)
            .always_on_top(true)
            .skip_taskbar(true)
            .visible(false)
            .position(position.x, position.y)
            .background_color(background)
            .build()
            .map(|_| ())
            .map_err(|e| format!("Could not open the feedback form: {e}"))
    })
    .await
    .unwrap_or_else(|| Err("Could not open the feedback form.".to_string()))?;
    let window = build_app
        .get_webview_window(FEEDBACK_LABEL)
        .ok_or_else(|| "The feedback form was created without a window.".to_string())?;
    focus_search_window(&window)
}

#[tauri::command]
pub fn feedback_hide(app: AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window(FEEDBACK_LABEL) {
        window.hide().map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Percent-encodes the few characters that would end a query value or start
/// another one. The values are a tool name and an app route, not arbitrary
/// text, so this is a guard against a stray `&` rather than a general encoder.
fn urlencoding(value: &str) -> String {
    value
        .chars()
        .map(|c| match c {
            'a'..='z' | 'A'..='Z' | '0'..='9' | '-' | '_' | '.' | '~' | '/' => c.to_string(),
            ' ' => "%20".to_string(),
            other => other
                .to_string()
                .bytes()
                .map(|b| format!("%{b:02X}"))
                .collect::<String>(),
        })
        .collect()
}

/// The calendar behind the rail's date, in a window of its own.
///
/// The docked rail is as narrow as the user dragged it, and a month grid is
/// not: drawn inside the rail it would be cut off. Windows opens its own
/// calendar as a flyout beside the clock for the same reason, so this one is a
/// small always-on-top window the rail positions next to itself and which
/// closes the moment it loses the focus.
#[tauri::command]
pub async fn calendar_show(
    app: AppHandle,
    theme: Option<String>,
    x: f64,
    y: f64,
) -> Result<(), String> {
    let light = theme.as_deref() == Some("light");
    let position = LogicalPosition::new(x.max(0.0), y.max(0.0));
    if let Some(window) = app.get_webview_window(CALENDAR_LABEL) {
        window
            .eval(format!(
                "{}window.wintCalendar?.show();",
                theme_script(if light { "light" } else { "dark" })
            ))
            .map_err(|e| e.to_string())?;
        window.set_position(position).map_err(|e| e.to_string())?;
        return focus_search_window(&window);
    }
    let background = if light {
        tauri::webview::Color(246, 245, 241, 255)
    } else {
        tauri::webview::Color(18, 18, 17, 255)
    };
    let page = format!(
        "calendar.html?theme={}",
        if light { "light" } else { "dark" }
    );
    let build_app = app.clone();
    off_thread(move || {
        WebviewWindowBuilder::new(&app, CALENDAR_LABEL, WebviewUrl::App(page.into()))
            .title("Calendar")
            .inner_size(300.0, 356.0)
            .decorations(false)
            .resizable(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .visible(false)
            .position(position.x, position.y)
            .background_color(background)
            .build()
            .map(|_| ())
            .map_err(|e| format!("Could not open the calendar: {e}"))
    })
    .await
    .unwrap_or_else(|| Err("Could not open the calendar.".to_string()))?;
    let window = build_app
        .get_webview_window(CALENDAR_LABEL)
        .ok_or_else(|| "The calendar was created without a window.".to_string())?;
    focus_search_window(&window)
}

#[tauri::command]
pub fn calendar_hide(app: AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window(CALENDAR_LABEL) {
        window.hide().map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Whether the flyout is on screen, so the rail's date can put it away rather
/// than reopen a window that is already up.
#[tauri::command]
pub fn calendar_visible(app: AppHandle) -> bool {
    app.get_webview_window(CALENDAR_LABEL)
        .and_then(|window| window.is_visible().ok())
        .unwrap_or(false)
}

#[tauri::command]
pub fn changelog_hide(app: AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window(CHANGELOG_LABEL) {
        window.hide().map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn label_for(id: &str, instance: Option<&str>) -> String {
    match instance {
        Some(instance) if !instance.is_empty() => format!("tool-{id}-{instance}"),
        _ => format!("tool-{id}"),
    }
}

/// The pop-out window of a tool, if that tool has one open. A tool may be
/// popped out as a plain window (`tool-torrents`) or as a named instance
/// (`tool-torrents-2`), and either one counts: what the caller wants to know is
/// whether the tool already lives in a window of its own, so work the shell
/// hands to WinT can go there instead of opening a second copy of the tool
/// inside the main window.
pub(crate) fn popped_out_window(app: &AppHandle, id: &str) -> Option<tauri::WebviewWindow> {
    let exact = label_for(id, None);
    let prefix = format!("{exact}-");
    app.webview_windows()
        .into_iter()
        .find(|(label, _)| label == &exact || label.starts_with(&prefix))
        .map(|(_, window)| window)
}

/// One step of the cascade, in logical pixels: enough to show a title bar's
/// worth of the window underneath, not so much that a few windows walk off
/// the screen.
const CASCADE_STEP: f64 = 32.0;

/// A second window of a tool opens on the same remembered place as the
/// first, and exactly on top of it would look like nothing happened. Each
/// window already sitting there pushes the new one a step down and right, the
/// way Windows cascades. A step that would leave the screen starts again from
/// the top left of the work area, so a long run of windows stays reachable.
fn cascade(app: &AppHandle, id: &str, placement: &mut crate::window_geometry::Placement) {
    let Some(base) = placement.position else { return };
    if placement.maximized {
        return;
    }
    let exact = label_for(id, None);
    let prefix = format!("{exact}-");
    let taken: Vec<(i32, i32)> = app
        .webview_windows()
        .into_iter()
        .filter(|(label, _)| label == &exact || label.starts_with(&prefix))
        .filter_map(|(_, window)| window.outer_position().ok())
        .map(|at| (at.x, at.y))
        .collect();
    if taken.is_empty() {
        return;
    }
    let step = (CASCADE_STEP * placement.scale).round().max(1.0) as i32;
    let near = |x: i32, y: i32| {
        taken
            .iter()
            .any(|&(tx, ty)| (tx - x).abs() < step / 2 && (ty - y).abs() < step / 2)
    };
    let work = app
        .available_monitors()
        .unwrap_or_default()
        .into_iter()
        .map(|monitor| *monitor.work_area())
        .find(|work| {
            base.x >= work.position.x
                && base.y >= work.position.y
                && i64::from(base.x) < i64::from(work.position.x) + i64::from(work.size.width)
                && i64::from(base.y) < i64::from(work.position.y) + i64::from(work.size.height)
        });
    let (mut x, mut y) = (base.x, base.y);
    // Bounded: a screen full of windows of one tool still opens the next one.
    for _ in 0..24 {
        if !near(x, y) {
            break;
        }
        x += step;
        y += step;
        if let Some(work) = work {
            let right = i64::from(work.position.x) + i64::from(work.size.width);
            let bottom = i64::from(work.position.y) + i64::from(work.size.height);
            if i64::from(x) + i64::from(placement.size.width) > right
                || i64::from(y) + i64::from(placement.size.height) > bottom
            {
                x = work.position.x;
                y = work.position.y;
            }
        }
    }
    placement.position = Some(tauri::PhysicalPosition::new(x, y));
}

/// Where a tool window's size and place are kept. Per tool, not per instance:
/// what is being remembered is the shape this tool wants, and a second window
/// of the same tool wants the same shape.
fn geometry_key(id: &str) -> String {
    crate::window_geometry::key_for("tool-window", id)
}

fn valid_instance(instance: Option<&str>) -> Result<Option<String>, String> {
    match instance {
        None => Ok(None),
        Some("") => Ok(None),
        Some(value)
            if value.len() <= 32
                && value
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_')) =>
        {
            Ok(Some(value.to_string()))
        }
        _ => Err("That tool window instance is invalid.".into()),
    }
}

/// Which session each embedded tool webview was built with, so one whose
/// session has been rolled can be told apart from one that is still valid.
fn embedded_sessions() -> &'static Mutex<std::collections::HashMap<String, String>> {
    static SESSIONS: OnceLock<Mutex<std::collections::HashMap<String, String>>> = OnceLock::new();
    SESSIONS.get_or_init(Default::default)
}

fn embedded_label_for(id: &str) -> String {
    format!("embedded-tool-{id}")
}

/// Held as JSON text, never as a `serde_json::Value`. A tool's state can be
/// thousands of captured frames or a whole audit log, and as a tree of values
/// that is several times its size in small allocations - kept for as long as
/// the tool lives, and rebuilt every time the bridge saves.
fn bridge_states() -> &'static Mutex<HashMap<String, String>> {
    static STATES: OnceLock<Mutex<HashMap<String, String>>> = OnceLock::new();
    STATES.get_or_init(|| Mutex::new(HashMap::new()))
}

/// Renderer-neutral handoff storage. Browser storage belongs to a WebView2
/// environment and therefore cannot cross the isolation boundary.
///
/// The tool bridge saves on a timer and sends `json`, already stringified, so
/// the payload crosses IPC as one string instead of a tree to rebuild; the
/// one-off seeds from the shell send a small `state` object.
#[tauri::command]
pub async fn tool_bridge_state_put(
    id: String,
    state: Option<serde_json::Value>,
    json: Option<String>,
) -> Result<(), String> {
    let text = match (json, state) {
        (Some(json), _) => {
            serde_json::from_str::<serde::de::IgnoredAny>(&json)
                .map_err(|_| "That tool state is not JSON.".to_string())?;
            json
        }
        (None, Some(state)) => state.to_string(),
        (None, None) => return Err("No tool state was sent.".into()),
    };
    bridge_states()
        .lock()
        .map_err(|_| "Tool state is unavailable.".to_string())?
        .insert(id, text);
    Ok(())
}

/// Hands the stored text straight back as the JSON body, so the page gets the
/// object it saved and nothing here parses it.
#[tauri::command]
pub async fn tool_bridge_state_take(id: String) -> Result<tauri::ipc::Response, String> {
    let text = bridge_states()
        .lock()
        .map_err(|_| "Tool state is unavailable.".to_string())?
        .remove(&id)
        .unwrap_or_else(|| "null".into());
    Ok(tauri::ipc::Response::new(text))
}

fn check_embedded_args(id: &str, session: &str) -> Result<(), String> {
    if id.is_empty()
        || id
            .chars()
            .any(|c| !(c.is_ascii_alphanumeric() || matches!(c, '-' | '_')))
    {
        return Err("That tool id cannot be isolated.".into());
    }
    if session.len() < 16 || session.chars().any(|c| !c.is_ascii_alphanumeric()) {
        return Err("That tool session is invalid.".into());
    }
    Ok(())
}

/// The language the shell is drawn in, as the front end last saved it.
///
/// An isolated tool gets a WebView2 user data folder of its own, so it cannot
/// read the shell's `localStorage` — which is where the chosen language used to
/// live and nowhere else. The shell mirrors it into the durable store, and the
/// answer travels in the page URL so the tool is in the right language from its
/// first paint. Nothing saved means the page falls back on its own, as before.
fn preferred_language(app: &AppHandle) -> Option<String> {
    let value = crate::ui_state::read(app, "language")?;
    let code = value.as_str()?.trim().to_string();
    let valid = !code.is_empty()
        && code.len() <= 12
        && code.chars().all(|c| c.is_ascii_alphabetic() || c == '-');
    valid.then_some(code)
}

fn embedded_background(light: bool) -> tauri::webview::Color {
    if light {
        tauri::webview::Color(246, 245, 241, 255)
    } else {
        tauri::webview::Color(18, 18, 17, 255)
    }
}

/// Build the tool's child webview. Creating one means a WebView2 environment of
/// its own on disk and a renderer process to go with it, which is the expensive
/// part of opening an isolated tool; `tool_embedded_warm` calls this ahead of
/// the click so that only the move and the show are left.
#[allow(clippy::too_many_arguments)]
fn create_embedded_webview(
    app: &AppHandle,
    window: &tauri::Window,
    id: &str,
    name: &str,
    session: &str,
    light: bool,
    pinned: bool,
    position: LogicalPosition<f64>,
    size: LogicalSize<f64>,
) -> Result<(), String> {
    let label = embedded_label_for(id);
    // A child webview using the main view's WebView2 environment can share its
    // renderer process. A synchronous loop in either view then stalls both.
    // A dedicated data directory creates a distinct WebView2 environment and
    // therefore a real renderer/process boundary for the isolated tool.
    let data_directory = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("isolated-webviews")
        .join(id);
    // The name travels in the URL so the page can say what it is loading in its
    // very first paint, before styles.css, the bridge or the tool's own code.
    let page = format!(
        "tool-embedded.html?id={}&name={}&theme={}&pinned={}&session={}{}",
        urlencoding_lite(id),
        urlencoding_lite(name),
        if light { "light" } else { "dark" },
        if pinned { "1" } else { "0" },
        urlencoding_lite(session),
        match preferred_language(app) {
            Some(code) => format!("&lang={}", urlencoding_lite(&code)),
            None => String::new(),
        }
    );
    let init_theme = theme_script(if light { "light" } else { "dark" });
    let make_builder = || {
        WebviewBuilder::new(&label, WebviewUrl::App(page.clone().into()))
            .data_directory(data_directory.clone())
            .initialization_script(&init_theme)
            .background_color(embedded_background(light))
    };
    embedded_sessions()
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .insert(id.to_string(), session.to_string());
    match window.add_child(make_builder(), position, size) {
        Ok(_) => Ok(()),
        Err(first_err) => {
            // This tool's dedicated WebView2 environment can end up corrupted
            // - e.g. left mid-creation by a killed process - and once it is,
            // every future attempt to open this same tool fails identically
            // forever: nothing before this ever cleared it, so the only way
            // out was deleting the directory by hand. Wipe it and try once
            // more with a clean slate - a real recreate-on-corruption
            // recovery, not just reporting the failure and leaving the tool
            // permanently broken.
            let _ = std::fs::remove_dir_all(&data_directory);
            window
                .add_child(make_builder(), position, size)
                .map(|_| ())
                .map_err(|second_err| {
                    format!(
                        "Could not create the isolated tool: {first_err} \
                         (also failed after clearing its cached environment: {second_err})"
                    )
                })
        }
    }
}

/// Build a tool's webview before anything asks to see it, so that opening it is
/// a move rather than a cold start.
///
/// The first open of an isolated tool used to cost seconds that had nowhere to
/// hide: a WebView2 environment created from nothing, a renderer process
/// started, then the page's whole boot — stylesheet, icon font, the tool's own
/// script — with an empty cache, all of it between the click and the first row.
/// Warming pays that while the shell is idle.
///
/// The webview is parked just below the main window's client area rather than
/// hidden. The parent clips it away, so it is invisible either way, but a
/// parked webview still lays out and paints at the size it will really have -
/// and a list that measures its own viewport to decide how many rows to draw
/// gets that measurement right the first time.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn tool_embedded_warm(
    app: AppHandle,
    id: String,
    name: Option<String>,
    session: String,
    theme: Option<String>,
    pinned: bool,
    width: f64,
    height: f64,
) -> Result<(), String> {
    check_embedded_args(&id, &session)?;
    // Already built, or built under another session: either way warming has
    // nothing to add, and replacing a live webview is the one thing it must
    // never do behind the user's back.
    if app.get_webview(&embedded_label_for(&id)).is_some() {
        return Ok(());
    }
    let window = app
        .get_window("main")
        .ok_or_else(|| "The main window is not available.".to_string())?;
    let scale = window.scale_factor().unwrap_or(1.0).max(0.1);
    let below = window
        .inner_size()
        .map(|inner| f64::from(inner.height) / scale)
        .unwrap_or(2000.0);
    create_embedded_webview(
        &app,
        &window,
        &id,
        name.as_deref().unwrap_or(&id),
        &session,
        theme.as_deref() == Some("light"),
        pinned,
        LogicalPosition::new(0.0, below + 8.0),
        LogicalSize::new(width.max(1.0), height.max(1.0)),
    )
}

/// Show one tool inside the main window while keeping its JavaScript in a
/// separate child webview. A blocked tool renderer therefore cannot block the
/// shell renderer. The shell remains responsible for the child's rectangle.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn tool_embedded_show(
    app: AppHandle,
    id: String,
    name: Option<String>,
    session: String,
    theme: Option<String>,
    pinned: bool,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
) -> Result<(), String> {
    check_embedded_args(&id, &session)?;
    let label = embedded_label_for(&id);
    let position = LogicalPosition::new(x.max(0.0), y.max(0.0));
    let size = LogicalSize::new(width.max(1.0), height.max(1.0));
    let light = theme.as_deref() == Some("light");
    let background = embedded_background(light);
    // A webview carries the session it was built with in its URL, and the shell
    // ignores anything from a session it no longer knows. So a surviving
    // webview whose session has been rolled - an eviction that did not take,
    // a tool that was popped out and came back - is deaf, and showing it again
    // is a tool that never answers. It is replaced rather than shown.
    let stale = embedded_sessions()
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .get(&id)
        .is_some_and(|known| *known != session);
    if stale {
        if let Some(webview) = app.get_webview(&label) {
            let _ = webview.close();
            // Closing is not instant; the label has to be free before the
            // replacement can take it.
            let _ = tauri::async_runtime::spawn_blocking(|| {
                std::thread::sleep(std::time::Duration::from_millis(80))
            })
            .await;
        }
        embedded_sessions().lock().unwrap_or_else(|e| e.into_inner()).remove(&id);
    }
    if let Some(webview) = app.get_webview(&label) {
        webview
            .eval(theme_script(if light { "light" } else { "dark" }))
            .map_err(|e| e.to_string())?;
        webview
            .set_background_color(Some(background))
            .map_err(|e| e.to_string())?;
        webview.set_position(position).map_err(|e| e.to_string())?;
        webview.set_size(size).map_err(|e| e.to_string())?;
        webview.show().map_err(|e| e.to_string())?;
        return Ok(());
    }
    let window = app
        .get_window("main")
        .ok_or_else(|| "The main window is not available.".to_string())?;
    create_embedded_webview(
        &app,
        &window,
        &id,
        name.as_deref().unwrap_or(&id),
        &session,
        light,
        pinned,
        position,
        size,
    )
}

#[tauri::command]
pub fn tool_embedded_hide(app: AppHandle, id: String) -> Result<(), String> {
    if let Some(webview) = app.get_webview(&embedded_label_for(&id)) {
        webview.hide().map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Re-language every tool webview that is already open.
///
/// The URL stamp only settles the language a tool is *built* with. Changing the
/// setting with tools already open has to reach them, and they cannot hear the
/// shell's storage, so the shell says it out loud instead.
#[tauri::command]
pub fn tools_set_language(app: AppHandle, language: String) -> Result<(), String> {
    let valid = !language.is_empty()
        && language.len() <= 12
        && language
            .chars()
            .all(|c| c.is_ascii_alphabetic() || c == '-');
    if !valid {
        return Err("That is not a language code.".into());
    }
    // Every WinT page loads i18n.js, and the guard makes this a no-op in one
    // that has not got that far or is not ours, so the whole set is told rather
    // than a hand-kept list of labels that would rot the next time a window is
    // added.
    let script = format!(r#"window.wintI18n&&window.wintI18n.setLanguage("{language}");"#);
    for webview in app.webviews().values() {
        let _ = webview.eval(&script);
    }
    Ok(())
}

/// Destroy an isolated renderer without asking its JavaScript to cooperate.
/// Its WebView2 data directory remains, so persistent tool data survives.
#[tauri::command]
pub fn tool_embedded_destroy(app: AppHandle, id: String) -> Result<(), String> {
    embedded_sessions().lock().unwrap_or_else(|e| e.into_inner()).remove(&id);
    if let Some(webview) = app.get_webview(&embedded_label_for(&id)) {
        webview.close().map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Where the tool glyphs live. An installed build carries them as bundled
/// resources under `tool-icons/`; `CARGO_MANIFEST_DIR` is the path of the
/// machine that compiled the binary, so it only ever resolves on this PC and
/// is the development fallback, never the first choice — otherwise every tool
/// window on any other PC falls back to the plain WinT icon.
fn tool_icons_dirs(app: &AppHandle) -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    if let Ok(resources) = app.path().resource_dir() {
        dirs.push(resources.join("tool-icons"));
    }
    dirs.push(
        PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("icons")
            .join("tools")
            .join("dark"),
    );
    dirs
}

fn load_png_icon(path: &Path) -> Option<Image<'static>> {
    if !path.is_file() {
        return None;
    }
    Image::from_path(path).ok().map(|img| img.to_owned())
}

/// Taskbar icon — always the dark-scheme glyph (teal on transparent).
/// Windows taskbars are usually dark even when the app window is in light mode.
pub(crate) fn taskbar_icon_for_tool(app: &AppHandle, id: &str) -> Option<Image<'static>> {
    let dirs = tool_icons_dirs(app);
    dirs.iter()
        .find_map(|dir| load_png_icon(&dir.join(format!("{id}.png"))))
        .or_else(|| {
            dirs.iter()
                .find_map(|dir| load_png_icon(&dir.join("_default.png")))
        })
}

/// Opens a tool in its own undecorated window. Re-focuses an existing one
/// unless `instance` names a fresh copy - Files uses that to open several
/// windows of the same tool at once.
/// `theme` is `"light"` or `"dark"` so the native webview colour matches the
/// app before HTML has painted — otherwise light mode flashes black.
#[tauri::command]
pub async fn tool_popout(
    app: AppHandle,
    id: String,
    title: String,
    theme: Option<String>,
    x: Option<f64>,
    y: Option<f64>,
    instance: Option<String>,
) -> Result<(), String> {
    if id.is_empty()
        || id
            .chars()
            .any(|c| !(c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '/' | ':')))
    {
        return Err("That tool cannot be opened in its own window.".into());
    }
    let instance = valid_instance(instance.as_deref())?;
    let label = label_for(&id, instance.as_deref());
    if let Some(existing) = app.get_webview_window(&label) {
        let _ = existing.set_focus();
        return Ok(());
    }
    let light = theme.as_deref() == Some("light");
    let window_title = if title.trim().is_empty() {
        id.clone()
    } else {
        title
    };
    // Same reason as the embedded page: the window must be able to name what it
    // is opening in its first frame, with no script having run yet.
    let lang = match preferred_language(&app) {
        Some(code) => format!("&lang={}", urlencoding_lite(&code)),
        None => String::new(),
    };
    let page = match instance.as_deref() {
        Some(instance) => format!(
            "tool.html?id={}&name={}&theme={}{lang}&instance={}",
            urlencoding_lite(&id),
            urlencoding_lite(&window_title),
            if light { "light" } else { "dark" },
            urlencoding_lite(instance)
        ),
        None => format!(
            "tool.html?id={}&name={}&theme={}{lang}",
            urlencoding_lite(&id),
            urlencoding_lite(&window_title),
            if light { "light" } else { "dark" }
        ),
    };
    // Match --bg in styles.css so the frame never flashes the wrong scheme.
    let background = if light {
        tauri::webview::Color(246, 245, 241, 255)
    } else {
        tauri::webview::Color(18, 18, 17, 255)
    };
    // Stamp the theme onto <html> before any stylesheet paints — otherwise the
    // bundled dark default shows for a frame even when the opener asked for light.
    let init_theme = theme_script(if light { "light" } else { "dark" });
    // Every tool, Files included, opens where its windows were last left.
    // Files used to skip the store and centre itself at whatever size its
    // column layout last wrote, so it landed somewhere new every time.
    let saved = {
        let app = app.clone();
        let key = geometry_key(&id);
        crate::off_thread(move || crate::window_geometry::load(&app, &key))
            .await
            .unwrap_or_default()
    };
    // Files' layout still knows the size it was used at before the store
    // existed; that is the size to start from until the store has one.
    let (default_width, default_height) = if id == "explorer" {
        let data_dir = app.path().app_data_dir().ok();
        off_thread(move || data_dir.map(|dir| crate::explorer::layout(&dir)))
            .await
            .flatten()
            .map(|layout| (layout.window_width as f64, layout.window_height as f64))
            .unwrap_or((960.0, 720.0))
    } else {
        (960.0, 720.0)
    };
    // A remembered place wins over the point the opener suggested: that is
    // only where the pop-out button happened to be. What comes back is fitted
    // to the monitors that are here now, so a tool last used on a screen that
    // has since gone opens on one that has not.
    let placement = {
        let app = app.clone();
        let id = id.clone();
        crate::off_thread(move || {
            let mut placement = crate::window_geometry::fit(
                &app,
                saved,
                crate::window_geometry::Defaults {
                    width: default_width,
                    height: default_height,
                    min_width: 480.0,
                    min_height: 320.0,
                },
                // Clicking a tool is asking to see it, whatever state the
                // window was last left in.
                false,
            );
            cascade(&app, &id, &mut placement);
            placement
        })
        .await
        .ok_or("Could not work out where that window belongs.")?
    };
    let (window_width, window_height) = placement.logical_size();
    let (x, y) = match placement.logical_position() {
        Some((x, y)) => (Some(x), Some(y)),
        None => (x, y),
    };
    off_thread(move || {
        let mut builder = WebviewWindowBuilder::new(&app, &label, WebviewUrl::App(page.into()))
            .title(window_title)
            .inner_size(window_width, window_height)
            .min_inner_size(480.0, 320.0)
            .decorations(false)
            // Hidden until tool.html paints theme + chrome, then JS calls show().
            // Otherwise Windows flashes white → conf black → theme grey → content.
            .visible(false)
            .background_color(background)
            .initialization_script(&init_theme);
        if let (Some(x), Some(y)) = (x, y) {
            builder = builder.position(x, y);
        }
        if let Some(icon) = taskbar_icon_for_tool(&app, &id) {
            builder = builder
                .icon(icon)
                .map_err(|e| format!("Could not set the window icon: {e}"))?;
        }
        match builder.build() {
            Ok(window) => {
                // The builder speaks logical pixels and converts them with
                // whichever screen the window was born on. This window is still
                // hidden, so the exact rectangle can be set without a flicker.
                crate::window_geometry::apply(
                    &crate::window_geometry::window_of(&window),
                    &placement,
                );
                Ok(())
            }
            Err(error) => Err(format!("Could not open the window: {error}")),
        }
    })
    .await
    .unwrap_or_else(|| Err("Could not open the window.".to_string()))
}

/// Focus an already-open tool window without creating one.
#[tauri::command]
pub async fn tool_focus(
    app: AppHandle,
    id: String,
    instance: Option<String>,
) -> Result<(), String> {
    let instance = valid_instance(instance.as_deref())?;
    let label = label_for(&id, instance.as_deref());
    off_thread(move || {
        if let Some(window) = app.get_webview_window(&label) {
            window.set_focus().map_err(|e| e.to_string())
        } else {
            Err("That tool is not open in its own window.".into())
        }
    })
    .await
    .unwrap_or_else(|| Err("Could not focus the window.".to_string()))
}

/// Tiny always-on-top drag image while a pin is dragged over the desktop.
#[tauri::command]
pub async fn tool_drag_preview(
    app: AppHandle,
    action: String,
    x: f64,
    y: f64,
) -> Result<(), String> {
    off_thread(move || {
        const LABEL: &str = "tool-drag-preview";
        if action == "close" {
            if let Some(window) = app.get_webview_window(LABEL) {
                let _ = window.destroy();
            }
            return Ok(());
        }
        if let Some(window) = app.get_webview_window(LABEL) {
            return window
                .set_position(LogicalPosition::new(x, y))
                .map_err(|e| e.to_string());
        }
        if action == "move" {
            return Ok(());
        }
        WebviewWindowBuilder::new(&app, LABEL, WebviewUrl::App("tool-drag.html".into()))
            .inner_size(245.0, 38.0)
            .position(x, y)
            .decorations(false)
            .resizable(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .focused(false)
            .shadow(true)
            .build()
            .map(|_| ())
            .map_err(|e| e.to_string())
    })
    .await
    .unwrap_or_else(|| Err("Could not show the tool drag preview.".to_string()))
}

/// Destroys the popped-out window when the tool docks back into WinT.
#[tauri::command]
pub async fn tool_dock(app: AppHandle, id: String, instance: Option<String>) -> Result<(), String> {
    let instance = valid_instance(instance.as_deref())?;
    let label = label_for(&id, instance.as_deref());
    off_thread(move || {
        if let Some(win) = app.get_webview_window(&label) {
            let _ = win.destroy();
        }
        if let Some(main) = app.get_webview_window("main") {
            let _ = main.unminimize();
            let _ = main.show();
            let _ = main.set_focus();
        }
    })
    .await;
    Ok(())
}

/// Percent-encode a tool id for the query string without pulling in a crate.
fn urlencoding_lite(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    for byte in value.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(byte as char);
            }
            _ => out.push_str(&format!("%{byte:02X}")),
        }
    }
    out
}

/// Kill every tool pop-out when the main window goes away.
pub fn destroy_all(app: &AppHandle) {
    for (label, child) in app.webview_windows() {
        if label.starts_with("tool-") {
            let _ = child.destroy();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{geometry_key, label_for, urlencoding_lite, valid_instance};

    #[test]
    fn a_tool_window_label_names_its_instance_only_when_it_has_one() {
        assert_eq!(label_for("torrents", None), "tool-torrents");
        assert_eq!(label_for("torrents", Some("")), "tool-torrents");
        assert_eq!(label_for("torrents", Some("2")), "tool-torrents-2");
    }

    #[test]
    fn an_instance_from_the_front_end_has_to_be_a_plain_name() {
        assert_eq!(valid_instance(None).unwrap(), None);
        assert_eq!(valid_instance(Some("")).unwrap(), None);
        assert_eq!(valid_instance(Some("2")).unwrap(), Some("2".into()));
        assert_eq!(
            valid_instance(Some("a-b_C9")).unwrap(),
            Some("a-b_C9".into())
        );
        assert!(valid_instance(Some("../evil")).is_err());
        assert!(valid_instance(Some("a b")).is_err());
        assert!(valid_instance(Some(&"x".repeat(33))).is_err());
        assert!(valid_instance(Some(&"x".repeat(32))).is_ok());
    }

    #[test]
    fn a_geometry_key_is_per_tool_and_holds_no_separators() {
        assert_eq!(geometry_key("torrents"), "tool-window.torrents");
        assert_eq!(geometry_key("path-ping"), "tool-window.path-ping");
        assert_eq!(geometry_key("../x"), "tool-window.---x");
    }

    #[test]
    fn a_tool_id_in_a_query_string_is_percent_encoded() {
        assert_eq!(urlencoding_lite("path-ping"), "path-ping");
        assert_eq!(urlencoding_lite("a b&c=d"), "a%20b%26c%3Dd");
        assert_eq!(urlencoding_lite("é"), "%C3%A9");
    }
}
