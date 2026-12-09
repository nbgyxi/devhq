//! The `wint` command: whether a new terminal can find it, putting it there,
//! and the troubleshooting for when that does not work.
//!
//! There are two builds, and they reach PATH in different ways:
//!
//! - **Unpackaged**: `wint.exe` is copied to `%LOCALAPPDATA%\WinT\bin` and
//!   that folder is added to the user's PATH in `HKCU\Environment`.
//! - **Store (MSIX)**: Windows redirects a packaged app's writes under AppData
//!   into the package's own folder, so a copy made from inside the package is
//!   invisible to every terminal, and the PATH entry pointing at it leads
//!   nowhere. The package instead declares an app execution alias, which
//!   Windows puts in `%LOCALAPPDATA%\Microsoft\WindowsApps`, a folder that is
//!   on PATH by default. There is nothing to install: the check is whether the
//!   alias exists, and the fix is the Settings page that switches it on.
//!
//! PATH is read and written in the registry directly. It used to go through
//! PowerShell, which on some machines takes minutes to start or never comes
//! back (endpoint protection, a broken .NET, a blocked script host), and the
//! button that waited on it stayed on "Checking…" for good.

use serde::Serialize;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CliStatus {
    pub installed: bool,
    pub on_path: bool,
    pub path: String,
    pub message: String,
    /// The Store build, which reaches PATH through its app alias.
    pub packaged: bool,
    /// What is wrong, in a sentence, when `wint` would not work in a new
    /// terminal. Empty when it would.
    pub problem: String,
    /// What the page should offer for `problem`: `install`, `aliases` (the
    /// Settings page that switches app aliases on) or `admin` (the elevated
    /// troubleshooting terminal). Empty when nothing is wrong.
    pub fix: String,
    /// Each thing that was checked, in order, for the troubleshooting list.
    pub checks: Vec<Check>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Check {
    pub label: String,
    pub ok: bool,
    pub detail: String,
}

fn check(checks: &mut Vec<Check>, label: &str, ok: bool, detail: impl Into<String>) -> bool {
    checks.push(Check { label: label.into(), ok, detail: detail.into() });
    ok
}

fn local_app_data() -> Result<PathBuf, String> {
    std::env::var_os("LOCALAPPDATA")
        .map(PathBuf::from)
        .ok_or("Windows did not provide LOCALAPPDATA.".into())
}

fn install_dir() -> Result<PathBuf, String> {
    Ok(local_app_data()?.join("WinT").join("bin"))
}

/// Where Windows puts the Store build's `wint` alias.
fn alias_path() -> Result<PathBuf, String> {
    Ok(local_app_data()?.join("Microsoft").join("WindowsApps").join("wint.exe"))
}

/// `%NAME%` references replaced the way Windows does when it builds a new
/// process's PATH. An unknown name is left as it is, as Windows leaves it.
fn expand(entry: &str) -> String {
    let mut out = String::new();
    let mut rest = entry;
    while let Some(start) = rest.find('%') {
        out.push_str(&rest[..start]);
        let after = &rest[start + 1..];
        match after.find('%') {
            Some(end) if end > 0 => {
                let name = &after[..end];
                match std::env::var(name) {
                    Ok(value) => out.push_str(&value),
                    Err(_) => {
                        out.push('%');
                        out.push_str(name);
                        out.push('%');
                    }
                }
                rest = &after[end + 1..];
            }
            _ => {
                out.push('%');
                rest = after;
            }
        }
    }
    out.push_str(rest);
    out
}

fn same_path(entry: &str, dir: &Path) -> bool {
    expand(entry.trim())
        .trim_end_matches(['\\', '/'])
        .eq_ignore_ascii_case(dir.to_string_lossy().trim_end_matches(['\\', '/']))
}

fn on_user_path(raw: &str, dir: &Path) -> bool {
    raw.split(';').any(|entry| same_path(entry, dir))
}

/* ---------------------------------------------------------------- registry */

/// The user PATH exactly as stored, `%VARIABLES%` unexpanded, and whether it
/// is stored as an expandable string. `None` when the user has no PATH value.
#[cfg(windows)]
fn read_user_path() -> Result<Option<(String, bool)>, String> {
    use windows::core::w;
    use windows::Win32::Foundation::{ERROR_FILE_NOT_FOUND, ERROR_MORE_DATA};
    use windows::Win32::System::Registry::{
        RegGetValueW, HKEY_CURRENT_USER, REG_EXPAND_SZ, REG_VALUE_TYPE, RRF_NOEXPAND,
        RRF_RT_REG_EXPAND_SZ, RRF_RT_REG_SZ,
    };
    let flags = RRF_RT_REG_SZ | RRF_RT_REG_EXPAND_SZ | RRF_NOEXPAND;
    let mut buf = vec![0u16; 4096];
    loop {
        let mut size = (buf.len() * 2) as u32;
        let mut kind = REG_VALUE_TYPE(0);
        let result = unsafe {
            RegGetValueW(
                HKEY_CURRENT_USER,
                w!("Environment"),
                w!("Path"),
                flags,
                Some(&mut kind),
                Some(buf.as_mut_ptr().cast()),
                Some(&mut size),
            )
        };
        if result == ERROR_FILE_NOT_FOUND {
            return Ok(None);
        }
        if result == ERROR_MORE_DATA && buf.len() < 1 << 20 {
            buf = vec![0u16; (size as usize / 2).max(buf.len() * 2) + 1];
            continue;
        }
        result
            .ok()
            .map_err(|e| format!("Could not read your PATH from the registry: {e}"))?;
        let len = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
        return Ok(Some((String::from_utf16_lossy(&buf[..len]), kind == REG_EXPAND_SZ)));
    }
}

#[cfg(windows)]
fn write_user_path(value: &str, expandable: bool) -> Result<(), String> {
    use windows::core::w;
    use windows::Win32::System::Registry::{
        RegSetKeyValueW, HKEY_CURRENT_USER, REG_EXPAND_SZ, REG_SZ,
    };
    let wide: Vec<u16> = value.encode_utf16().chain(std::iter::once(0)).collect();
    let kind = if expandable { REG_EXPAND_SZ } else { REG_SZ };
    unsafe {
        RegSetKeyValueW(
            HKEY_CURRENT_USER,
            w!("Environment"),
            w!("Path"),
            kind.0,
            Some(wide.as_ptr().cast()),
            (wide.len() * 2) as u32,
        )
    }
    .ok()
    .map_err(|e| format!("Could not save your PATH in the registry: {e}"))?;
    announce_environment_change();
    Ok(())
}

/// Tells Explorer the environment changed, so terminals it starts from now on
/// see the new PATH. A broadcast waits on every top-level window, and one hung
/// window can hold it for seconds, so it is sent from a thread nobody waits on.
#[cfg(windows)]
fn announce_environment_change() {
    let _ = std::thread::Builder::new()
        .name("wint-env-broadcast".into())
        .spawn(|| {
            use windows::core::w;
            use windows::Win32::Foundation::{LPARAM, WPARAM};
            use windows::Win32::UI::WindowsAndMessaging::{
                SendMessageTimeoutW, HWND_BROADCAST, SMTO_ABORTIFHUNG, WM_SETTINGCHANGE,
            };
            unsafe {
                let _ = SendMessageTimeoutW(
                    HWND_BROADCAST,
                    WM_SETTINGCHANGE,
                    WPARAM(0),
                    LPARAM(w!("Environment").as_ptr() as isize),
                    SMTO_ABORTIFHUNG,
                    2000,
                    None,
                );
            }
        });
}

#[cfg(not(windows))]
fn read_user_path() -> Result<Option<(String, bool)>, String> {
    Ok(std::env::var("PATH").ok().map(|path| (path, false)))
}

#[cfg(not(windows))]
fn write_user_path(_value: &str, _expandable: bool) -> Result<(), String> {
    Err("The wint command can only be put on PATH on Windows.".into())
}

fn set_user_path(dir: &Path, add: bool) -> Result<(), String> {
    let (current, expandable) = read_user_path()?.unwrap_or_default();
    let had_value = !current.is_empty();
    let mut entries: Vec<&str> = current
        .split(';')
        .filter(|entry| !entry.trim().is_empty() && !same_path(entry, dir))
        .collect();
    let added = dir.to_string_lossy().into_owned();
    if add {
        entries.push(&added);
    }
    // A PATH nobody had yet is created expandable, as Windows creates it.
    write_user_path(&entries.join(";"), expandable || !had_value)
}

/* ------------------------------------------------------------------ status */

pub fn status() -> Result<CliStatus, String> {
    build(None)
}

/// The status with every check the troubleshooting list shows, including
/// whether this build carries the CLI at all.
pub fn diagnose(app: &AppHandle) -> Result<CliStatus, String> {
    build(Some(app))
}

fn build(app: Option<&AppHandle>) -> Result<CliStatus, String> {
    let mut checks = Vec::new();
    let user_path = match read_user_path() {
        Ok(path) => {
            check(&mut checks, "Your PATH can be read", true, "HKCU\\Environment");
            path.map(|(raw, _)| raw).unwrap_or_default()
        }
        Err(error) => {
            check(&mut checks, "Your PATH can be read", false, error.clone());
            String::new()
        }
    };
    if crate::shells::is_packaged() {
        packaged_status(&user_path, checks)
    } else {
        plain_status(app, &user_path, checks)
    }
}

fn packaged_status(user_path: &str, mut checks: Vec<Check>) -> Result<CliStatus, String> {
    let alias = alias_path()?;
    let apps = alias.parent().map(Path::to_path_buf).unwrap_or_default();
    check(&mut checks, "Store build", true, "wint is reached through the package's app alias");
    let installed = check(
        &mut checks,
        "The wint app alias exists",
        alias.is_file(),
        alias.display().to_string(),
    );
    let on_path = check(
        &mut checks,
        "The app alias folder is on your PATH",
        on_user_path(user_path, &apps),
        apps.display().to_string(),
    );
    let (problem, fix) = if !installed {
        (
            "Windows has no wint alias for WinT. It is switched off under App execution aliases, or this WinT version is older than the alias. Switch it on there, or update WinT from the Store.",
            "aliases",
        )
    } else if !on_path {
        (
            "The wint alias exists, but its folder is not on your PATH, so terminals cannot find it. The administrator terminal can add it back.",
            "admin",
        )
    } else {
        ("", "")
    };
    Ok(CliStatus {
        installed,
        on_path,
        path: alias.display().to_string(),
        message: if problem.is_empty() {
            "Available as wint in new terminals.".into()
        } else {
            problem.into()
        },
        packaged: true,
        problem: problem.into(),
        fix: fix.into(),
        checks,
    })
}

fn plain_status(app: Option<&AppHandle>, user_path: &str, mut checks: Vec<Check>) -> Result<CliStatus, String> {
    let dir = install_dir()?;
    let exe = dir.join("wint.exe");
    let bundled = app.map(bundled_cli);
    if let Some(found) = &bundled {
        match found {
            Ok(path) => check(&mut checks, "This build carries the CLI", true, path.display().to_string()),
            Err(error) => check(&mut checks, "This build carries the CLI", false, error.clone()),
        };
    }
    let installed = check(&mut checks, "wint.exe is installed", exe.is_file(), exe.display().to_string());
    let on_path = check(
        &mut checks,
        "Its folder is on your PATH",
        on_user_path(user_path, &dir),
        dir.display().to_string(),
    );
    let (problem, fix) = match (&bundled, installed, on_path) {
        (_, true, true) => (String::new(), ""),
        (Some(Err(error)), false, _) => (error.clone(), ""),
        (_, false, false) => ("The wint command is not installed.".to_string(), "install"),
        (_, false, true) => ("Your PATH lists WinT's folder, but wint.exe is not in it.".to_string(), "install"),
        (_, true, false) => ("wint.exe is installed, but its folder is not on your PATH.".to_string(), "install"),
    };
    Ok(CliStatus {
        installed,
        on_path,
        path: exe.to_string_lossy().into_owned(),
        message: if problem.is_empty() {
            "Available as wint in new terminals.".into()
        } else {
            problem.clone()
        },
        packaged: false,
        problem,
        fix: fix.into(),
        checks,
    })
}

pub(crate) fn bundled_cli(app: &AppHandle) -> Result<PathBuf, String> {
    let mut candidates = Vec::new();
    if let Ok(dir) = app.path().resource_dir() {
        candidates.push(dir.join("wint-cli.exe"));
        candidates.push(dir.join("resources").join("wint-cli.exe"));
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.push(dir.join("wint-cli.exe"));
            if let Some(target) = dir.parent() {
                candidates.push(target.join("release").join("wint-cli.exe"));
            }
        }
    }
    candidates.into_iter().find(|path| path.is_file()).ok_or_else(||
        "This build does not contain the CLI. Build it with `npm run cli:build`, then restart WinT.".into()
    )
}

/* ------------------------------------------------------- install / remove */

pub fn install(app: AppHandle) -> Result<CliStatus, String> {
    if crate::shells::is_packaged() {
        // The alias is the package's own; there is nothing to copy. A copy
        // into AppData would only land in the package's private folder.
        let status = diagnose(&app)?;
        return if status.problem.is_empty() { Ok(status) } else { Err(status.problem) };
    }
    let source = bundled_cli(&app)?;
    let dir = install_dir()?;
    std::fs::create_dir_all(&dir)
        .map_err(|e| format!("Could not create {}: {e}", dir.display()))?;
    replace(&source, &dir.join("wint.exe"))?;
    set_user_path(&dir, true)?;
    // Say so when the steps all reported success and the result still is not
    // there - security software that undoes the write, a roaming profile
    // that restores the registry - rather than showing Ready for a command a
    // terminal will not find.
    let status = diagnose(&app)?;
    if status.problem.is_empty() {
        Ok(status)
    } else {
        Err(format!("WinT copied wint.exe and saved your PATH, but checking again found: {}", status.problem))
    }
}

/// The copy of `wint.exe` Claude Desktop is pointed at, made when missing and
/// kept current. For the Store build this is separate from the `wint` alias:
/// the copy lands in the package's private AppData folder, which is fine for
/// a program given its full path (see `shells::seen_from_outside`), just not
/// for PATH.
pub fn ensure_copy(app: &AppHandle) -> Result<PathBuf, String> {
    let exe = install_dir()?.join("wint.exe");
    if exe.is_file() {
        refresh(app)?;
    } else {
        let dir = install_dir()?;
        std::fs::create_dir_all(&dir)
            .map_err(|e| format!("Could not create {}: {e}", dir.display()))?;
        replace(&bundled_cli(app)?, &exe)?;
    }
    Ok(exe)
}

/// Puts the CLI this build ships with over an older installed copy. True
/// when it had to.
///
/// The installed `wint.exe` is a copy, so it stays at whatever version was
/// current when somebody clicked Install. Claude Desktop starts that copy for
/// `wint mcp`, and a copy from before the command existed just exits - the
/// tools never appear and nothing says why.
pub fn refresh(app: &AppHandle) -> Result<bool, String> {
    let exe = install_dir()?.join("wint.exe");
    if !exe.is_file() {
        return Ok(false);
    }
    let source = bundled_cli(app)?;
    if same_contents(&source, &exe) {
        return Ok(false);
    }
    replace(&source, &exe)?;
    Ok(true)
}

fn same_contents(a: &Path, b: &Path) -> bool {
    let (Ok(ma), Ok(mb)) = (std::fs::metadata(a), std::fs::metadata(b)) else {
        return false;
    };
    ma.len() == mb.len() && std::fs::read(a).ok() == std::fs::read(b).ok()
}

/// Copies `source` over `target`, even while `target` is running. Windows
/// refuses to overwrite a running exe - and Claude Desktop keeps `wint mcp`
/// running - but it does allow renaming one, so the old copy is moved aside
/// and deleted once nothing has it open any more.
fn replace(source: &Path, target: &Path) -> Result<(), String> {
    if let Some(dir) = target.parent() {
        if let Ok(entries) = std::fs::read_dir(dir) {
            for entry in entries.flatten() {
                if entry.file_name().to_string_lossy().starts_with("wint.old-") {
                    let _ = std::fs::remove_file(entry.path());
                }
            }
        }
    }
    if std::fs::copy(source, target).is_ok() {
        return Ok(());
    }
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let aside = target.with_file_name(format!("wint.old-{stamp}.exe"));
    std::fs::rename(target, &aside)
        .and_then(|_| std::fs::copy(source, target).map(|_| ()))
        .map_err(|e| format!("Could not update the wint command: {e}"))?;
    let _ = std::fs::remove_file(&aside);
    Ok(())
}

pub fn uninstall() -> Result<CliStatus, String> {
    if crate::shells::is_packaged() {
        return Err("The Store build's wint command is an app alias. Switch it off under App execution aliases in Windows Settings.".into());
    }
    let dir = install_dir()?;
    set_user_path(&dir, false)?;
    let exe = dir.join("wint.exe");
    if exe.exists() {
        std::fs::remove_file(&exe)
            .map_err(|e| format!("Could not remove {}: {e}", exe.display()))?;
    }
    status()
}

/* ------------------------------------------------------ troubleshooting */

/// Opens the Settings page where app execution aliases are switched on and off.
#[cfg(windows)]
pub fn open_alias_settings() -> Result<(), String> {
    use windows::core::w;
    use windows::Win32::System::Com::{CoInitializeEx, COINIT_APARTMENTTHREADED};
    use windows::Win32::UI::Shell::ShellExecuteW;
    use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
    // ShellExecute hands an ms-settings: URI to Settings itself; given to
    // explorer.exe it can open a folder window instead.
    let result = unsafe {
        let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
        ShellExecuteW(None, w!("open"), w!("ms-settings:advanced-apps"), None, None, SW_SHOWNORMAL)
    };
    if result.0 as isize <= 32 {
        return Err(format!(
            "Windows could not open Settings (shell error {}). Open Settings > Apps > Advanced app settings > App execution aliases.",
            result.0 as isize
        ));
    }
    Ok(())
}

#[cfg(not(windows))]
pub fn open_alias_settings() -> Result<(), String> {
    Err("App execution aliases are a Windows setting.".into())
}

/// Opens an elevated PowerShell that walks through every step of putting
/// `wint` on PATH, out loud, and stays open so whatever fails is on screen.
///
/// The script is written under the user profile rather than `%TEMP%`: an
/// elevated process is started outside the Store package, and would not see a
/// file the package wrote under AppData.
pub fn open_admin_terminal(app: &AppHandle) -> Result<(), String> {
    let home = std::env::var_os("USERPROFILE").ok_or("Windows did not provide USERPROFILE.")?;
    let folder = PathBuf::from(home).join(".wint").join("troubleshoot");
    std::fs::create_dir_all(&folder)
        .map_err(|e| format!("Could not create {}: {e}", folder.display()))?;
    let script = folder.join("wint-cli.ps1");
    // PowerShell 5.1 reads a .ps1 without a byte-order mark in the ANSI code
    // page; the mark makes it read UTF-8.
    std::fs::write(&script, format!("\u{feff}{TROUBLESHOOT_PS}"))
        .map_err(|e| format!("Could not write {}: {e}", script.display()))?;
    let source = bundled_cli(app).map(|p| p.display().to_string()).unwrap_or_default();
    let user = std::env::var("USERNAME").unwrap_or_default();
    let mut params = format!(
        "-NoLogo -NoProfile -NoExit -ExecutionPolicy Bypass -File \"{}\" -Source \"{}\" -Target \"{}\" -Alias \"{}\" -User \"{}\"",
        script.display(),
        source,
        install_dir()?.display(),
        alias_path()?.display(),
        user,
    );
    if crate::shells::is_packaged() {
        params.push_str(" -Packaged");
    }
    run_as_admin(&params)
}

#[cfg(windows)]
fn run_as_admin(params: &str) -> Result<(), String> {
    use windows::core::{w, HSTRING, PCWSTR};
    use windows::Win32::Foundation::{CloseHandle, ERROR_CANCELLED};
    use windows::Win32::System::Com::{CoInitializeEx, COINIT_APARTMENTTHREADED};
    use windows::Win32::UI::Shell::{ShellExecuteExW, SEE_MASK_NOCLOSEPROCESS, SHELLEXECUTEINFOW};
    use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

    let params = HSTRING::from(params);
    let mut info = SHELLEXECUTEINFOW {
        cbSize: std::mem::size_of::<SHELLEXECUTEINFOW>() as u32,
        fMask: SEE_MASK_NOCLOSEPROCESS,
        lpVerb: w!("runas"),
        lpFile: w!("powershell.exe"),
        lpParameters: PCWSTR(params.as_ptr()),
        nShow: SW_SHOWNORMAL.0,
        ..Default::default()
    };
    unsafe {
        let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
        if let Err(error) = ShellExecuteExW(&mut info) {
            return Err(if error.code() == ERROR_CANCELLED.to_hresult() {
                "The administrator prompt was declined.".into()
            } else {
                format!("Windows could not open an administrator PowerShell: {}", error.message())
            });
        }
        if !info.hProcess.is_invalid() {
            let _ = CloseHandle(info.hProcess);
        }
    }
    Ok(())
}

#[cfg(not(windows))]
fn run_as_admin(_params: &str) -> Result<(), String> {
    Err("The administrator terminal is only available on Windows.".into())
}

const TROUBLESHOOT_PS: &str = r#"param([string]$Source, [string]$Target, [string]$Alias, [string]$User, [switch]$Packaged)
$ErrorActionPreference = 'Continue'
$Host.UI.RawUI.WindowTitle = 'WinT - wint command troubleshooting (administrator)'
function Step($text) { Write-Host ''; Write-Host "== $text" -ForegroundColor Cyan }
function Good($text) { Write-Host "   OK   $text" -ForegroundColor Green }
function Fail($text) { Write-Host "   FAIL $text" -ForegroundColor Red }
function Note($text) { Write-Host "        $text" }
function UserPathRaw {
    $key = Get-Item -LiteralPath 'HKCU:\Environment'
    $key.GetValue('Path', '', [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
}
function FreshPath {
    $machine = [Environment]::GetEnvironmentVariable('Path', 'Machine')
    [Environment]::ExpandEnvironmentVariables("$machine;$(UserPathRaw)")
}
function SameDir($a, $b) {
    [Environment]::ExpandEnvironmentVariables($a).Trim().TrimEnd('\') -ieq $b.Trim().TrimEnd('\')
}

Write-Host 'WinT: putting the wint command on PATH, step by step.' -ForegroundColor White
Write-Host 'This window stays open. Copy what it shows if you need help.'

Step 'Who is running this'
Note "Windows account: $env:USERDOMAIN\$env:USERNAME"
$principal = [Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()
if ($principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { Good 'Running as administrator' } else { Fail 'Not running as administrator' }
$otherAccount = $User -and ($env:USERNAME -ne $User)
if ($otherAccount) {
    Fail "WinT runs as $User, but this window runs as $env:USERNAME."
    Note "Your PATH belongs to $User, so changes made here would go to the wrong account and are skipped."
    Note 'Sign in to Windows with an account that is an administrator itself, or ask an administrator to add the folder below to the system PATH.'
}

Step 'Where a new terminal finds wint today'
$env:Path = FreshPath
$found = @(Get-Command wint -All -ErrorAction SilentlyContinue)
if ($found.Count) { $found | ForEach-Object { Good $_.Source } } else { Fail 'A new terminal would not find wint.' }

if ($Packaged) {
    Step 'Store build: the wint app alias'
    if (Test-Path -LiteralPath $Alias) { Good "Alias present: $Alias" } else {
        Fail "No alias at $Alias"
        Note 'Windows Settings > Apps > Advanced app settings > App execution aliases: switch on wint for WinT.'
        Note 'If WinT is not in that list, this WinT version is older than the alias: update it from the Microsoft Store.'
    }
    $apps = Split-Path -Parent $Alias
    if (@((UserPathRaw) -split ';' | Where-Object { $_ -and (SameDir $_ $apps) }).Count) { Good "$apps is on your PATH" } else { Fail "$apps is not on your PATH" }
    Get-AppxPackage | Where-Object { $_.InstallLocation -and $Source -and $Source.StartsWith($_.InstallLocation, 'OrdinalIgnoreCase') } |
        ForEach-Object { Note "Package: $($_.Name) $($_.Version)" }
}

Step 'The CLI this WinT carries'
$haveSource = $Source -and (Test-Path -LiteralPath $Source)
if ($haveSource) { Good $Source } else { Fail "Not found: $Source" }

if (-not $otherAccount -and $haveSource) {
    $go = $true
    if ($Packaged) {
        Note 'The Store build normally needs no copy: the alias above is the wint command.'
        Note "A plain copy in $Target works as well, outside the Store's control."
        $go = (Read-Host 'Install a plain copy into your user folder and PATH? (y/N)') -match '^[yY]'
    }
    if ($go) {
        Step "Copying wint.exe to $Target"
        try { New-Item -ItemType Directory -Force -Path $Target -ErrorAction Stop | Out-Null; Good 'Folder ready' } catch { Fail $_.Exception.Message }
        $exe = Join-Path $Target 'wint.exe'
        try { Copy-Item -LiteralPath $Source -Destination $exe -Force -ErrorAction Stop; Good "Copied to $exe" } catch {
            Fail $_.Exception.Message
            Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.Path -and (SameDir $_.Path $exe) } |
                ForEach-Object { Note "Still running from there: process $($_.Id). Close it (Claude Desktop runs wint mcp) and try again." }
            try { (Get-MpThreatDetection -ErrorAction Stop | Select-Object -Last 3) | ForEach-Object { Note "Defender detection: $($_.Resources -join ', ')" } } catch {}
        }

        Step 'Adding the folder to your PATH'
        try {
            $key = Get-Item -LiteralPath 'HKCU:\Environment'
            $raw = UserPathRaw
            $kind = if ($raw) { $key.GetValueKind('Path') } else { [Microsoft.Win32.RegistryValueKind]::ExpandString }
            $entries = @($raw -split ';' | Where-Object { $_ -and -not (SameDir $_ $Target) })
            Set-ItemProperty -LiteralPath 'HKCU:\Environment' -Name Path -Value (($entries + $Target) -join ';') -Type $kind -ErrorAction Stop
            Good 'Saved'
            # Tells Explorer, so terminals it opens from now on see the change.
            [Environment]::SetEnvironmentVariable('WINT_PATH_REFRESH', '1', 'User')
            [Environment]::SetEnvironmentVariable('WINT_PATH_REFRESH', $null, 'User')
        } catch { Fail $_.Exception.Message }
    }
}

Step 'Trying it the way a new terminal would'
$env:Path = FreshPath
$command = Get-Command wint -ErrorAction SilentlyContinue
if ($command) {
    Good "wint is $($command.Source)"
    $output = & $command.Source help 2>&1
    $code = $LASTEXITCODE
    $output | Select-Object -First 4 | ForEach-Object { Note $_ }
    if ($code -eq 0) { Good 'wint help ran' } else { Fail "wint help exited with code $code" }
} else { Fail 'A new terminal still would not find wint.' }

Write-Host ''
Write-Host 'Done. Terminals opened from now on pick up PATH changes; ones already open do not.' -ForegroundColor White
Write-Host 'Back in WinT, press Check again.'
"#;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn expands_known_and_keeps_unknown() {
        std::env::set_var("WINT_TEST_HOME", r"C:\Users\x");
        assert_eq!(expand(r"%WINT_TEST_HOME%\bin"), r"C:\Users\x\bin");
        assert_eq!(expand(r"%WINT_NOPE%\bin"), r"%WINT_NOPE%\bin");
        assert_eq!(expand("50%"), "50%");
    }

    #[test]
    fn path_match_ignores_case_slash_and_variables() {
        std::env::set_var("WINT_TEST_LAD", r"C:\Users\x\AppData\Local");
        let dir = Path::new(r"C:\Users\x\AppData\Local\WinT\bin");
        assert!(on_user_path(r"C:\a;%WINT_TEST_LAD%\WinT\bin\;D:\b", dir));
        assert!(on_user_path(r"c:\users\X\appdata\local\wint\BIN", dir));
        assert!(!on_user_path(r"C:\a;D:\b", dir));
    }
}
