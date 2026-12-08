(() => {
const invoke = window.__TAURI__.core.invoke;
const listen = window.__TAURI__.event.listen;
const ds = { host: null, drives: [], drive: null, path: "", items: [], scanning: false, scanId: null, scanToken: "", history: [], skipped: 0, measured: 0, total: 0, error: "", wired: false, loadingDrives: false };
// The treemap draws this many of the largest areas; the rest share one tile.
// A folder of thousands of files otherwise means thousands of buttons redrawn
// on every result, which is what froze the window.
const MAX_TILES = 300;
const TRANSFER_KEY = "wint.disk-space.popout.v1";
let popoutHandoff = false;
let leavePrompt = null;
window.addEventListener("storage", (event) => {
  if (event.key === TRANSFER_KEY && event.newValue === null) popoutHandoff = false;
});
try {
  const transfer = JSON.parse(localStorage.getItem(TRANSFER_KEY) || "null");
  if (transfer && Date.now() - transfer.savedAt < 30000) {
    Object.assign(ds, transfer.state, { host: null, wired: false, loadingDrives: false });
    localStorage.removeItem(TRANSFER_KEY);
  }
} catch (_) { /* A fresh tool state is safe if storage is unavailable. */ }
const icon = (name) => window.wintShell?.icon(name) || `<span class="ms">${name}</span>`;
const esc = (value) => window.wintShell?.esc(value) || String(value ?? "");
const dirty = () => window.wintShell?.markDirty("disk-space");
let transferTimer = 0;
function saveTransfer() {
  if (!popoutHandoff || transferTimer) return;
  transferTimer = setTimeout(() => { transferTimer = 0; writeTransfer(); }, 400);
}
function writeTransfer() {
  if (!popoutHandoff) return;
  try {
    localStorage.setItem(TRANSFER_KEY, JSON.stringify({ savedAt: Date.now(), state: {
      drives: ds.drives, drive: ds.drive, path: ds.path, items: ds.items,
      scanning: ds.scanning, scanId: ds.scanId, scanToken: ds.scanToken,
      history: ds.history, skipped: ds.skipped, measured: ds.measured, total: ds.total, error: ds.error,
    } }));
  } catch (_) { /* The pop-out can still open with an empty state. */ }
}
const bytes = (n) => {
  if (!n) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.min(units.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
  return `${(n / 1024 ** i).toFixed(i > 2 ? 1 : 0)} ${units[i]}`;
};

function treemap(items) {
  const rects = new Map();
  const place = (group, x, y, width, height) => {
    if (!group.length) return;
    if (group.length === 1) { rects.set(group[0].path, { x, y, width, height }); return; }
    const total = group.reduce((sum, item) => sum + Math.max(1, item.bytes), 0);
    let split = 1, running = Math.max(1, group[0].bytes), best = Math.abs(total / 2 - running);
    for (let i = 1; i < group.length; i += 1) {
      running += Math.max(1, group[i].bytes);
      const distance = Math.abs(total / 2 - running);
      if (distance > best) break;
      best = distance; split = i + 1;
    }
    const first = group.slice(0, split), second = group.slice(split);
    const ratio = first.reduce((sum, item) => sum + Math.max(1, item.bytes), 0) / total;
    if (width >= height) {
      place(first, x, y, width * ratio, height); place(second, x + width * ratio, y, width * (1 - ratio), height);
    } else {
      place(first, x, y, width, height * ratio); place(second, x, y + height * ratio, width, height * (1 - ratio));
    }
  };
  place(items, 0, 0, 100, 100);
  return rects;
}

async function opened() {
  if (!ds.wired) await wire();
  if (ds.drives.length || ds.loadingDrives) return;
  ds.loadingDrives = true;
  ds.error = "";
  dirty();
  window.wintWork?.beginWork("disk-drives", "Reading available drives");
  try { ds.drives = await invoke("disk_space_drives"); }
  catch (error) { ds.error = String(error); }
  ds.loadingDrives = false;
  window.wintWork?.endWork("disk-drives");
  dirty();
}

async function wire() {
  ds.wired = true;
  await listen("disk-space:item", ({ payload }) => {
    if (!ds.scanning || payload.token !== ds.scanToken) return;
    if (ds.scanId === null) ds.scanId = payload.scanId;
    // Kept sorted by insertion: re-sorting the whole list on every result is
    // quadratic over a folder of thousands of files.
    const item = payload.item;
    let low = 0, high = ds.items.length;
    while (low < high) { const mid = (low + high) >> 1; if (ds.items[mid].bytes >= item.bytes) low = mid + 1; else high = mid; }
    ds.items.splice(low, 0, item);
    ds.skipped += payload.skipped || 0;
    ds.measured = Math.max(ds.measured, payload.measured || 0);
    ds.total = payload.total || ds.total;
    window.wintWork?.updateWork("disk-scan", progressLine());
    dirty();
    saveTransfer();
  });
  await listen("disk-space:done", ({ payload }) => {
    if (!ds.scanning || payload.token !== ds.scanToken) return;
    finish(payload);
  });
}

function progressLine() {
  const size = bytes(ds.items.reduce((n, x) => n + x.bytes, 0));
  return ds.total ? `${ds.measured} / ${ds.total} areas measured · ${size}` : `${ds.items.length} areas measured · ${size}`;
}

/** The scan has ended, by its own event or because the backend said so. */
function finish(done) {
  ds.scanning = false;
  ds.scanId = done.scanId ?? ds.scanId;
  ds.error = done.error || "";
  if (done.result) {
    ds.items = done.result.children;
    ds.path = done.result.path;
    ds.skipped = done.result.skipped;
    ds.measured = ds.total = done.result.children.length;
  }
  window.wintWork?.endWork("disk-scan");
  dirty();
  saveTransfer();
  // "Unaccounted" is the drive's used space minus what was measured, so it
  // must be worked out from the drive as it is now, not as it was when the
  // drive list was read before the scan.
  if (done.result && ds.drive && samePath(ds.path, ds.drive.path)) refreshDrives();
}

async function refreshDrives() {
  try {
    const drives = await invoke("disk_space_drives");
    if (!Array.isArray(drives)) return;
    ds.drives = drives;
    if (ds.drive) ds.drive = drives.find((drive) => drive.path === ds.drive.path) || ds.drive;
    dirty();
  } catch (_) { /* The sizes read before the scan stay in use. */ }
}

// Events can be missed: a pop-out still loading when the scan ended, or a
// window that took over a scan from another. While a scan is shown as running,
// the backend is asked every two seconds whether it really is, so the tool can
// never sit on "Scanning" after the scan has gone.
let watchTimer = 0;
function watchScan() {
  if (watchTimer) return;
  watchTimer = setInterval(async () => {
    if (!ds.scanning) { clearInterval(watchTimer); watchTimer = 0; return; }
    const token = ds.scanToken;
    let status;
    try { status = await invoke("disk_space_scan_status", { token }); } catch (_) { return; }
    if (!ds.scanning || token !== ds.scanToken) return;
    if (status.done) return finish(status.done);
    if (!status.known) finish({ error: "This scan is no longer running: another scan was started, or WinT was restarted. Choose the folder again to scan it." });
  }, 2000);
}

async function scan(path, push = true) {
  // Drilling into a completed box should not wait for the rest of its parent.
  // Starting the new native scan advances the scan generation and causes the
  // previous workers to stop at their next filesystem entry.
  if (ds.scanning) {
    ds.scanning = false;
    ds.scanId = null;
    ds.scanToken = "";
    window.wintWork?.endWork("disk-scan");
  }
  if (push && ds.path) ds.history.push(ds.path);
  ds.path = path; ds.items = []; ds.skipped = 0; ds.measured = 0; ds.total = 0; ds.error = ""; ds.scanning = true; ds.scanId = null;
  ds.scanToken = `${Date.now()}-${Math.random()}`;
  window.wintWork?.beginWork("disk-scan", `Scanning ${path}`, "listing what is in it");
  dirty();
  watchScan();
  try { const id = await invoke("disk_space_scan_start", { path, token: ds.scanToken }); if (ds.scanId === null) ds.scanId = id; }
  catch (error) { ds.scanning = false; ds.error = String(error); window.wintWork?.endWork("disk-scan"); dirty(); }
}

function cancelScan() {
  if (!ds.scanning) return;
  ds.scanning = false;
  ds.scanId = null;
  ds.scanToken = "";
  invoke("disk_space_scan_cancel").catch(() => {});
  window.wintWork?.endWork("disk-scan");
}

function confirmLeave() {
  if (popoutHandoff) return true;
  if (!ds.scanning) return true;
  if (leavePrompt) return leavePrompt;
  const canPopOut = !window.wintShell?.isToolPopped?.("disk-space");
  const ask = window.wintConfirm
    ? window.wintConfirm({
        title: "Stop scanning this drive?",
        message: canPopOut
          ? "Disk space is still measuring folders. Keep it open in its own window, stay here, or stop the scan."
          : "Disk space is still measuring folders. Leaving now stops the scan and discards its unfinished results.",
        confirmLabel: "Stop and leave",
        cancelLabel: "Keep scanning",
        alternateLabel: canPopOut ? "Pop out & continue" : "",
        icon: "scan_delete",
        tone: "danger",
      })
    // Never the browser's `confirm()`, which freezes the page - the scan's
    // own progress included - until it is answered. Every page that hosts
    // this tool loads WinT's dialog; if it is somehow missing, the scan is
    // kept and the fault is shown, rather than stopping it unasked.
    : (window.wintErrorLog?.fault("Could not ask before leaving", "The confirmation dialog did not load, so the disk scan was kept running. Stop it first to leave."), Promise.resolve(false));
  leavePrompt = ask.then((choice) => {
    if (choice === "alternate") {
      window.wintShell?.popOutTool?.("disk-space");
      return true;
    }
    if (choice) cancelScan();
    return choice;
  }).finally(() => { leavePrompt = null; });
  return leavePrompt;
}

function preparePopout() {
  popoutHandoff = true;
  saveTransfer();
}

function choose(path) {
  ds.drive = ds.drives.find((drive) => drive.path === path) || null;
  ds.history = [];
  scan(path, false);
}

// The space a finished drive scan could not account for: the drive's used
// bytes minus everything measured. Windows keeps a lot where a scan cannot
// look - pagefile and hiberfil, shadow copies in System Volume Information,
// the file system's own tables, folders this account is denied - and a
// treemap that leaves it out makes the drive look emptier than it is.
const UNKNOWN_PATH = "?";
const REST_PATH = "?rest";
const samePath = (a, b) => String(a || "").replace(/[\\/]+$/, "").toLowerCase() === String(b || "").replace(/[\\/]+$/, "").toLowerCase();
function unaccounted(measured) {
  if (ds.scanning || !ds.drive || !samePath(ds.path, ds.drive.path)) return 0;
  const used = ds.drive.totalBytes - ds.drive.freeBytes;
  const rest = used - measured;
  // Ignore rounding-sized gaps; show anything a person would care about.
  return rest > Math.max(256 * 1024 ** 2, used * 0.002) ? rest : 0;
}

function render() {
  if (!ds.host) return;
  const measured = ds.items.reduce((sum, item) => sum + item.bytes, 0);
  const unknown = unaccounted(measured);
  const largest = ds.items.slice(0, MAX_TILES);
  const rest = ds.items.slice(MAX_TILES);
  const restBytes = rest.reduce((sum, item) => sum + item.bytes, 0);
  const shown = [
    ...largest,
    ...(rest.length ? [{ path: REST_PATH, name: `${rest.length} smaller items`, bytes: restBytes, isDir: false }] : []),
    ...(unknown ? [{ path: UNKNOWN_PATH, name: "Unaccounted", bytes: unknown, isDir: false }] : []),
  ].sort((a, b) => b.bytes - a.bytes);
  const rects = treemap(shown);
  const driveOptions = ds.drives.map((drive) => `<button type="button" class="disk-drive" data-disk-drive="${esc(drive.path)}">
    <span>${icon("hard_drive")}<strong>${esc(drive.label)}</strong></span><b>${bytes(drive.totalBytes - drive.freeBytes)} used</b>
    <i><em style="width:${drive.totalBytes ? ((drive.totalBytes - drive.freeBytes) / drive.totalBytes) * 100 : 0}%"></em></i><small>${bytes(drive.freeBytes)} free of ${bytes(drive.totalBytes)}</small></button>`).join("");
  const tiles = shown.map((item, index) => {
    const rect = rects.get(item.path) || { x: 0, y: 0, width: 0, height: 0 };
    const tiny = rect.width * rect.height < 80;
    if (item.path === REST_PATH) {
      return `<div class="disk-tile disk-unknown${tiny ? " tiny" : ""}" style="left:${rect.x}%;top:${rect.y}%;width:${rect.width}%;height:${rect.height}%" title="${esc(item.name)} that are not drawn one by one · ${bytes(item.bytes)}">
      <span>${icon("more_horiz")}<strong>${esc(item.name)}</strong></span><b>${bytes(item.bytes)}</b></div>`;
    }
    if (item.path === UNKNOWN_PATH) {
      return `<div class="disk-tile disk-unknown${tiny ? " tiny" : ""}" style="left:${rect.x}%;top:${rect.y}%;width:${rect.width}%;height:${rect.height}%" title="Used on the drive but not found by the scan: pagefile, hibernation file, shadow copies, file system tables and folders Windows would not let this account read · ${bytes(item.bytes)}">
      <span>${icon("help")}<strong>Unaccounted</strong></span><b>${bytes(item.bytes)}</b></div>`;
    }
    return `<button class="disk-tile tone-${index % 8}${tiny ? " tiny" : ""}" style="left:${rect.x}%;top:${rect.y}%;width:${rect.width}%;height:${rect.height}%" type="button" data-disk-path="${esc(item.path)}" data-disk-dir="${item.isDir}" title="${esc(item.path)} · ${bytes(item.bytes)}">
      <span>${icon(item.isDir ? "folder" : "draft")}<strong>${esc(item.name)}</strong></span><b>${bytes(item.bytes)}</b></button>`;
  }).join("");
  ds.host.innerHTML = `<header class="tool-head"><button class="btn back tool-back" type="button" data-open-tool="overview">${icon("arrow_back")}Back</button><span class="tool-plate">${icon("hard_drive")}</span><span class="tool-title">${window.wintShell?.sectionName?.("disk-space") ? `<span class="tool-crumb" data-section="windows">${esc(window.wintShell.sectionName("disk-space"))}<i aria-hidden="true">\u203a</i></span>` : ""}<strong>Disk space</strong><small>choose a drive, then click any folder to drill down</small></span><button class="tool-popout" type="button" data-popout-tool="disk-space"></button><button class="tool-pin" type="button" data-pin-tool="disk-space"></button><button class="tool-close" type="button" data-open-tool="overview">${icon("close")}</button></header>
    ${!ds.drive ? `<section class="disk-choose"><div><span class="disk-hero">${icon("donut_large")}</span><h2>Choose one drive to scan</h2><p>Nothing is read until you choose. Areas will appear in the diagram while the scan is still running.</p></div><div class="disk-drives">${driveOptions || (ds.loadingDrives ? `<div class="disk-loading">${icon("progress_activity")}<span><strong>Reading available drives…</strong><small>Asking Windows which local disks are ready.</small></span></div>` : `<div class="disk-empty"><p>${esc(ds.error || "No fixed or removable drives were found.")}</p><button class="btn" type="button" data-disk-retry>${icon("refresh")}Retry</button></div>`)}</div></section>` : `<section class="disk-work"><div class="disk-toolbar"><button class="btn" data-disk-back ${ds.history.length ? "" : "disabled"}>${icon("arrow_upward")}Up</button><span class="disk-path mono">${esc(ds.path)}</span><span class="disk-total">${ds.scanning ? `${icon("progress_activity")} Scanning · ${ds.total ? `${ds.measured} / ${ds.total} · ` : "listing · "}` : ""}${ds.items.length} items · ${bytes(measured)}${unknown ? ` · ${bytes(unknown)} unaccounted` : ""}</span><button class="btn" data-disk-change>${icon("swap_horiz")}Drive</button></div>
      ${ds.error ? `<div class="disk-error">${icon("error")} ${esc(ds.error)}</div>` : ""}
      <div class="disk-treemap ${ds.scanning ? "scanning" : ""}">${tiles}${!ds.scanning && !tiles ? `<div class="disk-empty">This folder is empty, or its contents could not be read.</div>` : ""}</div>
      <footer class="disk-foot"><span>${icon("mouse")}Click a folder to open it</span><span>${icon("right_click")}Right-click any area to show it in Files or Explorer</span>${ds.skipped ? `<span>${icon("warning")}${ds.skipped} protected areas skipped</span>` : ""}${ds.scanning ? `<span class="disk-scan-status"><i></i>Measuring ${esc(ds.path)}</span>` : ""}</footer></section>`}`;
  const pin = ds.host.querySelector('.tool-pin[data-pin-tool="disk-space"]');
  const pop = ds.host.querySelector('.tool-popout[data-popout-tool="disk-space"]');
  if (pin) {
    const on = !!window.wintShell?.isToolPinned?.("disk-space");
    pin.classList.toggle("on", on); pin.setAttribute("aria-pressed", String(on));
    pin.innerHTML = `${icon("push_pin")}${on ? "Pinned" : "Pin"}`;
  }
  if (pop) {
    const out = !!window.wintShell?.isToolPopped?.("disk-space");
    pop.classList.toggle("on", out);
    pop.innerHTML = `${icon("open_in_new")}${out ? "Show window" : "Pop out"}`;
  }
}

/** Open a Files window at this area - the folder itself, or the folder a file
 *  sits in. Always its own window, so the treemap stays where it is. */
async function showInFiles(path, isDir) {
  const folder = isDir ? path : path.replace(/[\\/][^\\/]*$/, "") || path;
  const target = /^[A-Za-z]:$/.test(folder) ? `${folder}\\` : folder;
  if (window.wintShell?.openExplorerWindow && !window.wintExternalToolChrome) return window.wintShell.openExplorerWindow(target);
  const instance = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  const key = `disk-files:${instance}`;
  window.wintWork?.beginWork(key, "Opening Files in a new window");
  try {
    await invoke("tool_bridge_state_put", { id: `explorer:${instance}`, state: { path: target } });
    await invoke("tool_popout", { id: "explorer", title: "Files", theme: document.documentElement.dataset.theme === "light" ? "light" : "dark", x: null, y: null, instance });
    await window.__TAURI__.event.emit("tool:spawned", { id: "explorer", instance }).catch(() => {});
  } catch (error) {
    window.wintWork?.beginWork("disk-files-fail", "Could not open Files", String(error));
    setTimeout(() => window.wintWork?.endWork("disk-files-fail"), 4000);
  } finally {
    window.wintWork?.endWork(key);
  }
}

function mount(host) {
  ds.host = host;
  host.addEventListener("click", (event) => {
    const pop = event.target.closest("[data-popout-tool]");
    const pin = event.target.closest("[data-pin-tool]");
    const go = event.target.closest("[data-open-tool]");
    if (pop) return window.wintShell?.popOutTool?.(pop.dataset.popoutTool);
    if (pin) return window.wintShell?.toggleToolPin?.(pin.dataset.pinTool);
    if (go) return window.wintShell?.openTool?.(go.dataset.openTool);
    const drive = event.target.closest("[data-disk-drive]");
    const tile = event.target.closest("[data-disk-path]");
    if (drive) choose(drive.dataset.diskDrive);
    else if (event.target.closest("[data-disk-retry]")) opened();
    else if (tile?.dataset.diskDir === "true") scan(tile.dataset.diskPath);
    else if (event.target.closest("[data-disk-change]")) { cancelScan(); ds.drive = null; ds.path = ""; ds.items = []; ds.history = []; dirty(); }
    else if (event.target.closest("[data-disk-back]") && ds.history.length) scan(ds.history.pop(), false);
  });
  host.addEventListener("contextmenu", (event) => {
    const tile = event.target.closest("[data-disk-path]");
    if (!tile) return;
    event.preventDefault();
    document.querySelector(".disk-context")?.remove();
    const path = tile.dataset.diskPath;
    const menu = document.createElement("div"); menu.className = "disk-context";
    menu.innerHTML = `<button type="button" data-act="files">${icon("folder_open")}Show in Files</button><button type="button" data-act="reveal">${icon("open_in_new")}Reveal in Explorer</button>`;
    menu.style.left = `${event.clientX}px`; menu.style.top = `${event.clientY}px`;
    menu.onclick = (click) => {
      const act = click.target.closest("[data-act]")?.dataset.act;
      if (act === "files") showInFiles(path, tile.dataset.diskDir === "true");
      else if (act === "reveal") invoke("open_in", { path, target: "reveal" });
      menu.remove();
    };
    document.body.appendChild(menu);
    setTimeout(() => document.addEventListener("click", () => menu.remove(), { once: true }), 0);
  });
  resumeScan();
  render();
}

/** A scan handed over from another window: show it as running, listen for
 *  it, and let the backend say whether it still is. */
function resumeScan() {
  if (!ds.scanning) return;
  window.wintWork?.beginWork("disk-scan", `Scanning ${ds.path}`, progressLine());
  if (!ds.wired) wire();
  watchScan();
}

function exportState(){return {drives:ds.drives,drive:ds.drive,path:ds.path,items:ds.items,scanning:ds.scanning,scanId:ds.scanId,scanToken:ds.scanToken,history:ds.history,skipped:ds.skipped,measured:ds.measured,total:ds.total,error:ds.error};}
// A restored scan stays "running" only until the backend is asked: the scan
// may still be going (its events carry the same token), may have finished
// while no window listened, or may be gone. watchScan finds out which.
function importState(state){if(!state)return;Object.assign(ds,state,{host:ds.host,wired:ds.wired,loadingDrives:false});if(ds.host){resumeScan();render();}}
window.wintDiskSpace = { mount, render, opened, confirmLeave, preparePopout, exportState, importState };
})();
