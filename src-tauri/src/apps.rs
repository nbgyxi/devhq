//! Every application installed on this machine, for the global search.
//!
//! Windows already keeps the authoritative list: the **Apps folder**, the
//! shell namespace behind `shell:AppsFolder` and the thing the Start menu's
//! own "All apps" is a view of. It holds desktop programs (as Start menu
//! shortcuts) and Store apps alike, so there is nothing to walk by hand and
//! nothing to guess about UWP.
//!
//! The list is read once, off-thread, and handed to the front end whole. The
//! front end keeps it in its own cache and searches that cache in memory, so
//! typing never waits for the shell — the refresh here only exists to notice
//! that something was installed or removed since last time.

use serde::Serialize;

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct InstalledApp {
    /// The name the Start menu shows.
    pub name: String,
    /// The AppUserModelID, handed straight back to `launch`.
    pub target: String,
}

/// Shell entries that are in the Apps folder but are not applications anyone
/// means to start from a search box.
const NOISE: [&str; 6] = [
    "wint.exe",
    "windows.immersivecontrolpanel",
    "microsoft.windows.startmenuexperiencehost",
    "microsoft.windows.shellexperiencehost",
    "microsoft.windows.search",
    "microsoft.windows.sechealthui",
];

fn is_noise(name: &str, target: &str) -> bool {
    let name = name.to_ascii_lowercase();
    let target = target.to_ascii_lowercase();
    if name.is_empty() || target.is_empty() {
        return true;
    }
    NOISE.iter().any(|bad| target.contains(bad) || name == *bad)
}

/// How long one reading of the list is handed to every caller that asks.
/// Each window asks when it starts, and they all start together.
const SHARED_FOR: std::time::Duration = std::time::Duration::from_secs(60);

/// Every installed application, by display name and AppUserModelID.
///
/// Read in a separate PowerShell process with `Get-StartApps`, which walks the
/// same Apps folder. Walking it in this process froze every WinT window for
/// as long as it took: the shell objects behind it are created in the
/// process's main apartment, which is the thread that draws the windows, so
/// each item read from a pool thread was really read on the window thread.
/// The in-process walk is kept only for when PowerShell cannot be started.
///
/// Callers that ask at the same time wait for one reading and share it.
#[cfg(windows)]
pub fn installed() -> Vec<InstalledApp> {
    use std::sync::Mutex;
    use std::time::Instant;
    static LAST: Mutex<Option<(Instant, Vec<InstalledApp>)>> = Mutex::new(None);
    // Held across the read, so a second caller waits here and then finds the
    // first caller's answer.
    let mut last = LAST.lock().unwrap_or_else(|e| e.into_inner());
    if let Some((at, apps)) = last.as_ref() {
        if at.elapsed() < SHARED_FOR {
            return apps.clone();
        }
    }
    let apps = installed_out_of_process().unwrap_or_else(installed_in_process);
    *last = Some((Instant::now(), apps.clone()));
    apps
}

#[cfg(windows)]
fn installed_out_of_process() -> Option<Vec<InstalledApp>> {
    use std::os::windows::process::CommandExt;
    #[derive(serde::Deserialize)]
    struct Row {
        #[serde(rename = "Name")]
        name: Option<String>,
        #[serde(rename = "AppID")]
        app_id: Option<String>,
    }
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let output = std::process::Command::new("powershell.exe")
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-ExecutionPolicy",
            "Bypass",
            "-Command",
            "[Console]::OutputEncoding=[Text.Encoding]::UTF8; ConvertTo-Json -Compress -InputObject @(Get-StartApps | Select-Object Name,AppID)",
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&output.stdout);
    let rows: Vec<Row> = serde_json::from_str(text.trim().trim_start_matches('\u{feff}')).ok()?;
    let mut apps: Vec<InstalledApp> = rows
        .into_iter()
        .filter_map(|row| {
            let name = row.name?.trim().to_string();
            let target = row.app_id?.trim().to_string();
            (!is_noise(&name, &target)).then_some(InstalledApp { name, target })
        })
        .collect();
    if apps.is_empty() {
        return None;
    }
    apps.sort_by_key(|app| app.name.to_ascii_lowercase());
    apps.dedup_by(|a, b| a.target == b.target);
    Some(apps)
}

/// The same list walked in this process. See `installed` for why this is the
/// fallback and not the rule.
#[cfg(windows)]
fn installed_in_process() -> Vec<InstalledApp> {
    use windows::core::HSTRING;
    use windows::Win32::System::Com::CoTaskMemFree;
    use windows::Win32::UI::Shell::{
        BHID_EnumItems, IEnumShellItems, IShellItem, SHCreateItemFromParsingName,
        SIGDN_NORMALDISPLAY, SIGDN_PARENTRELATIVEPARSING,
    };

    let _apartment = crate::com::Apartment::single_threaded();
    let mut apps: Vec<InstalledApp> = Vec::new();
    unsafe {
        let folder: IShellItem =
            match SHCreateItemFromParsingName(&HSTRING::from("shell:AppsFolder"), None) {
                Ok(item) => item,
                Err(_) => return apps,
            };
        let items: IEnumShellItems = match folder.BindToHandler(None, &BHID_EnumItems) {
            Ok(items) => items,
            Err(_) => return apps,
        };
        let read = |item: &IShellItem, kind| -> String {
            match item.GetDisplayName(kind) {
                Ok(raw) => {
                    let text = raw.to_string().unwrap_or_default();
                    CoTaskMemFree(Some(raw.0 as *const _));
                    text
                }
                Err(_) => String::new(),
            }
        };
        loop {
            let mut batch: [Option<IShellItem>; 32] = Default::default();
            let mut fetched = 0u32;
            if items.Next(&mut batch, Some(&mut fetched)).is_err() || fetched == 0 {
                break;
            }
            for item in batch.iter().take(fetched as usize).flatten() {
                let name = read(item, SIGDN_NORMALDISPLAY);
                let target = read(item, SIGDN_PARENTRELATIVEPARSING);
                if is_noise(&name, &target) {
                    continue;
                }
                apps.push(InstalledApp { name, target });
            }
        }
    }
    apps.sort_by_key(|app| app.name.to_ascii_lowercase());
    // The same app can be reached through more than one entry; the name sort
    // puts any such pair next to each other.
    apps.dedup_by(|a, b| a.target == b.target);
    apps
}

/// The icons for a batch of applications, in the order asked.
///
/// A batch rather than one call each: entering the shell's apartment and
/// leaving it again is the expensive part, and a machine has hundreds of
/// these. The front end still asks in chunks, so no single call runs long and
/// the icons it already has keep being drawn while the rest arrive.
#[cfg(windows)]
pub fn icons(targets: &[String]) -> Vec<Option<String>> {
    let _apartment = crate::com::Apartment::single_threaded();
    targets
        .iter()
        .map(|target| unsafe { crate::suggest::shell_item(target).and_then(|(_, icon)| icon) })
        .collect()
}

#[cfg(not(windows))]
pub fn installed() -> Vec<InstalledApp> {
    Vec::new()
}

#[cfg(not(windows))]
pub fn icons(targets: &[String]) -> Vec<Option<String>> {
    targets.iter().map(|_| None).collect()
}
