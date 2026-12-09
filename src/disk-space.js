(() => {
const invoke = window.__TAURI__.core.invoke;
const listen = window.__TAURI__.event.listen;
const ds = {
  jobs: [], host: null, drives: [], drive: null, path: "", items: [], scanning: false, scanId: null, scanToken: "",
  skipped: 0, measured: 0, total: 0, error: "", wired: false, loadingDrives: false,
  // When the folder on screen was measured (ms since the epoch).
  measuredAt: 0,
  // A resumed scan measures only what an interrupted one had not reached;
  // these are the entries it already had.
  knownItems: [], knownSkipped: 0,
  // Entries the running scan has listed but not finished measuring, with the
  // size counted so far. They are drawn as growing tiles until their real
  // size arrives.
  pending: [],
  restored: false,
};
// The treemap draws this many of the largest areas; the rest share one tile.
// A folder of thousands of files otherwise means thousands of tiles.
const MAX_TILES = 300;
const DAY_MS = 24 * 60 * 60 * 1000;
const TRANSFER_KEY = "wint.disk-space.popout.v1";
let popoutHandoff = false;
window.addEventListener("storage", (event) => {
  if (event.key === TRANSFER_KEY && event.newValue === null) popoutHandoff = false;
});
try {
  const transfer = JSON.parse(localStorage.getItem(TRANSFER_KEY) || "null");
  if (transfer && Date.now() - transfer.savedAt < 30000) {
    Object.assign(ds, transfer.state, { host: null, wired: false, loadingDrives: false, restored: true });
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
    localStorage.setItem(TRANSFER_KEY, JSON.stringify({ savedAt: Date.now(), state: exportState() }));
  } catch (_) { /* The pop-out can still open with an empty state. */ }
}
const bytes = (n) => {
  if (!n || n < 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.min(units.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
  return `${(n / 1024 ** i).toFixed(i > 2 ? 1 : 0)} ${units[i]}`;
};
const ago = (at) => {
  const minutes = Math.round((Date.now() - at) / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  return `${Math.round(minutes / 60)} h ago`;
};
const UNKNOWN_PATH = "?";
const REST_PATH = "?rest";
const samePath = (a, b) => String(a || "").replace(/[\\/]+$/, "").toLowerCase() === String(b || "").replace(/[\\/]+$/, "").toLowerCase();
/** The folder above `path`, or "" at the top of a drive. */
function parentOf(path) {
  const trimmed = String(path || "").replace(/[\\/]+$/, "");
  if (!trimmed || /^[A-Za-z]:$/.test(trimmed)) return "";
  const up = trimmed.replace(/[\\/][^\\/]*$/, "");
  if (up === trimmed) return "";
  return /^[A-Za-z]:$/.test(up) ? `${up}\\` : up;
}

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

/* ------------------------------------------------------------ the day cache

   What was measured is kept for 24 hours, on disk through the backend, so
   coming back to a folder shows it at once instead of scanning it again. A
   scan that was interrupted is kept too, marked incomplete, and coming back
   resumes it: only the entries it had not reached are measured. Refresh
   ignores the cache and measures everything again. */

let partialTimer = 0;
function cacheScan(complete) {
  if (!ds.path) return Promise.resolve();
  const scan = {
    path: ds.path, at: Math.round(complete ? Date.now() : (ds.measuredAt || Date.now())), complete,
    skipped: ds.skipped,
    children: ds.items.map(({ name, path, bytes: size, isDir }) => ({ name, path, bytes: Math.max(0, Math.round(size || 0)), isDir: !!isDir })),
  };
  return invoke("disk_space_cache_put", { scan, last: null }).catch(() => {});
}
/** While a scan runs, what it has measured so far is saved every few seconds,
 *  so closing WinT part way through loses at most that much. */
function cachePartialSoon() {
  if (partialTimer) return;
  partialTimer = setTimeout(() => { partialTimer = 0; if (ds.scanning && ds.items.length) cacheScan(false); }, 3000);
}
function saveLast() {
  if (!ds.drive || !ds.path) return;
  invoke("disk_space_cache_put", { scan: null, last: { drive: ds.drive.path, path: ds.path, history: [] } }).catch(() => {});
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
  // Back where it was last time, if that drive is still there.
  if (!ds.drive && !ds.restored) {
    ds.restored = true;
    const last = await invoke("disk_space_last").catch(() => null);
    const drive = last && ds.drives.find((x) => samePath(x.path, last.drive));
    if (drive && !ds.drive) { ds.drive = drive; go(last.path || drive.path); }
  }
}

async function wire() {
  ds.wired = true;
  // Folders still being measured. Files are measured as soon as they are
  // reached, so only folders are ever pending.
  await listen("disk-space:listed", ({ payload }) => {
    if (!ds.scanning || payload.token !== ds.scanToken) return;
    const have = new Set(ds.items.map((x) => x.path.toLowerCase()));
    ds.pending = payload.entries.filter((x) => !have.has(x.path.toLowerCase())).map((x) => ({ ...x, bytes: 0, isDir: true, measuring: true }));
    dirty();
  });
  await listen("disk-space:growing", ({ payload }) => {
    if (!ds.scanning || payload.token !== ds.scanToken || !ds.pending.length) return;
    const sizes = new Map(payload.sizes.map((x) => [x.path.toLowerCase(), x.bytes]));
    for (const entry of ds.pending) {
      const size = sizes.get(entry.path.toLowerCase());
      if (size !== undefined) entry.bytes = size;
    }
    window.wintWork?.updateWork("disk-scan", progressLine());
    dirty();
  });
  // Results come in batches, a few times a second, however many entries the
  // folder holds.
  await listen("disk-space:item", ({ payload }) => {
    if (!ds.scanning || payload.token !== ds.scanToken) return;
    if (ds.scanId === null) ds.scanId = payload.scanId;
    const batch = payload.items || [];
    if (ds.pending.length && batch.length) {
      const done = new Set(batch.map((x) => x.path.toLowerCase()));
      ds.pending = ds.pending.filter((x) => !done.has(x.path.toLowerCase()));
    }
    if (batch.length) {
      ds.items = ds.items.concat(batch);
      ds.items.sort((a, b) => b.bytes - a.bytes);
    }
    ds.skipped += payload.skipped || 0;
    ds.measured = Math.max(ds.measured, ds.knownItems.length + (payload.measured || 0));
    if (payload.total) ds.total = ds.knownItems.length + payload.total;
    window.wintWork?.updateWork("disk-scan", progressLine());
    cachePartialSoon();
    dirty();
    saveTransfer();
  });
  await listen("disk-space:done", ({ payload }) => {
    if (!ds.scanning || payload.token !== ds.scanToken) return;
    finish(payload);
  });
  await listen("explorer-delete:progress", ({ payload }) => {
    const job = ds.jobs.find((x) => x.token === payload.token);
    if (!job || job.state !== "running") return;
    Object.assign(job, {
      phase: payload.phase, filesDone: payload.filesDone, filesTotal: payload.filesTotal,
      bytesDone: payload.bytesDone, bytesTotal: payload.bytesTotal, current: payload.current || "",
    });
    window.wintWork?.updateWork(`disk-del:${job.token}`, jobLine(job));
    dirty();
  });
  await listen("explorer-delete:done", ({ payload }) => {
    const job = ds.jobs.find((x) => x.token === payload.token);
    if (!job || job.state !== "running") return;
    const failed = payload.results?.find((r) => r.error);
    const error = failed?.error || "";
    job.state = payload.stopped ? "stopped" : error ? "failed" : "done";
    job.error = payload.stopped ? "Stopped. Whatever was already deleted is gone." : error;
    job.needsAdmin = !payload.stopped && !!failed?.needsAdmin;
    window.wintWork?.endWork(`disk-del:${job.token}`);
    jobEnded(job);
  });
}

/** A delete job has ended, however it was run: tidy the treemap and the
 *  cache to match. */
function jobEnded(job) {
  // What is gone leaves the treemap. The folders above it are smaller now,
  // so their cached measurements are dropped, and this folder's is written
  // again without the item. A partial delete keeps its old size until the
  // next scan measures it.
  const removed = job.state === "done";
  if (removed) {
    ds.items = ds.items.filter((item) => !samePath(item.path, job.path));
    ds.knownItems = ds.knownItems.filter((item) => !samePath(item.path, job.path));
    setTimeout(() => { ds.jobs = ds.jobs.filter((x) => x !== job); dirty(); }, 8000);
  }
  invoke("disk_space_cache_forget", { path: job.path }).catch(() => {}).then(() => {
    if (removed && !ds.scanning && samePath(parentOf(job.path), ds.path)) cacheScan(true);
  });
  refreshDrives();
  dirty();
}

/** Run a refused delete again as administrator: one UAC prompt, then a
 *  hidden PowerShell removes what is left. */
async function deleteAsAdmin(token) {
  const job = ds.jobs.find((x) => x.token === token);
  if (!job || job.state === "running") return;
  Object.assign(job, { state: "running", phase: "admin", error: "", needsAdmin: false, current: "" });
  window.wintWork?.beginWork(`disk-del:${token}`, `Deleting ${job.name} as administrator`, "waiting for the Windows prompt");
  dirty();
  try {
    await invoke("explorer_delete_elevated", { path: job.path });
    job.state = "done";
  } catch (error) {
    job.state = "failed";
    job.error = String(error);
  }
  window.wintWork?.endWork(`disk-del:${token}`);
  jobEnded(job);
}

function progressLine() {
  const size = bytes(ds.items.reduce((n, x) => n + x.bytes, 0) + ds.pending.reduce((n, x) => n + x.bytes, 0));
  if (!ds.total) return `Listing ${ds.path}`;
  const still = ds.pending.length ? ` · still measuring ${ds.pending.slice(0, 3).map((x) => x.name).join(", ")}${ds.pending.length > 3 ? ` and ${ds.pending.length - 3} more` : ""}` : "";
  return `${ds.measured} / ${ds.total} areas measured · ${size} so far${still}`;
}

/** The scan has ended, by its own event or because the backend said so. */
function finish(done) {
  ds.scanning = false;
  ds.pending = [];
  ds.scanId = done.scanId ?? ds.scanId;
  ds.error = done.error || "";
  if (done.result) {
    // A resumed scan reports only what it measured itself; the entries the
    // interrupted run had already measured are added back.
    const merged = [...ds.knownItems, ...done.result.children];
    merged.sort((a, b) => b.bytes - a.bytes);
    ds.items = merged;
    ds.path = done.result.path;
    ds.skipped = ds.knownSkipped + done.result.skipped;
    ds.measured = ds.total = merged.length;
    ds.measuredAt = Date.now();
    cacheScan(true);
  } else if (ds.items.length) {
    cacheScan(false);
  }
  ds.knownItems = []; ds.knownSkipped = 0;
  window.wintWork?.endWork("disk-scan");
  dirty();
  saveTransfer();
  // "Unaccounted" is the drive's used space minus what was measured, so it
  // must be worked out from the drive as it is now.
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
    if (!status.known) finish({ error: "This scan stopped: another scan was started, or WinT was restarted. Opening the folder again resumes it." });
  }, 2000);
}

/** Stop the scan on screen, keeping what it measured as a partial result. */
function pauseScan(cancel = true) {
  if (!ds.scanning) return;
  if (ds.items.length) cacheScan(false);
  ds.scanning = false;
  ds.scanId = null;
  ds.scanToken = "";
  ds.knownItems = []; ds.knownSkipped = 0;
  ds.pending = [];
  if (cancel) invoke("disk_space_scan_cancel").catch(() => {});
  window.wintWork?.endWork("disk-scan");
}

/** Measure `ds.path`. With `resume`, the items already on screen are kept
 *  and the backend skips them. */
function startScan(resume) {
  ds.knownItems = resume ? ds.items.slice() : [];
  ds.knownSkipped = resume ? ds.skipped : 0;
  if (!resume) { ds.items = []; ds.skipped = 0; ds.measuredAt = Date.now(); }
  ds.measured = ds.knownItems.length; ds.total = 0; ds.pending = [];
  ds.error = ""; ds.scanning = true; ds.scanId = null;
  ds.scanToken = `${Date.now()}-${Math.random()}`;
  window.wintWork?.beginWork("disk-scan", `Scanning ${ds.path}`, resume ? `resuming after ${ds.knownItems.length} measured areas` : "listing what is in it");
  dirty();
  watchScan();
  const path = ds.path;
  const token = ds.scanToken;
  invoke("disk_space_scan_start", { path, token, known: resume ? ds.knownItems.map((x) => x.path) : null })
    .then((id) => { if (ds.scanToken === token && ds.scanId === null) ds.scanId = id; })
    .catch((error) => {
      if (ds.scanToken !== token) return;
      ds.scanning = false; ds.error = String(error);
      window.wintWork?.endWork("disk-scan"); dirty();
    });
}

/** Show `path`: from the day cache when it has it, resuming an interrupted
 *  scan, or scanning from scratch. `refresh` skips the cache. */
let goSeq = 0;
async function go(path, { refresh = false } = {}) {
  const seq = ++goSeq;
  // Starting a scan supersedes the old one in the backend. A separate cancel
  // could arrive after the new start and stop it, so it is sent only when no
  // scan follows.
  const wasScanning = ds.scanning;
  pauseScan(false);
  ds.path = path; ds.items = []; ds.skipped = 0; ds.measured = 0; ds.total = 0; ds.error = ""; ds.measuredAt = 0;
  dirty();
  saveLast();
  if (refresh) invoke("disk_space_cache_forget", { path }).catch(() => {});
  const cached = refresh ? null : await invoke("disk_space_cache_get", { path }).catch(() => null);
  if (seq !== goSeq) return;
  if (cached && Date.now() - cached.at < DAY_MS) {
    ds.items = cached.children.slice().sort((a, b) => b.bytes - a.bytes);
    ds.skipped = cached.skipped;
    ds.measuredAt = cached.at;
    if (cached.complete) {
      if (wasScanning) invoke("disk_space_scan_cancel").catch(() => {});
      ds.measured = ds.total = ds.items.length;
      dirty();
      saveTransfer();
      return;
    }
    return startScan(true);
  }
  startScan(false);
}

function goUp() {
  const up = parentOf(ds.path);
  if (!ds.drive || !up) return false;
  go(up);
  return true;
}

// Leaving the tool does not stop a scan: it keeps measuring, and coming back
// shows how far it got. If WinT closes first, the partial result is in the
// cache and opening the folder again resumes it.
function confirmLeave() { return true; }

function preparePopout() {
  popoutHandoff = true;
  writeTransfer();
}

function choose(path) {
  ds.drive = ds.drives.find((drive) => drive.path === path) || null;
  go(path);
}

// The space a finished drive scan could not account for: the drive's used
// bytes minus everything measured. Windows keeps a lot where a scan cannot
// look - pagefile and hiberfil, shadow copies in System Volume Information,
// the file system's own tables, folders this account is denied - and a
// treemap that leaves it out makes the drive look emptier than it is.
function unaccounted(measured) {
  if (ds.scanning || !ds.drive || !samePath(ds.path, ds.drive.path)) return 0;
  const used = ds.drive.totalBytes - ds.drive.freeBytes;
  const rest = used - measured;
  return rest > Math.max(256 * 1024 ** 2, used * 0.002) ? rest : 0;
}

/* ---------------------------------------------------------- deleting

   Each delete is a job with its own progress bar, like a torrent: the files
   are counted first, then deleted one by one. Nothing goes to the Recycle
   Bin, so every delete is confirmed first and says so. */

// Folders and files Windows needs. They get no delete button at the top of a
// drive, where deleting one breaks the system rather than freeing space.
const PROTECTED = new Set(["windows", "program files", "program files (x86)", "programdata", "users", "$recycle.bin",
  "system volume information", "recovery", "boot", "efi", "pagefile.sys", "hiberfil.sys", "swapfile.sys", "bootmgr", "$windows.~bt", "$windows.~ws"]);
function deletable(item) {
  if (!item?.path || item.path.startsWith("?")) return false;
  const atRoot = /^[A-Za-z]:\\?$/.test(parentOf(item.path));
  return !(atRoot && PROTECTED.has(String(item.name).toLowerCase()));
}
function jobFor(path) { return ds.jobs.find((job) => job.state === "running" && samePath(job.path, path)); }
function jobLine(job) {
  if (job.phase === "admin") return `Deleting as administrator · answer the Windows prompt`;
  if (job.phase === "counting") return `Counting files in ${job.name} · ${job.filesTotal} so far`;
  return job.filesTotal ? `${job.filesDone} / ${job.filesTotal} files · ${bytes(job.bytesDone)} of ${bytes(job.bytesTotal)}` : `Deleting ${job.name}`;
}
async function askDelete(path) {
  const item = ds.items.find((x) => samePath(x.path, path));
  if (!item || !deletable(item) || jobFor(path) || !window.wintConfirm) return;
  const ok = await window.wintConfirm({
    title: `Delete ${item.name} permanently?`,
    message: `${item.path} · ${bytes(item.bytes)}${item.isDir ? " · the folder and everything in it" : ""}. It does not go to the Recycle Bin and cannot be undone.`,
    confirmLabel: "Delete permanently",
    cancelLabel: "Keep it",
    icon: "delete_forever",
    tone: "danger",
  });
  if (ok !== true) return;
  if (!ds.wired) await wire();
  const token = `disk-del-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const job = { token, path: item.path, name: item.name, size: item.bytes, state: "running", phase: "counting", filesDone: 0, filesTotal: 0, bytesDone: 0, bytesTotal: 0, current: "", error: "" };
  ds.jobs.push(job);
  window.wintWork?.beginWork(`disk-del:${token}`, `Deleting ${item.name}`, "counting files");
  dirty();
  try {
    await invoke("explorer_delete_start", { token, items: [{ path: item.path, recycle: false }] });
  } catch (error) {
    job.state = "failed";
    job.error = String(error);
    window.wintWork?.endWork(`disk-del:${token}`);
    dirty();
  }
}
function renderJobs() {
  return ds.jobs.map((job) => {
    const pct = job.state === "done" ? 100 : job.bytesTotal ? Math.min(100, (job.bytesDone / job.bytesTotal) * 100) : 0;
    const counting = job.state === "running" && (job.phase === "counting" || job.phase === "admin");
    const status = job.state === "running" ? jobLine(job)
      : job.state === "done" ? `Deleted · ${bytes(job.bytesTotal || job.size)} freed`
      : job.error;
    return `<div class="disk-job ${job.state}">
      <span class="disk-job-name">${icon(job.state === "done" ? "check_circle" : job.state === "running" ? "delete" : "error")}<strong title="${esc(job.path)}">${esc(job.name)}</strong></span>
      <span class="disk-job-bar${counting ? " counting" : ""}"><b style="width:${pct}%"></b></span>
      <small title="${esc(job.current || status)}">${esc(status)}</small>
      ${job.state === "running" && job.phase === "admin" ? ""
        : job.state === "running"
        ? `<button type="button" class="btn disk-job-btn" data-disk-del-stop="${esc(job.token)}">${icon("stop")}Stop</button>`
        : `${job.needsAdmin ? `<button type="button" class="btn disk-job-btn" data-disk-del-admin="${esc(job.token)}">${icon("admin_panel_settings")}Delete as administrator</button>` : ""}<button type="button" class="disk-job-x" data-disk-del-dismiss="${esc(job.token)}" aria-label="Remove from the list">${icon("close")}</button>`}
    </div>`;
  }).join("");
}

/* ---------------------------------------------------------- drawing

   The frame is built once and every redraw writes into it. Tiles are kept
   per path and only moved or relabelled, never replaced: a tile replaced
   between press and release swallows the click, and one replaced under the
   pointer loses its hover, which is where its delete button shows. */

const tiles = new Map();
let frameMode = "";
function setHtml(node, html) { if (node && node.__html !== html) { node.__html = html; node.innerHTML = html; } }
function setText(node, text) { if (node && node.textContent !== text) node.textContent = text; }

function buildFrame(mode) {
  frameMode = mode;
  tiles.clear();
  const section = window.wintShell?.sectionName?.("disk-space") || "";
  const head = `<header class="tool-head"><button class="btn back tool-back" type="button" data-open-tool="overview">${icon("arrow_back")}Back</button><span class="tool-plate">${icon("hard_drive")}</span><span class="tool-title">${section ? `<span class="tool-crumb" data-section="windows">${esc(section)}<i aria-hidden="true">›</i></span>` : ""}<strong>Disk space</strong><small>choose a drive, then click any folder to drill down</small></span><button class="tool-popout" type="button" data-popout-tool="disk-space"></button><button class="tool-pin" type="button" data-pin-tool="disk-space"></button><button class="tool-close" type="button" data-open-tool="overview">${icon("close")}</button></header>`;
  const body = mode === "choose"
    ? `<section class="disk-choose"><div><span class="disk-hero">${icon("donut_large")}</span><h2>Choose one drive to scan</h2><p>Nothing is read until you choose. Areas appear in the diagram while the scan is still running.</p></div><div class="disk-drives" data-disk-drives></div></section>`
    : `<section class="disk-work"><div class="disk-toolbar"><button class="btn" type="button" data-disk-up title="One folder up · mouse back button or Backspace">${icon("arrow_upward")}Up</button><span class="disk-path mono" data-disk-pathline></span><span class="disk-total" data-disk-total></span><span class="disk-when" data-disk-when></span><button class="btn" type="button" data-disk-refresh title="Measure this folder again">${icon("refresh")}Refresh</button><button class="btn" type="button" data-disk-change>${icon("swap_horiz")}Drive</button></div>
      <div class="disk-error" data-disk-error hidden></div>
      <div class="disk-treemap" data-disk-map><div class="disk-empty" data-disk-empty hidden>This folder is empty, or its contents could not be read.</div></div>
      <section class="disk-jobs" data-disk-jobs aria-label="Deletes" hidden></section>
      <footer class="disk-foot"><span>${icon("mouse")}Click a folder to open it · mouse back goes up</span><span>${icon("right_click")}Right-click for Files, Explorer or delete</span><span data-disk-skipped></span><span class="disk-scan-status" data-disk-scanline hidden><i></i><em></em></span></footer></section>`;
  ds.host.innerHTML = head + body;
}

function render() {
  if (!ds.host) return;
  const mode = ds.drive ? "work" : "choose";
  if (frameMode !== mode || !ds.host.firstChild) buildFrame(mode);
  const pin = ds.host.querySelector('.tool-pin[data-pin-tool="disk-space"]');
  const pop = ds.host.querySelector('.tool-popout[data-popout-tool="disk-space"]');
  if (pin) {
    const on = !!window.wintShell?.isToolPinned?.("disk-space");
    pin.classList.toggle("on", on); pin.setAttribute("aria-pressed", String(on));
    setHtml(pin, `${icon("push_pin")}${on ? "Pinned" : "Pin"}`);
  }
  if (pop) {
    const out = !!window.wintShell?.isToolPopped?.("disk-space");
    pop.classList.toggle("on", out);
    setHtml(pop, `${icon("open_in_new")}${out ? "Show window" : "Pop out"}`);
  }
  if (mode === "choose") renderChoose();
  else renderWork();
}

function renderChoose() {
  const options = ds.drives.map((drive) => `<button type="button" class="disk-drive" data-disk-drive="${esc(drive.path)}">
    <span>${icon("hard_drive")}<strong>${esc(drive.label)}</strong></span><b>${bytes(drive.totalBytes - drive.freeBytes)} used</b>
    <i><em style="width:${drive.totalBytes ? ((drive.totalBytes - drive.freeBytes) / drive.totalBytes) * 100 : 0}%"></em></i><small>${bytes(drive.freeBytes)} free of ${bytes(drive.totalBytes)}</small></button>`).join("");
  setHtml(ds.host.querySelector("[data-disk-drives]"), options || (ds.loadingDrives
    ? `<div class="disk-loading">${icon("progress_activity")}<span><strong>Reading available drives</strong><small>Asking Windows which local disks are ready.</small></span></div>`
    : `<div class="disk-empty"><p>${esc(ds.error || "No fixed or removable drives were found.")}</p><button class="btn" type="button" data-disk-retry>${icon("refresh")}Retry</button></div>`));
}

function renderWork() {
  const measured = ds.items.reduce((sum, item) => sum + item.bytes, 0);
  const unknown = unaccounted(measured);
  ds.host.querySelector("[data-disk-up]").disabled = !parentOf(ds.path);
  setText(ds.host.querySelector("[data-disk-pathline]"), ds.path);
  const growing = ds.pending.reduce((sum, item) => sum + item.bytes, 0);
  setHtml(ds.host.querySelector("[data-disk-total]"), `${ds.scanning ? `${icon("progress_activity")} Scanning · ${ds.total ? `${ds.measured} / ${ds.total} · ` : "listing · "}` : ""}${ds.items.length} items · ${bytes(measured + growing)}${ds.pending.length ? " so far" : ""}${unknown ? ` · ${bytes(unknown)} unaccounted` : ""}`);
  const when = ds.host.querySelector("[data-disk-when]");
  setText(when, ds.scanning || !ds.measuredAt ? "" : `Measured ${ago(ds.measuredAt)}`);
  when.title = ds.measuredAt ? `Measured ${new Date(ds.measuredAt).toLocaleString()}. Kept for 24 hours; Refresh measures again.` : "";
  const error = ds.host.querySelector("[data-disk-error]");
  error.hidden = !ds.error;
  setHtml(error, ds.error ? `${icon("error")} ${esc(ds.error)}` : "");
  const map = ds.host.querySelector("[data-disk-map]");
  map.classList.toggle("scanning", ds.scanning);
  drawTiles(map, unknown);
  ds.host.querySelector("[data-disk-empty]").hidden = ds.scanning || ds.items.length > 0;
  const jobs = ds.host.querySelector("[data-disk-jobs]");
  jobs.hidden = !ds.jobs.length;
  setHtml(jobs, renderJobs());
  setHtml(ds.host.querySelector("[data-disk-skipped]"), ds.skipped ? `${icon("warning")}${ds.skipped} protected areas skipped` : "");
  const line = ds.host.querySelector("[data-disk-scanline]");
  line.hidden = !ds.scanning;
  setText(line.querySelector("em"), ds.scanning ? progressLine() : "");
}

function drawTiles(map, unknown) {
  const largest = ds.items.slice(0, MAX_TILES);
  const rest = ds.items.slice(MAX_TILES);
  const shown = [
    ...largest,
    ...(rest.length ? [{ path: REST_PATH, name: `${rest.length} smaller items`, bytes: rest.reduce((sum, item) => sum + item.bytes, 0), isDir: false }] : []),
    ...(unknown ? [{ path: UNKNOWN_PATH, name: "Unaccounted", bytes: unknown, isDir: false }] : []),
    ...ds.pending.slice().sort((a, b) => b.bytes - a.bytes).slice(0, MAX_TILES),
  ].sort((a, b) => b.bytes - a.bytes);
  const rects = treemap(shown);
  const keep = new Set();
  // A tile's colour follows its path, not its place in the order, so tiles
  // that grow past each other while being measured keep their colours.
  const tone = (key) => { let h = 0; for (let i = 0; i < key.length; i += 1) h = (h * 31 + key.charCodeAt(i)) | 0; return Math.abs(h) % 8; };
  shown.forEach((item) => {
    const key = item.path.toLowerCase();
    keep.add(key);
    let tile = tiles.get(key);
    if (!tile) {
      tile = document.createElement("div");
      tiles.set(key, tile);
      map.appendChild(tile);
    }
    const rect = rects.get(item.path) || { x: 0, y: 0, width: 0, height: 0 };
    const tiny = rect.width * rect.height < 80;
    const special = item.path === UNKNOWN_PATH || item.path === REST_PATH;
    const busy = !special && !!jobFor(item.path);
    const measuring = !!item.measuring;
    const canDelete = !special && !measuring && deletable(item) && !busy && !tiny;
    const cls = `disk-tile${special ? " disk-unknown" : ` tone-${tone(key)}`}${tiny ? " tiny" : ""}${busy ? " deleting" : ""}${measuring ? " measuring" : ""}`;
    if (tile.className !== cls) tile.className = cls;
    const css = `left:${rect.x}%;top:${rect.y}%;width:${rect.width}%;height:${rect.height}%`;
    if (tile.__css !== css) { tile.__css = css; tile.style.cssText = css; }
    let title;
    if (special) {
      if (tile.hasAttribute("role")) { tile.removeAttribute("role"); tile.removeAttribute("tabindex"); delete tile.dataset.diskPath; delete tile.dataset.diskDir; }
      title = item.path === UNKNOWN_PATH
        ? `Used on the drive but not found by the scan: pagefile, hibernation file, shadow copies, file system tables and folders Windows would not let this account read · ${bytes(item.bytes)}`
        : `${item.name} that are not drawn one by one · ${bytes(item.bytes)}`;
    } else {
      if (!tile.hasAttribute("role")) { tile.setAttribute("role", "button"); tile.tabIndex = 0; }
      tile.dataset.diskPath = item.path; tile.dataset.diskDir = String(!!item.isDir);
      title = `${item.path} · ${measuring ? `${bytes(item.bytes)} so far, still measuring` : bytes(item.bytes)}${busy ? " · being deleted" : ""}`;
    }
    if (tile.title !== title) tile.title = title;
    const glyph = item.path === UNKNOWN_PATH ? "help" : item.path === REST_PATH ? "more_horiz" : item.isDir ? "folder" : "draft";
    setHtml(tile, `<span>${icon(glyph)}<strong>${esc(item.name)}</strong></span><b>${measuring ? `${item.bytes ? bytes(item.bytes) : "measuring"}${item.bytes ? " so far" : ""}` : bytes(item.bytes)}</b>${canDelete
      ? `<button type="button" class="disk-del" data-disk-delete="${esc(item.path)}" title="Delete ${esc(item.name)} permanently" aria-label="Delete ${esc(item.name)} permanently">${icon("delete")}</button>` : ""}`);
  });
  for (const [key, tile] of tiles) {
    if (!keep.has(key)) { tile.remove(); tiles.delete(key); }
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

function visible() {
  return !!ds.host && ds.host.isConnected && !ds.host.closest("[hidden]") && ds.host.offsetParent !== null;
}

function mount(host) {
  ds.host = host;
  frameMode = "";
  host.addEventListener("click", (event) => {
    const pop = event.target.closest("[data-popout-tool]");
    const pin = event.target.closest("[data-pin-tool]");
    const open = event.target.closest("[data-open-tool]");
    if (pop) return window.wintShell?.popOutTool?.(pop.dataset.popoutTool);
    if (pin) return window.wintShell?.toggleToolPin?.(pin.dataset.pinTool);
    if (open) return window.wintShell?.openTool?.(open.dataset.openTool);
    const del = event.target.closest("[data-disk-delete]");
    if (del) return askDelete(del.dataset.diskDelete);
    const stop = event.target.closest("[data-disk-del-stop]");
    if (stop) return invoke("explorer_delete_cancel", { token: stop.dataset.diskDelStop }).catch(() => {});
    const admin = event.target.closest("[data-disk-del-admin]");
    if (admin) return deleteAsAdmin(admin.dataset.diskDelAdmin);
    const dismiss = event.target.closest("[data-disk-del-dismiss]");
    if (dismiss) { ds.jobs = ds.jobs.filter((job) => job.token !== dismiss.dataset.diskDelDismiss); return dirty(); }
    const drive = event.target.closest("[data-disk-drive]");
    if (drive) return choose(drive.dataset.diskDrive);
    if (event.target.closest("[data-disk-retry]")) return opened();
    if (event.target.closest("[data-disk-refresh]")) return go(ds.path, { refresh: true });
    if (event.target.closest("[data-disk-up]")) return goUp();
    if (event.target.closest("[data-disk-change]")) { pauseScan(); ds.drive = null; ds.path = ""; ds.items = []; ds.measuredAt = 0; return dirty(); }
    const tile = event.target.closest("[data-disk-path]");
    if (tile?.dataset.diskDir === "true" && !tile.classList.contains("deleting")) go(tile.dataset.diskPath);
  });
  // Tiles are not buttons (each holds a delete button), so the keyboard is
  // wired here: Enter or Space opens a folder, Delete asks to delete it,
  // Backspace goes up.
  host.addEventListener("keydown", (event) => {
    if (event.key === "Backspace" && !event.target.closest?.("input,textarea,[contenteditable]")) {
      if (goUp()) event.preventDefault();
      return;
    }
    const tile = event.target.closest?.(".disk-tile[data-disk-path]");
    if (!tile || event.target !== tile) return;
    if (event.key === "Enter" || event.key === " ") { event.preventDefault(); tile.click(); }
    else if (event.key === "Delete") { event.preventDefault(); askDelete(tile.dataset.diskPath); }
  });
  host.addEventListener("contextmenu", (event) => {
    const tile = event.target.closest("[data-disk-path]");
    if (!tile) return;
    event.preventDefault();
    document.querySelector(".disk-context")?.remove();
    const path = tile.dataset.diskPath;
    const isDir = tile.dataset.diskDir === "true";
    const canDelete = deletable(ds.items.find((x) => samePath(x.path, path))) && !jobFor(path);
    const menu = document.createElement("div"); menu.className = "disk-context";
    menu.innerHTML = `<button type="button" data-act="files">${icon("folder_open")}Show in Files</button><button type="button" data-act="reveal">${icon("open_in_new")}Reveal in Explorer</button>${canDelete ? `<button type="button" data-act="delete" class="danger">${icon("delete_forever")}Delete permanently…</button>` : ""}`;
    menu.style.left = `${event.clientX}px`; menu.style.top = `${event.clientY}px`;
    menu.onclick = (click) => {
      const act = click.target.closest("[data-act]")?.dataset.act;
      if (act === "files") showInFiles(path, isDir);
      else if (act === "reveal") invoke("open_in", { path, target: "reveal" });
      else if (act === "delete") askDelete(path);
      menu.remove();
    };
    document.body.appendChild(menu);
    setTimeout(() => document.addEventListener("click", () => menu.remove(), { once: true }), 0);
  });
  resumeScan();
  render();
}

// The mouse's back button goes one folder up. It is caught on the window in
// the capture phase, before the shell's own back handler on the document
// (which would leave the tool), and only when there is a folder above; at the
// top of a drive the shell's handler takes it as usual.
for (const type of ["mousedown", "mouseup", "auxclick"]) {
  window.addEventListener(type, (event) => {
    if (event.button !== 3 || !visible() || !ds.drive || !parentOf(ds.path)) return;
    event.preventDefault();
    event.stopPropagation();
    if (type === "mouseup") goUp();
  }, true);
}

/** A scan handed over from another window: show it as running, listen for
 *  it, and let the backend say whether it still is. */
function resumeScan() {
  if (!ds.scanning) return;
  window.wintWork?.beginWork("disk-scan", `Scanning ${ds.path}`, progressLine());
  if (!ds.wired) wire();
  watchScan();
}

function exportState() {
  return {
    drives: ds.drives, drive: ds.drive, path: ds.path, items: ds.items, scanning: ds.scanning, scanId: ds.scanId, scanToken: ds.scanToken,
    skipped: ds.skipped, measured: ds.measured, total: ds.total, error: ds.error, measuredAt: ds.measuredAt,
    knownItems: ds.knownItems, knownSkipped: ds.knownSkipped, pending: ds.pending,
  };
}
// A restored scan stays "running" only until the backend is asked: the scan
// may still be going (its events carry the same token), may have finished
// while no window listened, or may be gone. watchScan finds out which.
function importState(state) {
  if (!state) return;
  Object.assign(ds, state, { host: ds.host, wired: ds.wired, loadingDrives: false, restored: true });
  if (ds.host) { resumeScan(); render(); }
}
window.wintDiskSpace = { mount, render, opened, confirmLeave, preparePopout, exportState, importState };
})();
