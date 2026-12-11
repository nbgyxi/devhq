use serde::Serialize;
use tauri::AppHandle;
use windows::core::Interface;
use windows::Media::Control::{
    GlobalSystemMediaTransportControlsSession as Session,
    GlobalSystemMediaTransportControlsSessionManager as SessionManager,
    GlobalSystemMediaTransportControlsSessionPlaybackStatus as PlaybackStatus,
};
use windows::Win32::Media::Audio::{
    eMultimedia, eRender, AudioSessionStateActive, IAudioSessionControl2, IAudioSessionManager2,
    IMMDeviceEnumerator, ISimpleAudioVolume, MMDeviceEnumerator,
};
use windows::Win32::System::Com::{CoCreateInstance, CLSCTX_ALL};

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaState {
    available: bool,
    title: String,
    artist: String,
    source: String,
    source_id: String,
    launch_target: String,
    playing: bool,
    can_previous: bool,
    can_next: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioStream {
    pid: u32,
    name: String,
    executable: String,
    muted: bool,
    volume: u32,
}

fn process_path(pid: u32) -> String {
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32,
        PROCESS_QUERY_LIMITED_INFORMATION,
    };
    unsafe {
        let Ok(process) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) else {
            return String::new();
        };
        let mut buffer = [0u16; 1024];
        let mut len = buffer.len() as u32;
        let ok = QueryFullProcessImageNameW(
            process,
            PROCESS_NAME_WIN32,
            windows::core::PWSTR(buffer.as_mut_ptr()),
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
}

fn audio_sessions() -> Result<Vec<(u32, ISimpleAudioVolume)>, String> {
    let _apartment = crate::com::Apartment::multi_threaded();
    unsafe {
        let devices: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)
            .map_err(|error| error.to_string())?;
        let device = devices
            .GetDefaultAudioEndpoint(eRender, eMultimedia)
            .map_err(|error| error.to_string())?;
        let manager: IAudioSessionManager2 = device
            .Activate(CLSCTX_ALL, None)
            .map_err(|error| error.to_string())?;
        let sessions = manager
            .GetSessionEnumerator()
            .map_err(|error| error.to_string())?;
        let count = sessions.GetCount().unwrap_or(0);
        let mut result = Vec::new();
        for index in 0..count {
            let Ok(control) = sessions.GetSession(index) else {
                continue;
            };
            if control.GetState().ok() != Some(AudioSessionStateActive) {
                continue;
            }
            let Ok(control2) = control.cast::<IAudioSessionControl2>() else {
                continue;
            };
            let Ok(volume) = control.cast::<ISimpleAudioVolume>() else {
                continue;
            };
            let pid = control2.GetProcessId().unwrap_or(0);
            if pid != 0 {
                result.push((pid, volume));
            }
        }
        Ok(result)
    }
}

#[tauri::command]
pub async fn media_audio_streams() -> Result<Vec<AudioStream>, String> {
    crate::off_thread(|| {
        let sessions = audio_sessions()?;
        let mut streams = Vec::new();
        for (pid, volume) in sessions {
            let executable = process_path(pid);
            let name = std::path::Path::new(&executable)
                .file_stem()
                .map(|value| value.to_string_lossy().into_owned())
                .filter(|value| !value.is_empty())
                .unwrap_or_else(|| format!("Process {pid}"));
            let muted = unsafe {
                volume
                    .GetMute()
                    .map(|value| value.as_bool())
                    .unwrap_or(false)
            };
            let level = unsafe { volume.GetMasterVolume().unwrap_or(0.0) };
            streams.push(AudioStream {
                pid,
                name,
                executable,
                muted,
                volume: (level * 100.0).round().clamp(0.0, 100.0) as u32,
            });
        }
        streams.sort_by(|a, b| {
            a.name
                .to_ascii_lowercase()
                .cmp(&b.name.to_ascii_lowercase())
        });
        Ok(streams)
    })
    .await
    .unwrap_or_else(|| Err("Could not read active audio streams.".into()))
}

#[tauri::command]
pub async fn media_audio_mute(pid: u32, muted: bool) -> Result<(), String> {
    crate::off_thread(move || {
        let mut found = false;
        for (session_pid, volume) in audio_sessions()? {
            if session_pid == pid {
                unsafe {
                    volume
                        .SetMute(muted, std::ptr::null())
                        .map_err(|error| error.to_string())?;
                }
                found = true;
            }
        }
        found
            .then_some(())
            .ok_or_else(|| "That audio stream has ended.".to_string())
    })
    .await
    .unwrap_or_else(|| Err("Could not change the audio stream.".into()))
}

/// The pids holding an active render audio session, plus every ancestor of
/// those pids.
///
/// A browser does not play sound from the process that owns its windows: Chrome
/// and Edge render audio in a utility child, Firefox in a content child. The
/// window we want belongs to the browser process those children descend from,
/// so the ancestors are what make the set usable for matching a window.
fn audio_owner_pids() -> std::collections::HashSet<u32> {
    use windows::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W,
        TH32CS_SNAPPROCESS,
    };
    let mut owners: std::collections::HashSet<u32> = audio_sessions()
        .map(|sessions| sessions.into_iter().map(|(pid, _)| pid).collect())
        .unwrap_or_default();
    if owners.is_empty() {
        return owners;
    }
    let mut parents: std::collections::HashMap<u32, (u32, String)> =
        std::collections::HashMap::new();
    unsafe {
        let Ok(snapshot) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else {
            return owners;
        };
        let mut entry = PROCESSENTRY32W {
            dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32,
            ..Default::default()
        };
        if Process32FirstW(snapshot, &mut entry).is_ok() {
            loop {
                let len = entry
                    .szExeFile
                    .iter()
                    .position(|c| *c == 0)
                    .unwrap_or(entry.szExeFile.len());
                let name = String::from_utf16_lossy(&entry.szExeFile[..len]).to_ascii_lowercase();
                parents.insert(entry.th32ProcessID, (entry.th32ParentProcessID, name));
                if Process32NextW(snapshot, &mut entry).is_err() {
                    break;
                }
            }
        }
        let _ = windows::Win32::Foundation::CloseHandle(snapshot);
    }
    // Walk up from every audio pid, but only while the parent runs the same
    // executable — that is what reaches a browser's or Spotify's own process
    // without climbing on into explorer.exe, which owns windows of its own.
    // Only pids new to the set are followed, so a recycled parent cannot spin
    // this forever.
    let mut queue: Vec<u32> = owners.iter().copied().collect();
    while let Some(pid) = queue.pop() {
        let Some((parent, name)) = parents.get(&pid) else {
            continue;
        };
        if *parent == 0 || *parent == pid {
            continue;
        }
        if parents.get(parent).is_some_and(|(_, up)| up == name) && owners.insert(*parent) {
            queue.push(*parent);
        }
    }
    owners
}

fn window_pid(id: &str) -> u32 {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::GetWindowThreadProcessId;
    let Ok(raw) = id.parse::<isize>() else {
        return 0;
    };
    let mut pid = 0u32;
    unsafe {
        GetWindowThreadProcessId(
            HWND(raw as *mut std::ffi::c_void),
            Some(std::ptr::addr_of_mut!(pid)),
        );
    }
    pid
}

/// Text stripped to letters, digits and single spaces, so a window title and a
/// track title can be compared without tripping over the dashes, quotes and
/// bullets each side decorates its own with.
fn comparable(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for ch in text.chars() {
        if ch.is_alphanumeric() {
            out.extend(ch.to_lowercase());
        } else if !out.ends_with(' ') {
            out.push(' ');
        }
    }
    out.trim().to_string()
}

/// The browser or app behind an identity, with any profile part dropped:
/// `Chrome.UserData.Profile2`, `C:\…\chrome.exe` and `Chrome` all come out as
/// `chrome`. It is what ties a media session to a window when the shell and
/// the window spell the same browser differently.
fn identity_family(id: &str) -> String {
    let leaf = id
        .rsplit(['\\', '/'])
        .next()
        .unwrap_or(id)
        .to_ascii_lowercase();
    let stem = leaf.strip_suffix(".exe").unwrap_or(&leaf);
    stem.split('.')
        .next()
        .unwrap_or(stem)
        .chars()
        .filter(char::is_ascii_alphanumeric)
        .collect()
}

/// The window that is making the sound, not merely one belonging to the app.
///
/// A browser is why this cannot be the first match: one Chrome or Edge install
/// has a window per profile and many windows per profile, and the enumeration
/// hands them over in z-order, so the first match is whichever window happens
/// to be in front. Four signals narrow it down, most telling first:
///
/// * the AppUserModelID the media session names, *when* it carries a profile
///   part (`MSEdge.UserData.Profile1`) — then it is the only thing that tells
///   two profiles apart, since they share one browser process. Chrome often
///   reports the bare `Chrome` instead, which belongs to every profile and
///   which one profile's window also carries literally, so a bare id counts
///   for no more than belonging to that browser at all;
/// * the track (or artist) appearing in the window title or in the name of
///   any of its tabs — the tab strip is read through UI Automation, so a
///   profile playing from a background tab still gives itself away. Without
///   it, a bare `MSEdge` session landed on whichever window was in front;
/// * the window belonging to the process tree holding the audio session, which
///   still works when the playing tab is a background tab;
/// * failing all of that, any window of a process that is making sound — still
///   a better answer than starting the browser over, which opens the default
///   profile and is what used to happen whenever nothing matched.
fn pick_source_window(
    windows: Vec<crate::appbar::OpenWindow>,
    source_id: &str,
    title: &str,
    artist: &str,
    read_tabs: bool,
) -> Option<crate::appbar::OpenWindow> {
    let wanted = source_id.to_ascii_lowercase();
    let family = identity_family(&wanted);
    // Only an id carrying a profile part can name one profile. A bare `Chrome`
    // belongs to all of them, whichever window happens to be spelled that way.
    let bare = wanted
        .rsplit(['\\', '/'])
        .next()
        .unwrap_or(&wanted)
        .trim_end_matches(".exe");
    let distinguishing = !wanted.is_empty() && bare != family;
    let track = comparable(title);
    let artist = comparable(artist);
    let mut rest: Vec<crate::appbar::OpenWindow> = Vec::new();
    let mut candidates: Vec<(u32, crate::appbar::OpenWindow)> = Vec::new();
    for window in windows {
        if distinguishing && window.app.to_ascii_lowercase() == wanted {
            candidates.push((2, window));
        } else if !family.is_empty()
            && (identity_family(&window.app) == family || identity_family(&window.exe) == family)
        {
            candidates.push((1, window));
        } else {
            rest.push(window);
        }
    }
    if candidates.len() == 1 {
        return candidates.pop().map(|(_, window)| window);
    }
    // Worth a process snapshot only once more than one window is in play.
    let owners = audio_owner_pids();
    if candidates.is_empty() {
        // Nothing carried the app's name — an id the shell spells differently
        // from any window, say. A window of a process that is making sound is
        // still the right window; starting the app again is not.
        candidates = rest
            .into_iter()
            .filter(|window| owners.contains(&window_pid(&window.id)))
            .map(|window| (0, window))
            .collect();
        if candidates.len() < 2 {
            return candidates.pop().map(|(_, window)| window);
        }
    }
    // A browser's window title names only the tab in front, and every profile
    // shares one process, so with the music in a background tab neither the
    // title nor the sound tells the profiles apart. The tab strip does: it
    // names every tab, playing or not. Read only when the window is about to
    // be brought forward, there is a track to look for, and more than one
    // window it could be in — not on the player's poll, which only wants the
    // app's name and would be asking every browser every two seconds.
    let tabs = if read_tabs && (track.len() > 2 || artist.len() > 2) {
        tab_names(candidates.iter().map(|(_, window)| window.id.as_str()))
    } else {
        Default::default()
    };
    let mut scored: Vec<(u32, crate::appbar::OpenWindow)> = candidates
        .into_iter()
        .map(|(identity, window)| {
            let mut seen = vec![comparable(&window.title)];
            seen.extend(tabs.get(&window.id).into_iter().flatten().map(|tab| comparable(tab)));
            let named = if track.len() > 2 && seen.iter().any(|text| text.contains(&track)) {
                2
            } else if artist.len() > 2 && seen.iter().any(|text| text.contains(&artist)) {
                1
            } else {
                0
            };
            let sounding =
                u32::from(!owners.is_empty() && owners.contains(&window_pid(&window.id)));
            let onscreen = u32::from(!window.minimized);
            // Identity outranks the rest: a window of the wrong profile is the
            // wrong window however loudly its neighbours match.
            let score = identity * 100 + named * 20 + sounding * 4 + onscreen;
            (score, window)
        })
        .collect();
    scored.sort_by_key(|(score, _)| std::cmp::Reverse(*score));
    scored.into_iter().next().map(|(_, window)| window)
}

/// The name of every tab in each of these windows, through UI Automation —
/// the same tab strip a screen reader reads. A window with no tab strip, or
/// one that will not answer, just has no tabs; this is one signal among
/// several, never a reason to fail.
fn tab_names<'a>(
    ids: impl Iterator<Item = &'a str>,
) -> std::collections::HashMap<String, Vec<String>> {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::System::Com::{CoCreateInstance, CLSCTX_INPROC_SERVER};
    use windows::Win32::System::Variant::VARIANT;
    use windows::Win32::UI::Accessibility::{
        CUIAutomation, IUIAutomation, TreeScope_Descendants, UIA_ControlTypePropertyId,
        UIA_TabItemControlTypeId,
    };
    let mut found = std::collections::HashMap::new();
    let _apartment = crate::com::Apartment::single_threaded();
    let Ok(automation) = (unsafe {
        CoCreateInstance::<_, IUIAutomation>(&CUIAutomation, None, CLSCTX_INPROC_SERVER)
    }) else {
        return found;
    };
    let Ok(is_tab) = (unsafe {
        automation.CreatePropertyCondition(
            UIA_ControlTypePropertyId,
            &VARIANT::from(UIA_TabItemControlTypeId.0),
        )
    }) else {
        return found;
    };
    for id in ids {
        let Ok(raw) = id.parse::<isize>() else {
            continue;
        };
        let Ok(element) = (unsafe { automation.ElementFromHandle(HWND(raw as *mut std::ffi::c_void)) }) else {
            continue;
        };
        let Ok(tabs) = (unsafe { element.FindAll(TreeScope_Descendants, &is_tab) }) else {
            continue;
        };
        let count = unsafe { tabs.Length() }.unwrap_or(0);
        // A cap keeps a window with hundreds of tabs from costing anything
        // noticeable; the playing one is rarely that far along.
        let names: Vec<String> = (0..count.min(200))
            .filter_map(|index| unsafe { tabs.GetElement(index) }.ok())
            .filter_map(|tab| unsafe { tab.CurrentName() }.ok())
            .map(|name| name.to_string())
            .collect();
        found.insert(id.to_string(), names);
    }
    found
}

fn source_name(id: &str) -> String {
    let leaf = id.rsplit(['\\', '/']).next().unwrap_or(id);
    let stem = leaf.strip_suffix(".exe").unwrap_or(leaf);
    match stem.to_ascii_lowercase().as_str() {
        "spotify" => "Spotify".into(),
        "chrome" => "Chrome".into(),
        "msedge" => "Edge".into(),
        "firefox" => "Firefox".into(),
        "music.ui" => "Media Player".into(),
        _ => stem.split('.').next().unwrap_or(stem).to_string(),
    }
}

/// How long one conversation with Windows' media sessions may take before the
/// caller gives up on it. Every answer here comes from another process - the
/// browser or player that owns the session - so a player that has hung (a
/// frozen tab, a debugger stopped on a breakpoint, an app mid-crash) leaves
/// the call waiting for as long as that player stays hung, which can be for
/// ever. The sidebar polls every two seconds, so this is a whole poll: long
/// enough for a merely slow player to answer, short enough that a click on
/// play or next reports back before the user clicks again.
const MEDIA_WAIT: std::time::Duration = std::time::Duration::from_secs(2);

/// How many media conversations may be outstanding at once. A conversation
/// that runs past `MEDIA_WAIT` cannot be cancelled - WinRT gives no way to
/// abandon a cross-process call - so its thread stays parked until the player
/// answers. Without a cap, a player that is hung for an hour would collect a
/// parked thread from every two-second poll; with one, once a few are parked
/// the next poll answers straight away that the media service is not
/// answering, and costs nothing until one of them comes back.
const MEDIA_MAX_IN_FLIGHT: usize = 3;

static MEDIA_IN_FLIGHT: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);

const MEDIA_NOT_ANSWERING: &str = "The media app is not answering.";

/// Run one conversation with the media sessions on a thread of its own and
/// wait for it at most `MEDIA_WAIT`.
///
/// The work used to run inline in the async commands, awaiting WinRT's
/// futures on a tokio worker: a hung player then wedged that worker and left
/// the front end's promise pending for good, and the sidebar - which skips a
/// poll while the last one is still out - stopped updating at all. Now the
/// work runs on a plain thread and the wait for it on a blocking-pool thread,
/// so no async worker ever waits on another process, and the promise always
/// settles: with the answer, or with `MEDIA_NOT_ANSWERING` once the wait is
/// up. The plain thread is the one that may be left behind; see
/// `MEDIA_MAX_IN_FLIGHT` for why that stays bounded.
async fn media_call<T, F>(work: F) -> Result<T, String>
where
    F: FnOnce() -> Result<T, String> + Send + 'static,
    T: Send + 'static,
{
    use std::sync::atomic::Ordering;
    /// Gives the slot back however the conversation ends - answered, failed
    /// or panicked - so a panic in WinRT glue cannot leak a slot for good.
    struct Slot;
    impl Drop for Slot {
        fn drop(&mut self) {
            MEDIA_IN_FLIGHT.fetch_sub(1, Ordering::SeqCst);
        }
    }
    if MEDIA_IN_FLIGHT.fetch_add(1, Ordering::SeqCst) >= MEDIA_MAX_IN_FLIGHT {
        MEDIA_IN_FLIGHT.fetch_sub(1, Ordering::SeqCst);
        return Err(MEDIA_NOT_ANSWERING.into());
    }
    let slot = Slot;
    let (sender, receiver) = std::sync::mpsc::channel();
    let spawned = std::thread::Builder::new()
        .name("wint-media".into())
        .spawn(move || {
            let _slot = slot;
            let _apartment = crate::com::Apartment::multi_threaded();
            let _ = sender.send(work());
        });
    if spawned.is_err() {
        // The closure - and the slot inside it - was dropped with the error.
        return Err("Could not reach the media service.".into());
    }
    crate::off_thread(move || receiver.recv_timeout(MEDIA_WAIT))
        .await
        .and_then(|answer| answer.ok())
        .unwrap_or_else(|| Err(MEDIA_NOT_ANSWERING.into()))
}

/// The session manager. Blocking: call it only from inside `media_call`.
fn manager() -> Result<SessionManager, String> {
    SessionManager::RequestAsync()
        .map_err(|error| error.to_string())?
        .join()
        .map_err(|error| error.to_string())
}

/// Windows' "current" session is not always the one that is making sound.
/// Prefer any session that reports Playing, then fall back to Windows' choice.
fn active_session(manager: &SessionManager) -> Option<Session> {
    if let Ok(sessions) = manager.GetSessions() {
        if let Ok(count) = sessions.Size() {
            for index in 0..count {
                let Ok(session) = sessions.GetAt(index) else {
                    continue;
                };
                let playing = session
                    .GetPlaybackInfo()
                    .ok()
                    .and_then(|info| info.PlaybackStatus().ok())
                    .is_some_and(|status| status == PlaybackStatus::Playing);
                if playing {
                    return Some(session);
                }
            }
        }
    }
    manager.GetCurrentSession().ok()
}

/// What the media session itself reports, read in one `media_call`.
struct SessionReport {
    source_id: String,
    title: String,
    artist: String,
    playing: bool,
    can_previous: bool,
    can_next: bool,
}

#[tauri::command]
pub async fn media_state(app: AppHandle) -> Result<MediaState, String> {
    // A player that does not answer is reported as an error, not as "no
    // media": the sidebar keeps showing what it last knew rather than
    // blanking the player for as long as the app is hung.
    let report = media_call(|| {
        let manager = manager()?;
        let Some(session) = active_session(&manager) else {
            return Ok(None);
        };
        let properties = session
            .TryGetMediaPropertiesAsync()
            .map_err(|error| error.to_string())?
            .join()
            .map_err(|error| error.to_string())?;
        let playback = session
            .GetPlaybackInfo()
            .map_err(|error| error.to_string())?;
        let controls = playback.Controls().map_err(|error| error.to_string())?;
        Ok(Some(SessionReport {
            source_id: session
                .SourceAppUserModelId()
                .map(|value| value.to_string())
                .unwrap_or_default(),
            title: properties
                .Title()
                .map(|value| value.to_string())
                .unwrap_or_default(),
            artist: properties
                .Artist()
                .map(|value| value.to_string())
                .unwrap_or_default(),
            playing: playback
                .PlaybackStatus()
                .map(|status| status == PlaybackStatus::Playing)
                .unwrap_or(false),
            can_previous: controls.IsPreviousEnabled().unwrap_or(false),
            can_next: controls.IsNextEnabled().unwrap_or(false),
        }))
    })
    .await?;
    let Some(SessionReport {
        source_id,
        title,
        artist,
        playing,
        can_previous,
        can_next,
    }) = report
    else {
        return Ok(MediaState::default());
    };
    let sidebar = crate::appbar::sidebar_window_handle(&app);
    let source_for_lookup = source_id.clone();
    let (track, performer) = (title.clone(), artist.clone());
    let (launch_target, source) = crate::off_thread(move || {
        let window = pick_source_window(
            crate::appbar::list_windows(sidebar),
            &source_for_lookup,
            &track,
            &performer,
            false,
        );
        // The media API exposes an AppUserModelID, not the friendly name the
        // Start menu shows. Ask the shell first (important for packaged and
        // Tauri apps), then use the executable's product description.
        let shell_name =
            unsafe { crate::suggest::shell_item(&source_for_lookup) }.map(|(name, _)| name);
        let exe_name = window
            .as_ref()
            .and_then(|window| crate::appbar::exe_description(&window.exe));
        let target = window.map(|window| window.exe).unwrap_or_default();
        (
            target,
            shell_name
                .or(exe_name)
                .unwrap_or_else(|| source_name(&source_for_lookup)),
        )
    })
    .await
    .unwrap_or_else(|| (String::new(), source_name(&source_id)));
    Ok(MediaState {
        available: true,
        title,
        artist,
        source,
        source_id,
        launch_target,
        playing,
        can_previous,
        can_next,
    })
}

/// Trade an executable for the identity of the media session playing from it.
///
/// A row in the audio stream list knows only which executable is making sound,
/// and every profile of one browser shares that executable, so focusing on it
/// alone lands on whichever profile's window happens to be in front. The media
/// sessions do tell profiles apart: each publishes its own AppUserModelID, the
/// one signal `pick_source_window` can use. Sessions whose windows run some
/// other executable are dropped, and a session that is actually playing wins
/// over one that is merely paused.
async fn session_identity_for(
    app: &AppHandle,
    executable: &str,
) -> Option<(String, String, String)> {
    let family = identity_family(executable);
    if family.is_empty() {
        return None;
    }
    // One `media_call` reads every session: a player that does not answer
    // within the wait just means the click falls back to the executable,
    // which still finds a window - only not necessarily the right profile's.
    let found = media_call(|| {
        let manager = manager()?;
        let open: Vec<Session> = {
            let sessions = manager.GetSessions().map_err(|error| error.to_string())?;
            let count = sessions.Size().map_err(|error| error.to_string())?;
            (0..count)
                .filter_map(|index| sessions.GetAt(index).ok())
                .collect()
        };
        let mut found: Vec<(bool, String, String, String)> = Vec::new();
        for session in open {
            let id = session
                .SourceAppUserModelId()
                .map(|value| value.to_string())
                .unwrap_or_default();
            if id.is_empty() {
                continue;
            }
            let playing = session
                .GetPlaybackInfo()
                .ok()
                .and_then(|info| info.PlaybackStatus().ok())
                .is_some_and(|status| status == PlaybackStatus::Playing);
            let (title, artist) = match session
                .TryGetMediaPropertiesAsync()
                .and_then(|operation| operation.join())
            {
                Ok(properties) => (
                    properties
                        .Title()
                        .map(|value| value.to_string())
                        .unwrap_or_default(),
                    properties
                        .Artist()
                        .map(|value| value.to_string())
                        .unwrap_or_default(),
                ),
                Err(_) => (String::new(), String::new()),
            };
            found.push((playing, id, title, artist));
        }
        Ok(found)
    })
    .await
    .ok()?;
    if found.is_empty() {
        return None;
    }
    let sidebar = crate::appbar::sidebar_window_handle(app);
    let ids: Vec<String> = found.iter().map(|entry| entry.1.clone()).collect();
    let matching = crate::off_thread(move || {
        let windows = crate::appbar::list_windows(sidebar);
        ids.into_iter()
            .filter(|id| {
                identity_family(id) == family
                    || windows.iter().any(|window| {
                        window.app.eq_ignore_ascii_case(id)
                            && identity_family(&window.exe) == family
                    })
            })
            .collect::<std::collections::HashSet<String>>()
    })
    .await?;
    found
        .into_iter()
        .filter(|entry| matching.contains(&entry.1))
        .max_by_key(|entry| entry.0)
        .map(|(_, id, title, artist)| (id, title, artist))
}

#[tauri::command]
pub async fn media_focus(
    app: AppHandle,
    source_id: String,
    launch_target: Option<String>,
    title: Option<String>,
    artist: Option<String>,
) -> Result<(), String> {
    let sidebar = crate::appbar::sidebar_window_handle(&app);
    let (mut title, mut artist) = (title.unwrap_or_default(), artist.unwrap_or_default());
    let mut wanted = source_id.clone();
    // An executable rather than an AppUserModelID means the click came from the
    // audio stream list, which cannot tell one browser profile from another.
    if wanted.to_ascii_lowercase().ends_with(".exe") {
        if let Some((id, track, performer)) = session_identity_for(&app, &wanted).await {
            wanted = id;
            title = track;
            artist = performer;
        }
    }
    let found = crate::off_thread(move || {
        pick_source_window(
            crate::appbar::list_windows(sidebar),
            &wanted,
            &title,
            &artist,
            true,
        )
        .map(|window| (window.id, window.active))
    })
    .await
    .flatten();
    if let Some(found) = found {
        return if found.1 {
            Ok(())
        } else {
            crate::appbar::sidebar_activate(found.0).await.map(|_| ())
        };
    }
    let target = launch_target
        .filter(|target| !target.is_empty())
        .unwrap_or(source_id);
    crate::off_thread(move || crate::suggest::launch(&target, &[]))
        .await
        .unwrap_or_else(|| Err("Could not start the media app.".into()))
}

#[tauri::command]
pub async fn media_command(command: String) -> Result<bool, String> {
    if !matches!(command.as_str(), "previous" | "toggle" | "next") {
        return Err("Unknown media command.".into());
    }
    media_call(move || {
        let manager = manager()?;
        let session =
            active_session(&manager).ok_or_else(|| "No active media session.".to_string())?;
        let operation = match command.as_str() {
            "previous" => session.TrySkipPreviousAsync(),
            "next" => session.TrySkipNextAsync(),
            _ => session.TryTogglePlayPauseAsync(),
        }
        .map_err(|error| error.to_string())?;
        operation.join().map_err(|error| error.to_string())
    })
    .await
}

/// An app holding an active audio session on one endpoint.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioApp {
    pid: u32,
    name: String,
    executable: String,
    /// The endpoint id, as `audio_devices` reports it.
    device: String,
}

/// The live peak of one endpoint, 0-100.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioLevel {
    id: String,
    peak: u32,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioApps {
    playing: Vec<AudioApp>,
    recording: Vec<AudioApp>,
}

/// Every active endpoint of one flow, with its id.
unsafe fn active_endpoints(
    devices: &IMMDeviceEnumerator,
    flow: windows::Win32::Media::Audio::EDataFlow,
) -> Vec<(String, windows::Win32::Media::Audio::IMMDevice)> {
    use windows::Win32::Media::Audio::DEVICE_STATE_ACTIVE;
    use windows::Win32::System::Com::CoTaskMemFree;
    let Ok(collection) = devices.EnumAudioEndpoints(flow, DEVICE_STATE_ACTIVE) else {
        return Vec::new();
    };
    let count = collection.GetCount().unwrap_or(0);
    let mut result = Vec::new();
    for index in 0..count {
        let Ok(device) = collection.Item(index) else {
            continue;
        };
        let Ok(raw) = device.GetId() else {
            continue;
        };
        let id = raw.to_string().unwrap_or_default();
        CoTaskMemFree(Some(raw.0 as *const _));
        if !id.is_empty() {
            result.push((id, device));
        }
    }
    result
}

/// The apps playing or recording on any active endpoint, not only the
/// default one: a call app can hold a microphone that is not the default.
#[tauri::command]
pub async fn audio_apps() -> Result<AudioApps, String> {
    use windows::Win32::Media::Audio::eCapture;
    crate::off_thread(|| {
        let _apartment = crate::com::Apartment::multi_threaded();
        unsafe {
            let devices: IMMDeviceEnumerator =
                CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)
                    .map_err(|error| error.to_string())?;
            let read = |flow| {
                let mut apps: Vec<AudioApp> = Vec::new();
                for (id, device) in active_endpoints(&devices, flow) {
                    let Ok(manager) = device.Activate::<IAudioSessionManager2>(CLSCTX_ALL, None)
                    else {
                        continue;
                    };
                    let Ok(sessions) = manager.GetSessionEnumerator() else {
                        continue;
                    };
                    for index in 0..sessions.GetCount().unwrap_or(0) {
                        let Ok(control) = sessions.GetSession(index) else {
                            continue;
                        };
                        if control.GetState().ok() != Some(AudioSessionStateActive) {
                            continue;
                        }
                        let Ok(control2) = control.cast::<IAudioSessionControl2>() else {
                            continue;
                        };
                        let pid = control2.GetProcessId().unwrap_or(0);
                        if pid == 0 || apps.iter().any(|app| app.pid == pid && app.device == id) {
                            continue;
                        }
                        let executable = process_path(pid);
                        let name = std::path::Path::new(&executable)
                            .file_stem()
                            .map(|value| value.to_string_lossy().into_owned())
                            .filter(|value| !value.is_empty())
                            .unwrap_or_else(|| format!("Process {pid}"));
                        apps.push(AudioApp { pid, name, executable, device: id.clone() });
                    }
                }
                apps.sort_by_key(|app| app.name.to_ascii_lowercase());
                apps
            };
            Ok(AudioApps { playing: read(eRender), recording: read(eCapture) })
        }
    })
    .await
    .unwrap_or_else(|| Err("Could not read the apps using audio.".into()))
}

/// The current peak of every active endpoint. Polled by the Sound tool's
/// level meters while it is open, so it reads nothing it does not need.
#[tauri::command]
pub async fn audio_levels() -> Result<Vec<AudioLevel>, String> {
    use windows::Win32::Media::Audio::eCapture;
    use windows::Win32::Media::Audio::Endpoints::IAudioMeterInformation;
    crate::off_thread(|| {
        let _apartment = crate::com::Apartment::multi_threaded();
        unsafe {
            let devices: IMMDeviceEnumerator =
                CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)
                    .map_err(|error| error.to_string())?;
            let mut levels = Vec::new();
            for flow in [eRender, eCapture] {
                for (id, device) in active_endpoints(&devices, flow) {
                    let peak = device
                        .Activate::<IAudioMeterInformation>(CLSCTX_ALL, None)
                        .and_then(|meter| meter.GetPeakValue())
                        .unwrap_or(0.0);
                    levels.push(AudioLevel {
                        id,
                        peak: (peak * 100.0).round().clamp(0.0, 100.0) as u32,
                    });
                }
            }
            Ok(levels)
        }
    })
    .await
    .unwrap_or_else(|| Err("Could not read audio levels.".into()))
}
