(() => {
  "use strict";
  const invoke = window.__TAURI__.core.invoke;
  const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const icon = (name) => window.wintShell?.icon?.(name) || `<span class="ms" aria-hidden="true">${name}</span>`;
  const catalog = [
    { id: "security-audit", name: "PC Detective", icon: "shield", hint: "an agent sweeps what starts, runs and listens, works out where anything odd came from, and fixes what you approve", keywords: "custom question ask your own words free text prompt anything what is this why is this happening look into investigate this for me detective pc detective inspector inspect inspection investigator investigation investigate detect detection sleuth examiner examine diagnose diagnosis forensics security sweep audit scan scanner check checkup health inspection review posture hardening malware virus spyware adware trojan worm rootkit keylogger stealer miner ransomware infection infected compromised hacked breach intrusion attack backdoor startup autostart autorun autoruns startup programs run key runonce registry scheduled task tasks schtasks services winlogon ifeo wmi subscription persistence running processes process unsigned signature signed publisher certificate authenticode browser extension extensions chrome edge firefox addon add-on plugin installed software programs apps uninstall version outdated end of life remote access rdp remote desktop winrm ssh vnc firewall port listening exposed defender antivirus av real-time protection definitions exclusions threat history quarantine where did this come from origin provenance trace download downloaded zone identifier prefetch event log forensics forensic incident response ir threat hunting hunt suspicious unknown program strange weird why is my pc slow popups ads something running i did not install investigate fix remediate disable kill stop end process remove entry quarantine undo agent ai claude codex gemini copilot cursor administrator elevated powershell stall stalls freeze freezes stutter mouse lag dpc driver latency diagnose stalls" },
    { id: "help", name: "Help", icon: "help", hint: "project commands, application commands, and available tools", keywords: "help guide guides docs documentation manual readme ? about faq how to getting started what can commands run terminal pull code explorer tools shortcuts keyboard hotkeys" },
    { id: "cli", name: "CLI", icon: "terminal", hint: "use every headless WinT command from any terminal", keywords: "cli command line commandline terminal console shell powershell pwsh cmd bash headless script scripting automation arguments flags json output scan git dns ports help docs wint exe" },
    { id: "events", name: "Event log", icon: "receipt_long", hint: "filter Windows events as they arrive", keywords: "event events viewer eventvwr log logs evtx application system security setup errors warnings critical crash audit login source id level filter regex stream live follow windows log" },
    { id: "registry", name: "Registry", icon: "database", hint: "browse and carefully edit registry values", keywords: "registry regedit reg hive hkey hkcu hklm hkcr hkey_current_user hkey keys value values dword qword string expand binary edit browse search environment run startup uninstall" },
    { id: "system", name: "PATH and environment", icon: "tune", hint: "audit PATH and environment variables", keywords: "system path %path% environment variable variables env envvar user machine system-wide missing broken duplicate order folders directories not recognized command not found diagnostics audit" },
    { id: "log-tail", name: "Log tail", icon: "subject", hint: "follow the newest lines in any local log file", keywords: "log tail logs follow file live stream watch monitor grep filter search lines output text last newest realtime" },
    { id: "lock-inspector", name: "Lock inspector", icon: "lock_open", hint: "find processes holding a file or folder", keywords: "lock locked file folder handle handles process who holds using delete remove rename move in use cannot access being used by another sharing violation access denied unlock close restart manager" },
    { id: "notepad", name: "Notepad", icon: "edit_note", hint: "plain text notes in tabs down the side, saved as you type", keywords: "notepad note notes text plain text txt scratch scratchpad jot write writing memo memos draft editor edit type paste quick note sticky tabs autosave save open file" },
    { id: "clipboard", name: "Clipboard history", icon: "content_paste", hint: "everything you copy, recorded from startup — search, pin, restore, forget", keywords: "clipboard clip clips history copied copy cut paste buffer text links urls code snippets search restore pin forget clear earlier" },
    { id: "screenshot", name: "Screenshot", icon: "screenshot_region", hint: "one shortcut, drag over part of the screen, and it is on the clipboard - or open it to crop, add arrows, circles, highlights and text", keywords: "screenshot screen shot capture snip snipping tool snip and sketch print screen prtscn printscreen grab region area select selection crop clipboard copy paste image picture png annotate annotation markup mark up arrow circle ellipse highlight highlighter marker text label editor edit draw greenshot sharex lightshot snagit" },
    { id: "stall-watch", name: "Input Stall Watch", icon: "mouse", hint: "catch the moments the mouse or the whole PC freezes, and see what caused them", keywords: "mouse freeze freezes frozen stutter stutters lag laggy hitch hiccup slow pointer cursor jumps jumping sticks sticky input stall stalls latency dpc interrupt isr driver latencymon diagnose diagnostics monitor watch background paging hard faults cpu spike wireless receiver usb power saving hook" },
    { id: "focus-mode", name: "Focus mode", icon: "shield_lock", hint: "one press or shortcut hides the windows you choose - gone from the taskbar, not just minimized - and the next brings them back", keywords: "focus mode panic boss key hide windows hidden taskbar alt tab privacy distraction distractions screen share sharing presentation quick hide stealth chrome discord youtube games" },
    { id: "keep-awake", name: "Keep awake", icon: "coffee", hint: "keep Windows and the display awake for as long as you need", keywords: "keep awake stay awake sleep no sleep power display screen monitor timeout screensaver lock idle prevent caffeine caffeinate insomnia presentation meeting build download transfer render chat presence away status active green jiggle nudge mouse mover pointer idle timer stay active schedule scheduled hours weekdays weekends working hours 9 to 5 automatic recurring daily" },
    { id: "health", name: "App health", icon: "monitor_heart", hint: "what WinT itself was doing when it stopped answering - freezes, slow calls and panics, as they happen", keywords: "health diagnostics diagnose debug log logs logging freeze froze frozen hang hung hangs unresponsive not responding stuck stall stalls lag slow sluggish spinning beachball crash crashed crashing exception panic error stack trace backtrace watchdog heartbeat main thread ui thread blocked deadlock performance profiling timing what happened why did it freeze report bug troubleshoot troubleshooting zip send logs crash logs crash report support developer collect" },
    { id: "startup", name: "Startup and tray", icon: "rocket_launch", hint: "what starts with Windows and what sits in the tray - where each icon comes from, and the switch that stops it coming back", keywords: "startup start up autostart auto start autorun auto-run autoruns boot login logon sign in run key runonce registry hkcu hklm startup folder shell:startup task manager msconfig startup apps startup programs launch on login slow boot slow startup boot time disable enable turn off stop prevent block remove delete tray system tray notification area notification icons hidden icons overflow chevron icon icons background app apps background programs running silently what is this program where did it come from origin trace who started it discord steam onedrive teams spotify nordvpn greenshot docker updater helper agent daemon bloat bloatware" },
    { id: "sidebar", name: "Docked sidebar", icon: "dock_to_right", hint: "a rail docked to the edge of the screen that Windows reserves room for, with the real taskbar out of the way", keywords: "sidebar side bar rail dock docked appbar app bar taskbar task bar replacement replace edge left right screen edge reserve work area maximize maximized under behind overlap always on top topmost launcher launch bar shortcuts autohide auto-hide auto hide hidden explorer shell desktop" },
    { id: "torrents", name: "Torrents", icon: "download", hint: "magnet links and .torrent files, downloaded by an engine that runs in its own process so a stalled tracker can never freeze WinT", keywords: "torrent torrents bittorrent bit torrent magnet magnet link .torrent torrent file download downloads downloading seed seeding seeder leech leecher peer peers swarm tracker trackers dht announce piece pieces hash check rehash ratio upload uploading share sharing p2p peer to peer client qbittorrent utorrent transmission deluge rtorrent rqbit libtorrent iso linux distro ubuntu debian archive queue priority limit throttle speed limit bandwidth cap pause resume stop start remove delete files folder save location eta progress" },
    { id: "speed-test", name: "Speed test", icon: "network_check", hint: "what the line can actually carry, what this PC is using of it right now, and whether it stays responsive when it is full", keywords: "speed test speedtest internet speed connection bandwidth throughput mbps mb/s megabit download upload up down latency ping round trip rtt jitter lag laggy slow internet slow wifi slow connection is my internet slow how fast is my internet measure benchmark check test line link isp provider contract gigabit fiber fibre dsl cable 5g router modem bufferbloat buffer bloat congestion saturated full line video call zoom teams stutter game ping spike network usage monitor meter live traffic adapter nic who is using my bandwidth what is using my internet" },
    { id: "browser", name: "Link router", icon: "alt_route", hint: "WinT takes every link Windows opens and sends it to the browser and profile you chose for that site — and asks when the site is new", keywords: "browser browsers default browser web browser link links url urls http https open with route router routing rule rules redirect send site domain host subdomain profile profiles chrome google chrome edge microsoft edge msedge firefox mozilla brave vivaldi opera librewolf waterfox zen floorp thorium chromium work profile personal profile second profile account accounts separate profile switch switcher choose picker ask prompt which browser default apps set default make default association associations urlassociations startmenuinternet userchoice registry teams slack outlook email link opens in wrong browser always opens wrong browser keep work and personal separate incognito"  },
    { id: "disk-check", name: "Disk check", icon: "hard_drive", hint: "runs Windows' own chkdsk and turns its one rewritten console line into stages, a percentage and a verdict", keywords: "chkdsk check disk checkdisk disk check scandisk scan disk drive volume ntfs fat32 exfat file system filesystem corruption corrupt errors bad sector sectors bad blocks repair fix fsck integrity verify verification health smart failing drive dying disk cannot read file unreadable crc error data error cyclic redundancy chkdsk /scan /f /r /spotfix online scan spot fix index security descriptors usn journal orphan file records volume bitmap c: d: e: hard drive ssd hdd partition" },
    { id: "time-tracker", name: "Time tracker", icon: "schedule", hint: "local time by application and window title", keywords: "time tracker tracking activity active window title productivity apps applications usage screen time hours focus idle away log history what did i do local private" },
  ];
  const repairTools = [
    ["audio", "Restart audio", "graphic_eq", "Restarts Windows Audio and its endpoint builder.", "Restart audio"],
    ["swap", "Sound", "swap_calls", "Pick the default playback or recording device, set its volume and mute it.", "Set default"],
    ["gpu", "Reset GPU and display", "monitor", "Signals the display driver reset shortcut. The screen may blank.", "Reset display"],
    ["bounds", "Recover off-screen windows", "picture_in_picture", "Finds windows stranded off every screen - or with only a sliver left on one - and moves the chosen one back into view.", "Inspect windows"],
    ["net", "Reset network stack", "cleaning_services", "Flushes DNS, resets Winsock and ARP, then renews DHCP.", "Purge network"],
    ["wifi", "Reset Wi-Fi", "wifi", "Asks for administrator once, then bounces the chosen connection, flushes DNS and ARP, renews the DHCP lease, and reports which resolver still answers.", "Choose connection"],
    ["radio", "Power-cycle adapters", "wifi_tethering", "Lists network adapters and Bluetooth devices, then restarts only the selected one.", "Choose device"],
    ["usb", "Re-detect USB", "usb", "Lists present USB devices and asks Plug and Play to restart the selected device.", "Choose USB device"],
    ["shell", "Clear shell cache", "desktop_windows", "Restarts Explorer, removes icon and thumbnail caches, and pulls every stranded window back onto a screen.", "Restart shell"],
    ["spooler", "Clear print queue", "print", "Stops the spooler, removes queued jobs, and starts it again.", "Clear print queue"],
  ];
  /** What each repair answers to besides its name - mostly the symptom that
   *  sends you looking for it, since nobody searches for "bouncer". */
  const repairKeywords = {
    audio: "audio sound no sound silent silence speakers headphones headset mute crackling stutter distorted playback device audiosrv endpoint builder restart bounce",
    swap: "sound device switcher swap change default playback recording output input speakers headphones headset microphone mic monitor hdmi console multimedia communications",
    gpu: "gpu graphics display driver reset restart screen frozen freeze black blank flicker artefacts artifacts glitch stuck monitor nvidia amd intel recover",
    bounds: "window bounds offscreen off-screen off screen lost missing window disappeared invisible cannot see nowhere outside monitor second screen unplugged undocked move back recover reposition restore",
    net: "network stack purge reset flush dns winsock arp dhcp renew release ipconfig internet connection no internet cannot connect broken networking repair",
    wifi: "wifi wi-fi wireless internet connection dropout drops intermittent offline no internet dhcp dns resolver adapter reconnect reset bounce nameserver hotspot",
    radio: "adapter bluetooth radio power cycle restart disable enable nic wireless ethernet device pair pairing not connecting airplane mode",
    usb: "usb hub port device not recognized unknown device reconnect replug plug and play re-enumerate restart peripheral mouse keyboard drive dock",
    shell: "explorer shell restart taskbar desktop frozen hung not responding refresh icon cache thumbnail cache broken icons blank icons start menu",
    spooler: "print spooler printer printing queue stuck jam jammed jobs clear cancel not printing restart service",
  };
  for (const [id, name, glyph, detail] of repairTools) catalog.push({
    id: `repair-${id}`, name, icon: glyph, hint: detail,
    keywords: `repair reset restart fix broken tool tools windows ${id} ${repairKeywords[id] || ""}`, repairId: id,
  });
  let host = null;
  let active = "events";
  let timer = 0;
  let armed = "";
  let regPath = "HKCU\\Environment";
  let regRows = [];
  let regSelected = "";
  let regMode = "browse";
  let regWatch = new Map();
  let regFeed = [];
  let eventRows = [];
  let eventSelected = 0;
  let eventDetailTab = "message";
  const EVENT_TRANSFER_KEY = "wint.windows-tools.events.popout.v1";
  let systemMode = "environment";
  let systemScope = "user";
  let systemReport = { paths: [], variables: [] };
  let systemSelected = "Path";
  let clipboardKind = "all";
  let clipboardPinnedOnly = false;
  let clipboardSelected = "";
  let clipboardRows = [];
  // The tracker is the backend's: it samples, keeps the history and remembers
  // whether it is on, so every window - this tool, Home, a popped-out copy -
  // reads one answer instead of keeping its own.
  let trackerStatus = { enabled: false, idleMs: 0, idleAfterMs: 5 * 60 * 1000, sampleMs: 5000, total: 0, live: null };
  let trackerRows = [];
  let trackerLoading = false;
  let trackerRange = "today";
  let trackerSelected = "";
  // The hold itself lives in the Rust backend — this is only what the page
  // last heard about it, refreshed every second while the tool is open. The
  // machine stays awake whether or not this tool, or its window, is still up.
  let awakeActive = false;
  let awakeSystem = true;
  let awakeDisplay = true;
  let awakeAway = false;
  let awakeNudge = true;
  let awakeNudgeSeconds = 120;
  let awakeNudges = 0;
  let awakeLastNudge = 0;
  let awakeUntil = 0;
  let awakeDuration = 0;
  let awakeStarted = 0;
  let awakeTimer = 0;
  let awakeLog = [];
  let awakeBySchedule = false;
  let awakeSnoozed = false;
  // Sunday-first, the way the backend and `Date.getDay()` both count.
  // Whether `awakeSchedule` came from the backend, or is still the default.
  let awakeScheduleKnown = false;
  let awakeSchedule = { enabled: false, days: [1, 2, 3, 4, 5], startMinute: 9 * 60, endMinute: 16 * 60, system: true, display: true, awayMode: false, nudge: true, nudgeSeconds: 120 };
  const AWAKE_DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];
  const AWAKE_DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  // Everything the Disk Check panel knows. `chkdsk` itself is the only source
  // of truth while it runs: the backend forwards each console fragment and
  // this is what has been made of them so far.
  let disk = {
    volumes: [], elevated: false, loaded: false, drive: "", mode: "readonly",
    running: false, token: 0, percent: 0, stage: 0, stages: 0, stageName: "",
    lines: [], summary: [], verdict: "", error: "", started: 0, finished: 0, showLog: false,
  };
  let handoffHtml = "";
  let handoffRunning = false;

  // The history itself is kept by the Windows clipboard listener in the Rust
  // backend, which records every copy from the moment WinT starts — the
  // webview can only read the clipboard while this tool is open, and only
  // after Windows has prompted for permission.
  // A hold may already be running — started before this window opened, or from
  // a tool page that has since been closed. Ask before drawing anything.
  refreshKeepAwake();

  invoke("clipboard_history")
    .then((rows) => {
      setClips(rows);
      if (active === "clipboard" && host) renderClipboard(catalog.find((item) => item.id === "clipboard"));
    })
    .catch(() => { /* an older backend or a non-Windows build: start empty */ });

  try {
    window.__TAURI__.event.listen("clipboard:clip", (event) => {
      const clip = event.payload;
      if (!clip || !clip.id) return;
      setClips([clip, ...clipboardRows.filter((row) => row.id !== clip.id)]);
      if (active === "clipboard" && host) renderClipboard(catalog.find((item) => item.id === "clipboard"));
    });
  } catch { /* no event bridge in this window; the list still loads on open */ }

  // chkdsk talks in a steady stream of rewritten console lines. They arrive
  // whether or not this tool is on screen, so the run survives a trip to
  // another tool and the page picks it up again on the next open.
  try {
    window.__TAURI__.event.listen("chkdsk:line", (event) => {
      if (!disk.running || event.payload.token !== disk.token) return;
      diskLine(event.payload.text);
    });
    window.__TAURI__.event.listen("chkdsk:done", (event) => {
      if (event.payload.token !== disk.token) return;
      diskFinish(event.payload);
    });
  } catch { /* no event bridge in this window */ }

  // Every window asks once on load and is told about every change after, so a
  // switch flipped on Home is already true here before the tool is opened.
  refreshTracker();
  try {
    window.__TAURI__.event.listen("time-tracker:changed", (event) => applyTrackerStatus(event.payload, true));
    // One line per sample: an open tool follows the running session live
    // instead of re-reading the whole history every five seconds.
    window.__TAURI__.event.listen("time-tracker:sample", (event) => applyTrackerStatus(event.payload, false));
  } catch { /* no event bridge in this window; the status still loads on open */ }
  function trackerCutoff() {
    const now = new Date();
    if (trackerRange === "today") return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    return Date.now() - (trackerRange === "week" ? 7 : 30) * 86400000;
  }
  function trackerVisibleRows() { const cutoff = trackerCutoff(); return trackerRows.filter((row) => row.end >= cutoff); }
  function duration(ms) { const minutes = Math.floor(ms / 60000); if (minutes < 1) return "<1m"; return minutes >= 60 ? `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m` : `${minutes}m`; }
  function trackerGroups() {
    const groups = new Map();
    for (const row of trackerVisibleRows()) { const key = row.process || "Unknown"; const item = groups.get(key) || { process: key, ms: 0, count: 0, title: row.title }; item.ms += row.end - row.start; item.count++; groups.set(key, item); }
    return [...groups.values()].sort((a, b) => b.ms - a.ms);
  }
  /** Takes one status from the backend and, when the tool is open, folds the
   *  session it names into the visible history. A sample only ever touches
   *  the newest row, so the page redraws without re-reading the history. */
  function applyTrackerStatus(status, reload) {
    if (!status) return;
    const was = trackerStatus.enabled;
    trackerStatus = status;
    // Only the window drawing the history needs to keep it up to date; the
    // rest would be growing a list nobody reads.
    if (status.live && active === "time-tracker") {
      const index = trackerRows.findIndex((row) => row.id === status.live.id);
      if (index >= 0) trackerRows[index] = status.live;
      else if (status.live.end >= trackerCutoff()) trackerRows.unshift(status.live);
    }
    if (status.enabled !== was) window.dispatchEvent(new CustomEvent("wint:time-tracker-changed", { detail: { enabled: status.enabled, status } }));
    if (reload && status.enabled !== was) { loadTrackerSessions(); return; }
    if (active === "time-tracker" && host) renderTimeTracker(catalog.find((x) => x.id === active));
  }

  async function refreshTracker() {
    try { applyTrackerStatus(await invoke("time_tracker_status"), false); }
    catch { /* an older backend or a non-Windows build: the tool reads as off */ }
  }

  /** Reads the history for the range on screen. The backend keeps 90 days, so
   *  a range change asks for its own slice rather than for everything. */
  async function loadTrackerSessions() {
    trackerLoading = true;
    if (active === "time-tracker" && host) renderTimeTracker(catalog.find((x) => x.id === active));
    try { trackerRows = await invoke("time_tracker_sessions", { since: trackerCutoff() }); }
    catch { trackerRows = []; }
    trackerLoading = false;
    if (active === "time-tracker" && host) renderTimeTracker(catalog.find((x) => x.id === active));
  }

  async function setTrackerEnabled(enabled) {
    try { applyTrackerStatus(await invoke("time_tracker_set", { enabled: enabled === true }), true); }
    catch (error) { status(String(error), "bad"); }
  }

  async function clearTrackerHistory() {
    const answer = await window.wintConfirm?.({
      title: "Forget the recorded history?",
      message: "Every session WinT has recorded on this PC is deleted. Tracking itself stays as it is.",
      confirmLabel: "Forget everything",
      icon: "delete",
    });
    if (answer !== true) return;
    try {
      applyTrackerStatus(await invoke("time_tracker_clear"), false);
      trackerRows = [];
      trackerSelected = "";
    } catch (error) { status(String(error), "bad"); }
    if (active === "time-tracker" && host) renderTimeTracker(catalog.find((x) => x.id === active));
  }

  window.wintTimeTracker = {
    getStatus: () => trackerStatus,
    getEnabled: () => trackerStatus.enabled === true,
    setEnabled: (enabled) => setTrackerEnabled(enabled === true),
    refresh: refreshTracker,
  };

  function readClips() {
    return clipboardRows.filter((row) => row && (typeof row.text === "string" || typeof row.dataUrl === "string")).slice(0, 250);
  }
  // The backend owns the history and writes it to disk; this only mirrors it
  // so a redraw does not have to wait for a round trip.
  function setClips(rows) {
    clipboardRows = Array.isArray(rows) ? rows.slice(0, 250) : [];
  }
  function clipIcon(kind) { return kind === "links" ? "link" : kind === "code" ? "code" : kind === "images" ? "image" : "notes"; }
  function dataUrlBlob(dataUrl) {
    const [head, encoded] = dataUrl.split(",", 2);
    const mime = head.match(/^data:([^;]+)/)?.[1] || "image/png";
    const bytes = Uint8Array.from(atob(encoded || ""), (char) => char.charCodeAt(0));
    return new Blob([bytes], { type: mime });
  }

  function contextActions(tool) {
    // Every repair carries its own footer with Inspect again and the related
    // repairs, so nothing is drawn above it.
    if (tool.repairId) return "";
    return "";
  }

  function header(tool, body) {
    // Embedded tools get universal navigation chrome from the parent shell.
    // Only their body belongs in this renderer; actions such as Refresh stay
    // inside the failure boundary and can never masquerade as shell controls.
    if (window.wintExternalToolChrome === true || window.wintEmbeddedTool === true) {
      return `<div class="win-tool-body">${contextActions(tool)}${body}</div>`;
    }
    const pinned = window.wintShell?.isToolPinned?.(tool.id) || false;
    const popped = window.wintShell?.isToolPopped?.(tool.id) || false;
    return `<header class="tool-head"><button class="btn back tool-back" type="button" data-close-win title="Back to the overview">${icon("arrow_back")}Back</button><span class="tool-plate">${icon(tool.icon)}</span><span class="tool-title">${window.wintShell?.sectionName?.(tool.id) ? `<span class="tool-crumb" data-section="">${esc(window.wintShell.sectionName(tool.id))}<i aria-hidden="true">›</i></span>` : ""}<strong>${esc(tool.name)}</strong><small>${esc(tool.hint)}</small></span>${window.wintMaturity?.badge(tool.id) ?? ""}<button class="tool-popout${popped ? " on" : ""}" data-popout-tool="${esc(tool.id)}">${icon("open_in_new")}${popped ? "Show window" : "Pop out"}</button><button class="tool-pin${pinned ? " on" : ""}" data-win-pin="${esc(tool.id)}">${icon("push_pin")}${pinned ? "Pinned" : "Pin"}</button><button class="tool-close" data-close-win title="Back to overview">${icon("close")}</button></header><div class="win-tool-body">${contextActions(tool)}${body}</div>`;
  }
  // The last thing a tool said, so a footer drawn again after a re-render
  // still shows it instead of going back to its opening line.
  let lastStatus = { tool: "", message: "", tone: "" };
  function status(message, tone = "") {
    lastStatus = { tool: active, message: String(message ?? ""), tone };
    const node = host?.querySelector("[data-win-status]");
    if (node) { node.textContent = message; node.dataset.tone = tone; node.title = String(message ?? ""); }
  }
  /** Zone 5 of the tool layout: the status line, never empty, and the related
   *  actions. `fallback` is what it says before the tool has said anything. */
  function foot(fallback, actions = "") {
    const said = lastStatus.tool === active && lastStatus.message ? lastStatus : { message: fallback, tone: "" };
    return `<footer class="tool-foot"><span class="tool-foot-dot"></span><span class="tool-foot-status" data-win-status data-tone="${esc(said.tone)}" title="${esc(said.message)}">${esc(said.message)}</span><span class="tool-foot-gap"></span>${actions}</footer>`;
  }
  /** Rows that are still coming, drawn by name so it is plain which ones. */
  function skelRows(names) {
    return names.map((name) => `<div class="skel-row" aria-busy="true"><strong>${esc(name)}</strong><i></i></div>`).join("");
  }
  function work(key, label, promise) {
    window.wintWork?.beginWork(key, label);
    return promise.finally(() => window.wintWork?.endWork(key));
  }
  function render() {
    if (!host) return;
    clearInterval(timer); timer = 0;
    clearInterval(awakeTimer); awakeTimer = 0;
    // The speed meter samples on a timer of its own; leaving the tool has to
    // stop it, not wait for the next tick to notice the page is gone.
    if (active !== "speed-test") window.wintSpeedTest?.unmount?.();
    if (active !== "notepad") window.wintNotepad?.unmount?.();
    if (active !== "screenshot") shotLeave();
    const tool = catalog.find((x) => x.id === active) || catalog[0];
    if (active === "events") renderEvents(tool);
    if (active === "help") renderHelp(tool);
    if (active === "cli") renderCli(tool);
    if (active === "registry") renderRegistry(tool);
    if (active === "system") renderSystem(tool);
    if (active === "disk-check") renderDiskCheck(tool);
    if (active === "log-tail") renderLogTail(tool);
    if (active === "lock-inspector") renderLockInspector(tool);
    if (active === "clipboard") renderClipboard(tool);
    if (active === "keep-awake") renderKeepAwake(tool);
    if (active === "time-tracker") { renderTimeTracker(tool); loadTrackerSessions(); }
    if (active === "security-audit") renderSecurityAudit(tool);
    if (active === "stall-watch") renderStallWatch(tool);
    if (active === "health") renderAppHealth(tool);
    if (active === "startup") renderStartupTray(tool);
    if (active === "focus-mode") renderFocusMode(tool);
    if (active === "screenshot") renderScreenshot(tool);
    if (active === "torrents") renderTorrents(tool);
    if (active === "speed-test") renderSpeedTest(tool);
    if (active === "notepad") renderNotepad(tool);
    if (active === "browser") renderBrowser(tool);
    if (active === "sidebar") renderSidebar(tool);
    if (active === "repair-swap") renderAudioChooser(tool);
    else if (active.startsWith("repair-")) renderRepair(tool);
  }

  // The sidebar is a window of its own, docked by the backend as a shell
  // appbar. This page is only its switch: every reading below comes back from
  // the commands, because the shell - not this tool - has the last word on
  // where a docked bar ends up and how wide it is allowed to be.
  let dock = { docked: false, edge: "left", width: 200, taskbarAutoHidden: false };
  let dockKnown = false;
  // dockKnown means asked; this means answered, so the state zone can say
  // it is still reading instead of guessing "Not docked".
  let dockRead = false;
  // The rail can be flipped, resized or undocked from itself; follow it.
  window.__TAURI__?.event?.listen("sidebar:state", (event) => {
    dock = event.payload; dockKnown = true; dockRead = true;
    if (active === "sidebar" && !host?.querySelector("[data-dock-width]:active")) renderSidebar(catalog.find((x) => x.id === "sidebar"));
  });
  function renderSidebar(tool) {
    // The sidebar outlives this page - it can already be docked when the tool
    // is opened, or from an earlier visit. Draw what we last knew immediately,
    // then correct it from the backend.
    if (!dockKnown) refreshDock();
    if (!barKnown) loadBar();
    const scrollTop = host.querySelector(".tool-main")?.scrollTop || 0;
    const edges = [["left", "Left edge"], ["right", "Right edge"]];
    const taskbar = dock.taskbarWindowsHidden ? "hidden completely" : dock.taskbarAutoHidden ? "auto-hidden" : "left as you had it";
    host.innerHTML = header(tool, `<div class="tool-layout"><div class="tool-main">
      <section class="tool-state" data-tone="${dock.docked ? "ok" : ""}"><div class="tool-state-text"><small>Now</small><strong${dockRead ? "" : ' class="is-loading"'}>${!dockRead ? "Reading the sidebar state" : dock.docked ? `Docked · ${dock.edge === "right" ? "right" : "left"} edge · ${esc(dock.width)} dip` : "Not docked"}</strong><span>${dock.docked ? `The taskbar is ${taskbar}. Maximized windows stop at the sidebar.` : "The desktop work area is untouched."}</span></div><div class="tool-state-actions"><button class="btn${dock.docked ? "" : " primary"}" data-dock-toggle>${icon(dock.docked ? "close" : "dock_to_right")}${dock.docked ? "Undock" : "Dock the sidebar"}</button></div></section>
      <div class="dock-page">
      <section class="dock-card">
        <h3>Docking</h3>
        <div class="dock-row"><span>Side</span><div class="dock-seg">${edges.map(([id, label]) => `<button class="${dock.edge === id ? "on" : ""}" data-dock-edge="${id}" aria-pressed="${dock.edge === id}">${esc(label)}</button>`).join("")}</div></div>
        <label class="dock-row"><span>Width</span><input type="range" min="48" max="480" step="4" value="${dock.width}" data-dock-width><code data-dock-width-out>${dock.width} dip</code></label>
        <label class="dock-slot"><input type="checkbox" data-dock-on-start${bar.dockOnStart === true ? " checked" : ""}>${icon("start")}<span>Dock when WinT starts</span></label>
        <label class="dock-slot"><input type="checkbox" data-dock-hide-taskbar${bar.hideTaskbar !== false ? " checked" : ""}>${icon("hide")}<span>Hide the Windows taskbar while the sidebar is docked</span></label>
        <label class="dock-slot dock-slot-sub" title="Nothing reveals it - not a notification, not the pointer, not the Windows key. If WinT stops responding while this is on, press Ctrl+Shift+Esc and restart Windows Explorer; signing out brings the taskbar back too."><input type="checkbox" data-dock-hide-taskbar-completely${bar.hideTaskbarCompletely === true ? " checked" : ""}${bar.hideTaskbar === false ? " disabled" : ""}>${icon("visibility_off")}<span>Hide it completely, so notifications cannot slide it back in</span></label>
      </section>
      <section class="dock-card dock-contents-card">
        <div class="dock-card-title">${icon("view_sidebar")}<span><h3>Bar contents</h3></span></div>
        <div class="dock-slots">${DOCK_SLOTS.map(([id, label, glyph]) => `<label class="dock-slot"><input type="checkbox" data-dock-slot="${id}"${bar.slots[id] !== false ? " checked" : ""}>${icon(glyph)}<span>${esc(label)}</span></label>`).join("")}</div>
        <label class="dock-slot"><input type="checkbox" data-dock-clock-seconds${bar.clockSeconds === true ? " checked" : ""}>${icon("timer")}<span>Show seconds on the clock</span></label>
      </section>
      <section class="dock-card dock-tools-card">
        <div class="dock-card-title">${icon("build")}<span><h3>Tool shortcuts</h3></span></div>
        ${dockToolsHtml()}
      </section>
      <section class="dock-card">
        <div class="dock-card-title">${icon("music_note")}<span><h3>Music player</h3></span></div>
        <div class="dock-choice-grid">
          ${[["always","Always","Keep the latest player ready; its app tag can start the app."],["playing","While playing","Show it only while Windows reports active playback."],["never","Never","Leave the music player off the sidebar."]].map(([id,title,note]) => `<label class="dock-choice${(bar.mediaMode || "playing") === id ? " on" : ""}"><input type="radio" name="dock-media" value="${id}" data-dock-media${(bar.mediaMode || "playing") === id ? " checked" : ""}><span>${icon(id === "always" ? "keep" : id === "playing" ? "graphic_eq" : "visibility_off")}<strong>${title}</strong><small>${note}</small></span></label>`).join("")}
        </div>
      </section>
      <section class="dock-card">
        <div class="dock-card-title">${icon("palette")}<span><h3>Appearance</h3></span></div>
        <div class="dock-choice-grid dock-size-choices">
          ${[["small",14,14,14,"Compact","14 px icons · 14 px text · 14 px tray"],["large",20,16,20,"Large","20 px icons · 16 px text · 20 px tray"]].map(([id,iconSize,textSize,trayIconSize,title,note]) => `<label class="dock-choice${bar.iconSize === iconSize && bar.textSize === textSize && (bar.trayIconSize || 14) === trayIconSize ? " on" : ""}"><input type="radio" name="dock-size" value="${id}" data-dock-preset data-icon-size="${iconSize}" data-text-size="${textSize}" data-tray-icon-size="${trayIconSize}"${bar.iconSize === iconSize && bar.textSize === textSize && (bar.trayIconSize || 14) === trayIconSize ? " checked" : ""}><span>${icon(id === "small" ? "density_small" : "density_large")}<strong>${title}</strong><small>${note}</small></span></label>`).join("")}
        </div>
        <div class="dock-size-sliders">
          <label class="dock-row"><span>Icon size</span><input type="range" min="14" max="40" step="1" value="${bar.iconSize}" data-dock-size="iconSize"><code data-dock-size-out="iconSize">${bar.iconSize} px</code></label>
          <label class="dock-row"><span>Text size</span><input type="range" min="8" max="18" step="1" value="${bar.textSize}" data-dock-size="textSize"><code data-dock-size-out="textSize">${bar.textSize} px</code></label>
          <label class="dock-row"><span>Tray icons</span><input type="range" min="10" max="24" step="1" value="${bar.trayIconSize || 14}" data-dock-size="trayIconSize"><code data-dock-size-out="trayIconSize">${bar.trayIconSize || 14} px</code></label>
        </div>
      </section>
    </div></div>${foot("Every change here applies to the sidebar at once.")}</div>`);
    // Saving a checkbox or tool rebuilds this isolated page. Keep the user's
    // place instead of snapping back to the top after every live change.
    requestAnimationFrame(() => {
      const scroller = host.querySelector(".tool-main");
      if (scroller) scroller.scrollTop = scrollTop;
    });
  }
  // What the rail draws. This page runs in an isolated webview with storage of
  // its own, so the settings are kept by the backend, which also hands every
  // change to the docked rail as it is made.
  const DOCK_SLOTS = [["brand", "WinT (opens Search)", "dashboard"], ["start", "Windows Start", "grid_view"], ["clipboard", "Clipboard", "content_paste"], ["focus", "Focus mode", "shield_lock"], ["network", "Network and connections", "wifi"], ["volume", "Volume (tray icon)", "volume_up"], ["volumerow", "Volume row: slider, mute and device switcher", "tune"], ["battery", "Battery", "battery_full"], ["language", "Keyboard language", "language"], ["time", "Clock", "schedule"], ["date", "Date and calendar", "calendar_month"], ["windows", "Open windows", "select_window"], ["geometry", "Edge and width readout", "straighten"], ["trayapps", "Notification area", "apps"], ["tray", "Show native tray", "expand_less"], ["taskbar", "Show / hide taskbar", "visibility_off"], ["edge", "Flip side", "swap_horiz"], ["close", "Undock", "close"]];
  let bar = { textSize: 14, iconSize: 14, trayIconSize: 14, mediaMode: "playing", slots: {}, tools: [] };
  // Every tool a shortcut can point at. This page has no catalog of the whole
  // app, so it asks the main window, which answers with one event.
  let toolCatalog = null;
  window.__TAURI__?.event?.listen("sidebar:tool-catalog", (event) => {
    toolCatalog = Array.isArray(event.payload) ? event.payload : [];
    if (active === "sidebar") renderSidebar(catalog.find((x) => x.id === "sidebar"));
  });
  let dockToolQuery = "";
  let dockToolFilter = "common";
  // Names for the shell's own tools, which this page's catalog does not hold,
  // so the shortcuts still being read can be drawn by name.
  const DOCK_SHELL_NAMES = { git: "Git", explorer: "Files", github: "GitHub", ports: "Processes and ports", "disk-space": "Disk space", dns: "DNS" };
  const DOCK_COMMON_TOOLS = ["git", "explorer", "github", "ports", "clipboard", "keep-awake", "focus-mode", "security-audit", "disk-space", "dns", "startup", "time-tracker"];
  function barTools() { return Array.isArray(bar.tools) ? bar.tools.filter((tool) => tool?.id) : []; }
  function dockToolsHtml() {
    if (!toolCatalog) window.__TAURI__?.event?.emit("sidebar:tool-catalog-request").catch(() => {});
    const chosen = barTools();
    if (toolCatalog === null) return `<div class="dock-tool-loading">${skelRows(DOCK_COMMON_TOOLS.slice(0, 6).map((id) => catalog.find((x) => x.id === id)?.name || DOCK_SHELL_NAMES[id] || id))}</div>`;
    const selected = new Set(chosen.map((tool) => tool.id));
    const commonRank = (tool) => { const rank = DOCK_COMMON_TOOLS.indexOf(tool.id); return rank < 0 ? DOCK_COMMON_TOOLS.length : rank; };
    // Every tool is drawn, whichever tab is showing: a search looks through
    // all of them, and only an empty search is limited to the tab.
    const tools = toolCatalog.slice().sort((a, b) => Number(selected.has(b.id)) - Number(selected.has(a.id)) || (dockToolFilter === "common" ? commonRank(a) - commonRank(b) : 0) || a.name.localeCompare(b.name));
    const shown = (tool) => dockToolMatch(tool.group || "common", dockToolText(tool), tool.name) !== null;
    const cards = tools.map((tool, order) => `<label class="dock-tool-choice${selected.has(tool.id) ? " on" : ""}" data-dock-tool-card data-dock-order="${order}" data-dock-group="${esc(tool.group || "common")}" data-tool-name="${esc(tool.name || tool.id)}" data-tool-search="${esc(dockToolText(tool))}"${shown(tool) ? "" : " hidden"}><input type="checkbox" data-dock-tool-choice="${esc(tool.id)}"${selected.has(tool.id) ? " checked" : ""}><span class="dock-tool-icon">${icon(tool.icon || "build")}</span><span>${esc(tool.name || tool.id)}</span>${icon(selected.has(tool.id) ? "check" : "add")}</label>`).join("");
    return `<div class="dock-tool-picker-head"><label class="dock-tool-search">${icon("search")}<input type="search" placeholder="Find a tool…" value="${esc(dockToolQuery)}" data-dock-tool-search autocomplete="off"></label><span><strong data-dock-tool-count>${chosen.length}</strong> selected</span><button class="btn" type="button" data-dock-tools-clear${chosen.length ? "" : " disabled"}>Clear</button></div><div class="dock-tool-filters"><button type="button" class="${dockToolFilter === "common" ? "on" : ""}" data-dock-tool-filter="common">Common tools</button><button type="button" class="${dockToolFilter === "converters" ? "on" : ""}" data-dock-tool-filter="converters">Converters &amp; utilities</button></div><div class="dock-tool-choices">${cards}</div><p class="dock-empty-tools" data-dock-tool-empty${tools.some(shown) ? " hidden" : ""}>No tools match that search.</p>`;
  }
  const dockToolText = (tool) => tool.search || `${tool.name} ${tool.id}`.toLowerCase();
  /** Where a tool ranks for the current search, or null when it is hidden.
   *  Each word is looked for on its own, so "text note" finds Notepad; a
   *  tool whose name has every word ranks above one that only matched on
   *  what it does. With no search, the tab decides. */
  function dockToolMatch(group, text, name) {
    const words = dockToolQuery.trim().toLowerCase().split(/s+/).filter(Boolean);
    if (!words.length) return group === dockToolFilter ? 0 : null;
    if (!words.every((word) => text.includes(word))) return null;
    const title = String(name || "").toLowerCase();
    return words.every((word) => title.includes(word)) ? 0 : 1;
  }
  /** Applies the search to the cards already drawn, so typing never rebuilds
   *  the page under the caret. Matches by name move to the top. */
  function filterDockTools() {
    const box = host?.querySelector(".dock-tool-choices");
    if (!box) return;
    let shown = 0;
    const ranked = [];
    for (const card of box.querySelectorAll("[data-dock-tool-card]")) {
      const rank = dockToolMatch(card.dataset.dockGroup, card.dataset.toolSearch, card.dataset.toolName);
      card.hidden = rank === null;
      if (rank !== null) shown++;
      ranked.push([rank ?? 2, card]);
    }
    ranked.sort((a, b) => a[0] - b[0] || a[1].dataset.dockOrder - b[1].dataset.dockOrder);
    for (const [, card] of ranked) box.appendChild(card);
    const empty = host.querySelector("[data-dock-tool-empty]");
    if (empty) empty.hidden = shown !== 0;
  }
  let barKnown = false;
  // `bar` is only defaults until the saved settings have been read, and saving
  // it before then would put those defaults over everything the user set.
  let barLoaded = false;
  async function loadBar() {
    barKnown = true;
    try {
      const saved = await invoke("sidebar_settings");
      bar = { ...bar, ...(saved || {}), slots: { ...(saved?.slots || {}) }, tools: Array.isArray(saved?.tools) ? saved.tools : [] };
      barLoaded = true;
    } catch (_) { barKnown = false; return; }
    if (active === "sidebar") renderSidebar(catalog.find((x) => x.id === "sidebar"));
  }
  // The rail's own taskbar button saves settings too; keep this page in step.
  window.__TAURI__?.event?.listen("sidebar:settings", (event) => {
    const saved = event.payload || {};
    bar = { ...bar, ...saved, slots: { ...(saved.slots || {}) }, tools: Array.isArray(saved.tools) ? saved.tools : [] };
    barKnown = true;
    barLoaded = true;
    if (active === "sidebar" && !host?.querySelector("input[type=range]:active")) renderSidebar(catalog.find((x) => x.id === "sidebar"));
  });
  function saveBar() {
    if (!barLoaded) return status("The sidebar settings have not loaded yet - try again in a moment.", "bad");
    invoke("sidebar_settings_set", { settings: bar }).catch(() => { /* the rail keeps what it had */ });
  }
  /** Every sidebar command answers with the whole state, so the page never has
   *  to guess what the shell allowed. */
  async function refreshDock() {
    dockKnown = true;
    try { dock = await invoke("sidebar_state"); dockRead = true; } catch (error) { return; }
    if (active === "sidebar") renderSidebar(catalog.find((x) => x.id === "sidebar"));
  }
  async function dockCall(command, args) {
    dockKnown = true;
    try {
      dock = await work("sidebar", command === "sidebar_close" ? "Undocking the sidebar" : command === "sidebar_open" ? "Docking the sidebar" : "Changing the docked sidebar", invoke(command, args));
      dockRead = true;
      lastStatus = { tool: "sidebar", message: command === "sidebar_close" ? "Undocked. The taskbar is back as it was." : command === "sidebar_open" ? `Docked to the ${dock.edge === "right" ? "right" : "left"} edge.` : "Sidebar changed.", tone: "ok" };
    } catch (error) { return status(String(error), "bad"); }
    if (active === "sidebar") renderSidebar(catalog.find((x) => x.id === "sidebar"));
  }
  // The audit lives in a file of its own and is loaded the first time it opens,
  // from whichever page this host is running in.
  function renderSecurityAudit(tool) {
    host.innerHTML = header(tool, '<div class="audit-host" data-audit-host></div>');
    const node = host.querySelector("[data-audit-host]");
    const mount = () => { if (node.isConnected) window.wintSecurityAudit.mount(node); };
    if (window.wintSecurityAudit) return mount();
    const script = document.createElement("script");
    script.src = "security-audit.js";
    script.onload = mount;
    script.onerror = () => { node.innerHTML = '<div class="win-empty">PC Detective could not load.</div>'; };
    document.head.appendChild(script);
  }

  // Like the audit, its own file; the watch itself runs in the backend, so
  // loading the page late never delays it.
  function renderStallWatch(tool) {
    host.innerHTML = header(tool, '<div data-stall-host></div>');
    const node = host.querySelector("[data-stall-host]");
    const mount = () => { if (node.isConnected) window.wintStallWatch.mount(node); };
    if (window.wintStallWatch) return mount();
    const script = document.createElement("script");
    script.src = "stall-watch.js";
    script.onload = mount;
    script.onerror = () => { node.innerHTML = '<div class="win-empty">Input Stall Watch could not load.</div>'; };
    document.head.appendChild(script);
  }

  // Its own file, and deliberately the plainest page in the app: it is read
  // when something else has gone wrong, so it must not be another suspect.
  function renderAppHealth(tool) {
    host.innerHTML = header(tool, '<div data-health-host></div>');
    const node = host.querySelector("[data-health-host]");
    const mount = () => { if (node.isConnected) window.wintAppHealth.mount(node); };
    if (window.wintAppHealth) return mount();
    const script = document.createElement("script");
    script.src = "app-health.js";
    script.onload = mount;
    script.onerror = () => { node.innerHTML = '<div class="win-empty">App health could not load.</div>'; };
    document.head.appendChild(script);
  }

  // Its own file: the tool is two long lists with their own refresh, and the
  // page is only ever open when someone is looking at it.
  function renderStartupTray(tool) {
    host.innerHTML = header(tool, '<div data-startup-host></div>');
    const node = host.querySelector("[data-startup-host]");
    const mount = () => { if (node.isConnected) window.wintStartupTray.mount(node); };
    if (window.wintStartupTray) return mount();
    const script = document.createElement("script");
    script.src = "startup-tray.js";
    script.onload = mount;
    script.onerror = () => { node.innerHTML = '<div class="win-empty">Startup and tray could not load.</div>'; };
    document.head.appendChild(script);
  }

  // Its own file too; the hiding itself is done by the backend, so the
  // shortcut and the sidebar button work whether this page was ever opened.
  /* --------------------------------------------------------- Screenshot */

  // Screenshot is a set of shortcuts more than a page: this shows what they
  // are, lets each one be picked, and offers the same two things as buttons.
  // The hotkeys themselves belong to the shell; picking one here asks it to
  // make the change, and the new slots come back through screenshot:bindings.
  let shotState = { slots: [], printScreenTaken: false };
  let shotRecording = null;
  let shotListening = false;
  const SHOT_SUGGESTIONS = ["PrintScreen", "Ctrl+PrintScreen", "Shift+PrintScreen", "Ctrl+Alt+S", "Ctrl+Shift+S", "Ctrl+Alt+Shift+S"];
  const shotKeyName = (part) => (part === "PrintScreen" ? "Print Screen" : part);

  function shotSetRecording(id) {
    shotRecording = id;
    // While waiting, a screenshot shortcut that is already registered is
    // reported back as a key instead of taking a screenshot: Windows gives
    // those keys to WinT and never to this page.
    invoke("screenshot_recording", { on: Boolean(id) }).catch(() => {});
  }
  function shotPick(id, binding) {
    shotSetRecording(null);
    lastStatus = { tool: "screenshot", message: binding ? `Asked Windows for ${binding.split("+").map(shotKeyName).join("+")}.` : "Shortcut removed.", tone: "" };
    invoke("screenshot_binding_request", { id, binding }).catch((error) => status(String(error), "bad"));
    // Drawn straight away; the shell's answer redraws it with the real state.
    shotState.slots = shotState.slots.map((slot) => ({
      ...slot,
      binding: slot.id === id ? binding : (binding && slot.binding === binding ? "" : slot.binding),
      error: slot.id === id ? "" : slot.error,
    }));
    if (active === "screenshot" && host) renderScreenshot(catalog.find((x) => x.id === "screenshot"));
  }
  function shotFromEvent(event) {
    if (["Control", "Shift", "Alt", "Meta"].includes(event.key)) return "";
    const parts = [];
    if (event.ctrlKey) parts.push("Ctrl");
    if (event.altKey) parts.push("Alt");
    if (event.shiftKey) parts.push("Shift");
    const names = { " ": "Space", ArrowUp: "Up", ArrowDown: "Down", ArrowLeft: "Left", ArrowRight: "Right" };
    let key = names[event.key] || (event.key.length === 1 ? event.key.toUpperCase() : event.key);
    if (key === "+") key = "Plus";
    if (!key) return "";
    // A plain letter or digit would fire every time it is typed anywhere.
    if (parts.length === 0 && key.length === 1) return "";
    parts.push(key);
    return parts.join("+");
  }
  function shotOnKey(event) {
    if (!shotRecording || active !== "screenshot") return;
    // Print Screen arrives as a key-up only; everything else on key-down.
    if (event.type === "keyup" && event.key !== "PrintScreen") return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === "Escape") {
      shotSetRecording(null);
      renderScreenshot(catalog.find((x) => x.id === "screenshot"));
      return;
    }
    const binding = shotFromEvent(event);
    if (binding) shotPick(shotRecording, binding);
  }
  function shotListen() {
    if (shotListening) return;
    shotListening = true;
    const listen = window.__TAURI__.event.listen;
    listen("screenshot:bindings", (event) => {
      shotState = event.payload || shotState;
      if (active === "screenshot" && host) renderScreenshot(catalog.find((x) => x.id === "screenshot"));
    }).catch(() => {});
    listen("screenshot:recorded-key", (event) => {
      if (shotRecording && active === "screenshot") shotPick(shotRecording, String(event.payload || ""));
    }).catch(() => {});
    document.addEventListener("keydown", shotOnKey, true);
    document.addEventListener("keyup", shotOnKey, true);
  }
  /** Leaving the page must not leave the native handler swallowing presses. */
  function shotLeave() {
    if (shotRecording) shotSetRecording(null);
  }

  function renderScreenshot(tool) {
    shotListen();
    const combo = (binding) => `<span class="shot-combo">${binding.split("+").map((part) => `<kbd>${esc(shotKeyName(part))}</kbd>`).join("")}</span>`;
    const slotRow = (slot, index) => {
      const recording = shotRecording === slot.id;
      const used = (binding) => shotState.slots.find((other) => other.id !== slot.id && other.binding === binding);
      const suggestions = recording ? `<div class="shot-suggest"><small>Press the keys now, or pick one:</small>${SHOT_SUGGESTIONS.filter((binding) => binding !== slot.binding).map((binding) => `<button type="button" data-shot-pick="${esc(slot.id)}" data-binding="${esc(binding)}" title="${used(binding) ? "Moves it here from the other slot" : ""}">${combo(binding)}${used(binding) ? '<span class="shot-moves">in use</span>' : ""}</button>`).join("")}<button type="button" class="shot-cancel" data-shot-cancel>Cancel</button></div>` : "";
      const refused = slot.binding && slot.error
        ? `<div class="shot-refused" title="${esc(slot.error)}">${icon("block")}<span>Windows would not give WinT this shortcut - another program holds it, such as Greenshot, ShareX or Snipping Tool. Close that program or change its shortcut, or pick another here.</span></div>`
        : "";
      return `<div class="shot-slot${recording ? " recording" : ""}${refused ? " refused" : ""}"><span class="shot-slot-label">Shortcut ${index + 1}</span>
        <button type="button" class="shot-binding" data-shot-record="${esc(slot.id)}" title="Click, then press the keys">${recording ? '<span class="shot-waiting">Press keys…</span>' : slot.binding ? combo(slot.binding) : '<span class="shot-unbound">Add shortcut</span>'}</button>
        ${slot.binding && !recording ? `<button type="button" class="shot-clear" data-shot-clear="${esc(slot.id)}" title="Remove this shortcut">${icon("close")}</button>` : ""}
        ${suggestions}${refused}</div>`;
    };
    const slots = (edit) => shotState.slots.filter((slot) => slot.edit === edit).map(slotRow).join("") || skelRows([edit ? "Edit shortcut" : "Clipboard shortcut"]);
    const usesPrintScreen = shotState.slots.some((slot) => String(slot.binding || "").split("+").includes("PrintScreen"));
    const clipKeys = shotState.slots.filter((slot) => !slot.edit && slot.binding && !slot.error).map((slot) => slot.binding.split("+").map(shotKeyName).join("+"));
    const magnifier = shotState.magnifier !== false;
    host.innerHTML = header(tool, `<div class="tool-layout"><div class="tool-main shot-page">
      <section class="tool-state"><div class="tool-state-text"><small>Now</small><strong${shotState.slots.length ? "" : ' class="is-loading"'}>${!shotState.slots.length ? "Reading shortcuts" : clipKeys.length ? esc(clipKeys.join(", ")) : "No shortcut set"}</strong><span>Drag over part of the screen and it is on the clipboard. A click takes the whole screen; Esc or a right-click cancels.</span></div><div class="tool-state-actions"><button class="btn primary" type="button" data-shot="clip">${icon("content_copy")}Take one</button><button class="btn" type="button" data-shot="edit" title="The same drag, then an editor to crop, add arrows, circles, highlights and text, and copy or save">${icon("edit")}Take and edit</button></div></section>
      <h3 class="tool-heading">To the clipboard</h3>
      <div class="shot-slots">${slots(false)}</div>
      <h3 class="tool-heading">Take and edit</h3>
      <div class="shot-slots">${slots(true)}</div>
      <h3 class="tool-heading">While selecting</h3>
      <div class="tool-options"><button type="button" class="${magnifier ? "on" : ""}" data-shot-magnifier aria-pressed="${magnifier}" title="A close-up of the pixels under the pointer, with the exact pixel framed">${icon("zoom_in")}Magnifier</button></div>
      ${usesPrintScreen && shotState.printScreenTaken ? `<section class="shot-warn">${icon("warning")}<span>Windows is set to open its own Snipping Tool on Print Screen. If Print Screen opens that instead of WinT, turn off <strong>Use the Print screen key to open screen capture</strong>.</span><button class="btn" type="button" data-shot-settings>${icon("open_in_new")}Open setting</button></section>` : ""}
    </div>${foot("Click a shortcut, then press the keys. Every shortcut works from anywhere and also shows under Settings, Hotkeys.")}</div>`);
    for (const button of host.querySelectorAll("[data-shot]")) {
      button.addEventListener("click", () => invoke("screenshot_start", { edit: button.dataset.shot === "edit", delayMs: 250 })
        .then(() => status(button.dataset.shot === "edit" ? "Screenshot to edit started." : "Screenshot started."))
        .catch((error) => status(String(error), "bad")));
    }
    for (const button of host.querySelectorAll("[data-shot-record]")) {
      button.addEventListener("click", () => {
        shotSetRecording(shotRecording === button.dataset.shotRecord ? null : button.dataset.shotRecord);
        renderScreenshot(tool);
        host.querySelector(".shot-slot.recording .shot-binding")?.focus();
      });
    }
    for (const button of host.querySelectorAll("[data-shot-pick]")) {
      button.addEventListener("click", () => shotPick(button.dataset.shotPick, button.dataset.binding));
    }
    for (const button of host.querySelectorAll("[data-shot-clear]")) {
      button.addEventListener("click", () => shotPick(button.dataset.shotClear, ""));
    }
    host.querySelector("[data-shot-cancel]")?.addEventListener("click", () => { shotSetRecording(null); renderScreenshot(tool); });
    host.querySelector("[data-shot-settings]")?.addEventListener("click", () => invoke("screenshot_open_print_screen_setting").then(() => status("Opened the Print Screen setting.")).catch((error) => status(String(error), "bad")));
    host.querySelector("[data-shot-magnifier]")?.addEventListener("click", () => {
      const on = shotState.magnifier === false;
      shotState = { ...shotState, magnifier: on };
      lastStatus = { tool: "screenshot", message: on ? "Magnifier on." : "Magnifier off.", tone: "ok" };
      renderScreenshot(tool);
      // Saved by the backend, which answers with screenshot:bindings; a failed
      // save puts it back so it never claims a setting that did not stick.
      invoke("screenshot_magnifier_set", { on }).catch((error) => {
        shotState = { ...shotState, magnifier: !on };
        lastStatus = { tool: "screenshot", message: String(error), tone: "bad" };
        if (active === "screenshot" && host) renderScreenshot(tool);
      });
    });
    if (!shotState.slots.length) {
      invoke("screenshot_bindings").then((value) => {
        if (!value?.slots?.length) return;
        shotState = value;
        if (active === "screenshot" && host) renderScreenshot(tool);
      }).catch(() => {});
    }
  }

  function renderFocusMode(tool) {
    host.innerHTML = header(tool, '<div data-focus-host></div>');
    const node = host.querySelector("[data-focus-host]");
    const mount = () => { if (node.isConnected) window.wintFocusMode.mount(node); };
    if (window.wintFocusMode) return mount();
    const script = document.createElement("script");
    script.src = "focus-mode.js";
    script.onload = mount;
    script.onerror = () => { node.innerHTML = '<div class="win-empty">Focus mode could not load.</div>'; };
    document.head.appendChild(script);
  }

  /** Loads a tool that lives in its own file and mounts it into its host.
   *
   *  Every one of these was written out inline, and they shared two faults.
   *  A second render before the first load finished appended a second
   *  <script> for the same file, so the file ran twice — and a file whose
   *  body is an IIFE then has two copies of its state and two sets of Tauri
   *  event listeners, only one reachable through the global. And the mount
   *  was skipped outright when the node it had captured was replaced while
   *  the file was loading, which left the worst kind of broken page: the
   *  markup is there, so it draws and highlights under the pointer, but the
   *  listeners that make it work were never attached to the node on screen.
   *
   *  So: one load per file however many ask for it, and the mount always
   *  goes to the host that is on screen when the file becomes available. */
  const loadingTools = new Map();
  function mountTool(selector, src, globalName, failure) {
    const attach = () => {
      const live = host?.querySelector(selector);
      const api = window[globalName];
      if (!api || !live?.isConnected) return;
      try {
        api.mount(live);
      } catch (error) {
        // A tool that throws on the way up must say so where it would have
        // drawn. Left silent it is indistinguishable from one that works.
        window.wintErrorLog?.report(`${globalName} failed to mount`, error);
        live.innerHTML = `<div class="win-empty">${esc(failure)}</div>`;
      }
    };
    if (window[globalName]) return attach();
    const waiting = loadingTools.get(src);
    if (waiting) return waiting.push(attach);
    loadingTools.set(src, [attach]);
    const finish = (run) => {
      const queued = loadingTools.get(src) || [];
      loadingTools.delete(src);
      for (const one of queued) run(one);
    };
    const script = document.createElement("script");
    script.src = src;
    script.onload = () => finish((one) => one());
    script.onerror = () => finish(() => {
      const live = host?.querySelector(selector);
      if (live) live.innerHTML = `<div class="win-empty">${esc(failure)}</div>`;
    });
    document.head.appendChild(script);
  }

  // Its own file: the notes are files on disk, and the page only edits them.
  function renderNotepad(tool) {
    host.innerHTML = header(tool, '<div data-notepad-host></div>');
    mountTool("[data-notepad-host]", "notepad.js", "wintNotepad", "Notepad could not load.");
  }

  // Its own file, and its engine is a separate process entirely: opening this
  // page neither starts nor stops a download, it only looks at one.
  function renderTorrents(tool) {
    host.innerHTML = header(tool, '<div data-torrent-host></div>');
    mountTool("[data-torrent-host]", "torrent.js", "wintTorrent", "Torrents could not load.");
  }

  // Its own file: it samples the adapter on a timer and, on a press, fills the
  // line to measure it, and neither belongs in this one.
  function renderSpeedTest(tool) {
    host.innerHTML = header(tool, '<div data-speedtest-host></div>');
    mountTool("[data-speedtest-host]", "speedtest.js", "wintSpeedTest", "The speed test could not load.");
  }

  // Its own file, and the routing itself belongs to the backend: links are
  // sent to the browser their rule names whether this page has ever been
  // opened or not. This is only the list of rules.
  function renderBrowser(tool) {
    host.innerHTML = header(tool, '<div data-browser-host></div>');
    const node = host.querySelector("[data-browser-host]");
    const mount = () => { if (node.isConnected) window.wintBrowserTool.mount(node); };
    if (window.wintBrowserTool) return mount();
    const script = document.createElement("script");
    script.src = "browser.js";
    script.onload = mount;
    script.onerror = () => { node.innerHTML = '<div class="win-empty">Link router could not load.</div>'; };
    document.head.appendChild(script);
  }

  const cliGroups = [
    ["Projects and Git", [
      ["wint scan [ROOT] --pretty", "Scan a code root and return every project as JSON."],
      ["wint git status PATH --pretty", "Inspect branch, remote, changes, commits, and stashes."],
      ["wint git diff PATH", "Print the staged and unstaged patch."],
      ["wint git pull PATH", "Pull without interactive prompts, then inspect again."],
      ["wint todo scan PATH --pretty", "Find TODO and FIXME notes in project source."],
    ]],
    ["Processes and Windows", [
      ["wint ports list --pretty", "List listening processes, sockets, and browser URLs."],
      ["wint disk scan PATH --pretty", "Measure the direct children of a folder."],
      ["wint system report --pretty", "Audit PATH entries and environment variables."],
      ["wint log tail PATH [LINES]", "Read the newest lines of a local log."],
      ["wint lock inspect PATH", "Find processes holding a file or folder."],
    ]],
    ["DNS, network, and GitHub", [
      ["wint dns lookup NAME [SERVER] [TYPE…]", "Resolve one or more DNS record types."],
      ["wint dns compare NAME [TYPE]", "Compare the system and public resolvers."],
      ["wint net capability", "Inspect packet-capture support."],
      ["wint github status", "Check GitHub CLI installation and authentication."],
      ["wint github api METHOD ENDPOINT [JSON]", "Call an allow-listed GitHub API endpoint."],
    ]],
  ];

  const completeCliGroups = [
    ["Basics", [
      ["wint help", "Print the complete terminal command overview."],
      ["wint version", "Print the CLI package version."],
      ["wint root", "Print WinT's detected default code root."],
      ["wint app", "Launch the bundled WinT desktop application."],
    ]],
    ["Projects", [
      ["wint scan [ROOT] --pretty", "Scan a code root; ROOT defaults to the detected code root."],
      ["wint open PATH TARGET", "TARGET is explorer, reveal, vscode, or terminal."],
      ["wint todo scan PATH --pretty", "Find TODO and FIXME notes in project source."],
      ["wint todo excerpt PATH FILE LINE", "Return source around one TODO or FIXME."],
    ]],
    ["Git", [
      ["wint git status PATH --pretty", "Inspect branch, remote, changes, commits, and stashes."],
      ["wint git diff PATH", "Print staged and unstaged patches; --pretty returns structured JSON."],
      ["wint git pull PATH [GROUP]", "Pull without prompts and return the refreshed project."],
    ]],
    ["Processes and disks", [
      ["wint ports list --pretty", "List listening processes, sockets, and browser URLs."],
      ["wint ports sample PID...", "Sample CPU and memory for one or more process IDs."],
      ["wint ports kill PID EXE PROCESS [--tree]", "Kill only if the process identity still matches."],
      ["wint disk drives", "List local fixed and removable drives with free space."],
      ["wint disk scan PATH --pretty", "Measure the direct children of a folder."],
    ]],
    ["Windows diagnostics", [
      ["wint system report --pretty", "Audit PATH entries and environment variables."],
      ["wint system active-window", "Describe the foreground window and idle time."],
      ["wint system keep-awake on|off [--display] [--away]", "Control this process's Windows idle request."],
      ["wint event-log QUERY_JSON", "Query channels and levels with an optional text filter."],
      ["wint registry list PATH", "List subkeys and values beneath a registry path."],
      ["wint registry change CHANGE_JSON", "Create, edit, or delete a registry value."],
      ["wint log tail PATH [LINES]", "Read the newest lines; LINES defaults to 200."],
      ["wint lock inspect PATH", "Find processes holding a file or folder."],
    ]],
    ["Audio and repairs", [
      ["wint audio list", "List playback and recording endpoints."],
      ["wint audio default ID", "Set an endpoint as the Windows default for every role."],
      ["wint repair list ID", "Inspect targets available to one repair tool."],
      ["wint repair run ID [TARGET]", "Run a repair globally or against one selected target."],
    ]],
    ["DNS and hosts", [
      ["wint dns lookup NAME [SERVER] [TYPE...]", "Resolve record types; omit SERVER to use the system resolver."],
      ["wint dns compare NAME [TYPE]", "Compare resolvers; TYPE defaults to A."],
      ["wint dns reverse ADDRESS", "Perform a PTR lookup for an IPv4 or IPv6 address."],
      ["wint dns flush", "Flush the Windows DNS resolver cache."],
      ["wint dns hosts", "Read the hosts file and WinT backups."],
      ["wint dns hosts-write REQUEST_JSON", "Write if baseText still matches, taking a backup first."],
    ]],
    ["Packet capture", [
      ["wint net capability", "Inspect pktmon availability and capture permissions."],
      ["wint net components", "List filterable network components."],
      ["wint net rate", "Read the current capture rate and totals."],
      ["wint net backlog [LIMIT]", "Read frames from the ring; LIMIT defaults to 500."],
      ["wint net stop", "Stop the current WinT packet capture."],
      ["wint net clear", "Clear captured frames from the ring."],
      ["wint net export [PATH]", "Export pcapng; omit PATH for the default capture folder."],
    ]],
    ["GitHub", [
      ["wint github status", "Check GitHub CLI installation and authentication."],
      ["wint github api METHOD ENDPOINT [JSON]", "Call an allow-listed endpoint with GET, POST, PUT, PATCH, or DELETE."],
    ]],
    ["Structured JSON arguments", [
      ["event-log QUERY_JSON", "Fields: channels[], levels[], text, limit. Click to copy an example.", "wint event-log '{\"channels\":[\"System\"],\"levels\":[\"Error\"],\"text\":\"\",\"limit\":100}'"],
      ["registry change CHANGE_JSON", "Fields: path, name, kind, value, delete. Click to copy an example.", "wint registry change '{\"path\":\"HKCU\\\\Environment\",\"name\":\"NAME\",\"kind\":\"REG_SZ\",\"value\":\"VALUE\",\"delete\":false}'"],
      ["dns hosts-write REQUEST_JSON", "Fields: baseText and text. Click to copy an example.", "wint dns hosts-write '{\"baseText\":\"...\",\"text\":\"...\"}'"],
    ]],
  ];

  async function renderCli(tool) {
    const groups = completeCliGroups.map(([name, commands]) => `<section class="help-panel"><header>${icon("terminal")}<strong>${esc(name)}</strong></header>${commands.map(([command, detail, copy = command]) => `<button class="help-command" type="button" data-cli-copy="${esc(copy)}" title="Copy command"><code>${esc(command)}</code><span>${esc(detail)}</span>${icon("content_copy")}</button>`).join("")}</section>`).join("");
    host.innerHTML = header(tool, `<div class="help-page cli-help-page">
      <div class="win-status" data-win-status data-cli-status>Checking whether a new terminal finds <code>wint</code>…</div>
      <div class="cli-help-actions"><button class="btn primary" type="button" data-cli-toggle disabled>Checking…</button><button class="btn" type="button" data-cli-recheck disabled>${icon("refresh")}Check again</button><button class="btn" type="button" data-cli-admin>${icon("admin_panel_settings")}Troubleshoot as administrator</button><button class="btn" type="button" data-cli-copy="wint help">${icon("content_copy")}Copy <code>wint help</code></button></div>
      <section class="cli-trouble" data-cli-trouble hidden></section>
      <div class="help-columns cli-help-columns">${groups}</div>
      <section class="help-panel"><header>${icon("info")}<strong>Conventions and safety</strong></header><ul><li>Run <code>wint help</code> for the complete command list.</li><li>Paths may be absolute, so the current terminal does not need to be inside WinT.</li><li>Errors go to stderr and return a non-zero exit code.</li><li>Process termination verifies PID, executable, and process name before acting.</li><li>Registry, repair, hosts-file, and process commands can change the machine; review arguments before running them.</li></ul></section>
    </div>`);
    await refreshCliPage();
  }

  // The CLI page. The check reads the registry and a few files, so it is
  // quick - but it used to go through PowerShell, and on some machines that
  // never answered, leaving the button on "Checking…" for good. A check that
  // takes longer than this is reported as one, with a way forward.
  const CLI_CHECK_LIMIT = 15000;
  let cliChecking = 0;
  let cliLast = null;

  function withLimit(promise, ms, what) {
    let timer = 0;
    const late = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`${what} took longer than ${Math.round(ms / 1000)} seconds and was given up.`)), ms); });
    return Promise.race([promise, late]).finally(() => clearTimeout(timer));
  }

  /** The line under the title: what the check found, or what went wrong. */
  function cliSay(html, tone) {
    const node = host?.querySelector("[data-cli-status]");
    if (!node) return;
    node.innerHTML = html;
    node.dataset.tone = tone || "";
  }

  /** The list of what was checked, and the way out of whatever failed. */
  function drawCliTrouble(result, error) {
    const box = host?.querySelector("[data-cli-trouble]");
    if (!box) return;
    const checks = result?.checks || [];
    const failed = Boolean(error) || Boolean(result?.problem);
    if (!failed) { box.hidden = true; box.innerHTML = ""; return; }
    const rows = checks.map((check) => `<li class="${check.ok ? "ok" : "bad"}">${icon(check.ok ? "check_circle" : "cancel")}<span><strong>${esc(check.label)}</strong><small>${esc(check.detail || "")}</small></span></li>`).join("");
    const fixes = [];
    if (result?.fix === "aliases") fixes.push(`<button class="btn primary" type="button" data-cli-aliases>${icon("open_in_new")}Open App execution aliases</button>`);
    fixes.push(`<button class="btn" type="button" data-cli-admin>${icon("admin_panel_settings")}Open an administrator terminal</button>`);
    fixes.push(`<button class="btn" type="button" data-cli-copy-report>${icon("content_copy")}Copy details</button>`);
    box.innerHTML = `<header>${icon("build")}<strong>Troubleshooting</strong></header>
      ${error ? `<p class="cli-trouble-error">${esc(error)}</p>` : ""}
      ${rows ? `<ul class="cli-checks">${rows}</ul>` : ""}
      <p class="cli-trouble-hint">${result?.packaged
        ? "This is the Store build. Windows gives it the <code>wint</code> command through an app alias; there is nothing to copy."
        : "The administrator terminal goes through every step out loud - copy, PATH, a test run of <code>wint help</code> - and stays open with whatever failed."}</p>
      <div class="cli-help-actions">${fixes.join("")}</div>`;
    box.hidden = false;
  }

  function cliReport() {
    const lines = ["WinT - wint command check", new Date().toString()];
    if (cliLast?.error) lines.push(`Error: ${cliLast.error}`);
    const result = cliLast?.result;
    if (result) {
      lines.push(`Build: ${result.packaged ? "Store" : "unpackaged"}`, `Path: ${result.path}`, `Problem: ${result.problem || "none"}`);
      for (const check of result.checks || []) lines.push(`${check.ok ? "OK  " : "FAIL"} ${check.label} - ${check.detail || ""}`);
    }
    return lines.join("\n");
  }

  async function refreshCliPage(given = null) {
    const button = host?.querySelector("[data-cli-toggle]");
    const recheck = host?.querySelector("[data-cli-recheck]");
    if (!button) return;
    const ticket = ++cliChecking;
    if (!given) {
      button.disabled = true;
      button.textContent = "Checking…";
      if (recheck) recheck.disabled = true;
    }
    let result = given;
    let error = "";
    try {
      result ||= await work("cli-check", "Checking the wint command", withLimit(invoke("cli_status"), CLI_CHECK_LIMIT, "Checking the wint command"));
    } catch (failure) {
      error = String(failure?.message || failure);
    }
    // A later check (or an install that finished) has drawn already.
    if (ticket !== cliChecking || !host?.contains(button)) return;
    cliLast = { result, error };
    if (recheck) recheck.disabled = false;
    if (error) {
      button.textContent = "Install CLI";
      button.dataset.installed = "false";
      button.classList.add("primary");
      button.disabled = false;
      cliSay(`Could not check the <code>wint</code> command: ${esc(error)}`, "bad");
      drawCliTrouble(null, error);
      return;
    }
    const ready = !result.problem;
    button.dataset.installed = String(ready);
    button.classList.remove("danger");
    button.classList.toggle("primary", !ready);
    if (result.packaged) {
      // The alias belongs to the package: switched on and off in Settings.
      button.textContent = ready ? "Manage in Windows Settings" : "Turn on the wint alias";
      button.dataset.packaged = "true";
    } else {
      button.textContent = ready ? "Remove CLI from PATH" : result.installed ? "Repair" : "Install CLI";
      button.dataset.packaged = "false";
    }
    button.disabled = false;
    cliSay(ready
      ? `Ready · <code>${esc(result.path)}</code> · terminals opened from now on find <code>wint</code>`
      : esc(result.problem), ready ? "ok" : "warn");
    drawCliTrouble(result, "");
  }

  async function cliToggle(button) {
    const installed = button.dataset.installed === "true";
    if (button.dataset.packaged === "true") return cliOpenAliases(button);
    button.disabled = true;
    button.textContent = installed ? "Removing…" : "Installing…";
    cliSay(installed ? "Removing <code>wint</code> from your PATH…" : "Copying <code>wint.exe</code> and adding it to your PATH…", "");
    try {
      const result = await work("cli-install", installed ? "Removing the wint command" : "Installing the wint command",
        withLimit(invoke(installed ? "cli_uninstall" : "cli_install"), CLI_CHECK_LIMIT, installed ? "Removing the CLI" : "Installing the CLI"));
      cliChecking++;
      await refreshCliPage(result);
    } catch (failure) {
      const error = String(failure?.message || failure);
      cliChecking++;
      cliLast = { result: cliLast?.result, error };
      button.disabled = false;
      button.textContent = installed ? "Remove CLI from PATH" : "Try again";
      cliSay(`${installed ? "Removing" : "Installing"} did not work: ${esc(error)}`, "bad");
      drawCliTrouble(cliLast.result, error);
    }
  }

  async function cliOpenAliases(button) {
    try {
      await invoke("cli_open_alias_settings");
      cliSay("Settings is open: under App execution aliases, switch on <b>wint</b> for WinT, then press Check again.", "");
    } catch (failure) {
      cliSay(esc(String(failure)), "bad");
    }
    if (button) button.disabled = false;
  }

  async function cliAdmin(button) {
    button.disabled = true;
    cliSay("Waiting for the administrator prompt…", "");
    try {
      await work("cli-admin", "Opening an administrator terminal", invoke("cli_admin_terminal"));
      cliSay("The administrator terminal is open. It walks through each step and stays open; press Check again when it is done.", "");
    } catch (failure) {
      cliSay(esc(String(failure)), "bad");
    } finally {
      button.disabled = false;
    }
  }
  // Event log in the tool layout. Every filter applies the moment it is
  // changed; Follow re-reads every three seconds. The filters are mounted
  // once, so the regex field keeps its caret while results arrive.
  let eventSeq = 0;
  let eventTextTimer = 0;
  function renderEvents(tool) {
    const presets = [['Unhandled exceptions','Unhandled exception|System\\.\\w+Exception'],['Win32 errors','0x[0-9A-Fa-f]{8}'],['Timeouts','timed out|ECONNREFUSED|Retrying'],['Access denied','Access is denied|0x80070005'],['Port collisions',':\\d{4,5}.*(?:bind|socket)']];
    host.innerHTML = header(tool, `<div class="tool-layout"><div class="tool-main event-main">
      <section class="tool-state"><div class="tool-state-text"><small>Now</small><strong class="is-loading" data-event-now>Reading the newest events</strong><span data-event-note>${esc(eventFilterLine())}</span></div><div class="tool-state-actions"><button class="btn primary" type="button" data-event-stream>${icon('play_arrow')}Follow</button></div></section>
      <div class="tool-options"><span>Channels</span>${['Application','System','Security'].map((x)=>`<label><input type="checkbox" data-event-channel value="${x}"${x!=='Security'?' checked':''}>${x}</label>`).join('')}<span>Levels</span>${['Critical','Error','Warning','Information'].map((x)=>`<label><input type="checkbox" data-event-level value="${x}"${x!=='Information'?' checked':''}>${x==='Information'?'Info':x}</label>`).join('')}<label class="event-filter">${icon('filter_alt')}<input data-event-text placeholder="Regex filter provider, ID, or message"></label></div>
      <div class="tool-options"><span>Presets</span>${presets.map(([name,value])=>`<button type="button" data-event-preset="${esc(value)}">${esc(name)}</button>`).join('')}<button type="button" data-event-clear>${icon('delete_sweep')}Clear</button></div>
      <div class="event-workspace"><section class="event-list"><header><span>Time</span><span>Level</span><span>Provider</span><span>ID</span><span>Channel</span></header><div data-event-results>${skelRows(['Newest matching events'])}</div></section><aside class="event-detail" data-event-detail>${renderEventDetail()}</aside></div>
    </div>${foot('Reading the newest events')}</div>`);
    // After this turn, so a pop-out's filters are in place before the read.
    setTimeout(() => { if (active === "events" && host?.querySelector("[data-event-results]")) loadEvents(); }, 0);
  }
  /** Which channels and levels are on, and the filter, in one line. */
  function eventFilterLine() {
    const pick = (selector, fallback) => { const on = host ? [...host.querySelectorAll(`${selector}:checked`)].map((x) => x.value === "Information" ? "Info" : x.value) : []; return on.length ? on.join(", ") : fallback; };
    const text = host?.querySelector("[data-event-text]")?.value.trim();
    return `${pick("[data-event-channel]", "Application, System")} · ${pick("[data-event-level]", "Critical, Error, Warning")}${text ? ` · matching ${text}` : ""}`;
  }
  function eventState(count) {
    const now = host?.querySelector("[data-event-now]");
    if (now && count !== undefined) { now.textContent = `${count} matching event${count === 1 ? "" : "s"}`; now.classList.remove("is-loading"); }
    const note = host?.querySelector("[data-event-note]");
    if (note) note.textContent = `${timer ? "Following · " : ""}${eventFilterLine()}`;
    const button = host?.querySelector("[data-event-stream]");
    if (button) { button.innerHTML = `${icon(timer ? "pause" : "play_arrow")}${timer ? "Pause" : "Follow"}`; button.classList.toggle("primary", !timer); }
  }
  /** The one sentence under the controls: what the tracker is doing now. */
  function trackerLive() {
    if (!trackerStatus.enabled) return "Tracking is off - nothing is being recorded";
    if (trackerStatus.idleMs >= (trackerStatus.idleAfterMs || 300000)) return `Idle for ${duration(trackerStatus.idleMs)} - not counting this as time`;
    const live = trackerStatus.live;
    return live ? `Recording ${live.process} - kept on this PC, sent nowhere` : "Recording - kept on this PC, sent nowhere";
  }

  function renderTimeTracker(tool) {
    const rows = trackerVisibleRows();
    const groups = trackerGroups();
    const total = rows.reduce((sum, row) => sum + row.end - row.start, 0);
    const longest = rows.reduce((best, row) => !best || row.end - row.start > best.end - best.start ? row : best, null);
    const selected = trackerSelected || groups[0]?.process || "";
    trackerSelected = selected;
    const selectedRows = rows.filter((row) => row.process === selected).sort((a, b) => b.end - a.end);
    const max = groups[0]?.ms || 1;
    const groupHtml = groups.map((group) => `<button type="button" class="tracker-app${selected === group.process ? " on" : ""}" data-tracker-app="${esc(group.process)}"><span class="tracker-dot"></span><span><strong>${esc(group.process)}</strong><small>${group.count} session${group.count === 1 ? "" : "s"}</small></span><b>${duration(group.ms)}</b><i style="--usage:${Math.max(2, group.ms / max * 100)}%"></i></button>`).join("") || `<div class="win-empty">${trackerLoading ? "Reading the recorded history…" : trackerStatus.enabled ? "Nothing recorded in this range yet." : "No recorded activity in this range."}</div>`;
    const sessions = selectedRows.slice(0, 100).map((row) => `<div class="tracker-session"><time>${esc(new Date(row.start).toLocaleTimeString([], {hour:"2-digit", minute:"2-digit"}))}–${esc(new Date(row.end).toLocaleTimeString([], {hour:"2-digit", minute:"2-digit"}))}</time><b>${duration(row.end - row.start)}</b><span><strong>${esc(row.title)}</strong><small>${esc(row.process)}${row.path ? ` · ${esc(row.path)}` : ""}</small></span></div>`).join("") || '<div class="win-empty">Choose an application to see its sessions.</div>';
    host.innerHTML = header(tool, `<div class="tracker-controls"><div class="tracker-ranges">${[["today","Today"],["week","7 days"],["month","30 days"]].map(([id,label]) => `<button class="${trackerRange === id ? "on" : ""}" data-tracker-range="${id}">${label}</button>`).join("")}</div><span class="tracker-privacy">${icon("lock")}Local only · idle after 5m · runs whether or not this tool is open</span><button class="btn" data-tracker-export>${icon("download")}Export CSV</button><button class="btn" data-tracker-clear>${icon("delete")}Forget history</button><button class="btn ${trackerStatus.enabled ? "tracking-on" : "primary"}" data-tracker-toggle>${icon(trackerStatus.enabled ? "pause" : "play_arrow")}${trackerStatus.enabled ? "Tracking" : "Start tracking"}</button></div><div class="win-status" data-tracker-live>${esc(trackerLive())}</div><div class="tracker-stats"><section><small>Tracked</small><strong>${duration(total)}</strong><span>${rows.length} sessions</span></section><section><small>Applications</small><strong>${groups.length}</strong><span>in this range</span></section><section><small>Longest session</small><strong>${longest ? duration(longest.end - longest.start) : "—"}</strong><span>${esc(longest?.process || "No activity yet")}</span></section></div><div class="tracker-workspace"><section class="tracker-apps"><header><strong>Applications</strong><small>active time</small></header><div>${groupHtml}</div></section><section class="tracker-history"><header><div><strong>${esc(selected || "Focus sessions")}</strong><small>${selectedRows.length} session${selectedRows.length === 1 ? "" : "s"}</small></div></header><div>${sessions}</div></section></div>`);
  }

  function awakeElapsed() {
    if (!awakeStarted) return "00:00:00";
    const total = Math.max(0, Math.floor((Date.now() - awakeStarted) / 1000));
    return [Math.floor(total / 3600), Math.floor(total / 60) % 60, total % 60].map((x) => String(x).padStart(2, "0")).join(":");
  }
  function awakeRemaining() {
    if (!awakeUntil) return "Until you stop it";
    const seconds = Math.max(0, Math.ceil((awakeUntil - Date.now()) / 1000));
    if (seconds < 60) return `${seconds}s remaining`;
    const minutes = Math.ceil(seconds / 60);
    return minutes < 60 ? `${minutes}m remaining` : `${Math.floor(minutes / 60)}h ${minutes % 60}m remaining`;
  }
  function awakeFlags() {
    return [awakeSystem && "ES_SYSTEM_REQUIRED", awakeDisplay && "ES_DISPLAY_REQUIRED", awakeAway && "ES_AWAYMODE_REQUIRED"].filter(Boolean);
  }
  function awakeNudgeLine() {
    if (!awakeActive) return awakeNudge ? `Presence nudge ready · every ${awakeNudgeSeconds >= 60 ? `${Math.round(awakeNudgeSeconds / 60)}m` : `${awakeNudgeSeconds}s`}` : "Presence nudge off";
    if (!awakeNudge) return "No presence nudge · chat apps may still say Away";
    const last = awakeLastNudge ? `last ${new Date(awakeLastNudge).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}` : "none needed yet";
    return `${awakeNudges} nudge${awakeNudges === 1 ? "" : "s"} · ${last}`;
  }
  /** Take the backend's word for it. Anything the hold owns — is it on, since
   *  when, until when, how many nudges, the log — is read back rather than
   *  remembered here, because it keeps running when this page does not. */
  function awakeClock(minute) {
    const value = ((Number(minute) || 0) % 1440 + 1440) % 1440;
    return `${String(Math.floor(value / 60)).padStart(2, "0")}:${String(value % 60).padStart(2, "0")}`;
  }
  function awakeMinutes(value) {
    const [hours, minutes] = String(value || "").split(":");
    if (!hours || minutes === undefined) return null;
    return (Number(hours) * 60 + Number(minutes)) % 1440;
  }
  function awakeDayWord() {
    const days = [...(awakeSchedule.days || [])].sort();
    if (days.length === 7) return "Every day";
    if (String(days) === "1,2,3,4,5") return "Weekdays";
    if (String(days) === "0,6") return "Weekends";
    if (!days.length) return "No days";
    return AWAKE_DAY_ORDER.filter((day) => days.includes(day)).map((day) => AWAKE_DAY_NAMES[day]).join(" ");
  }
  function awakeScheduleLine() {
    if (!awakeSchedule.enabled) return "No hours held. The hold starts only when you ask for it.";
    const span = `${awakeDayWord()} ${awakeClock(awakeSchedule.startMinute)}–${awakeClock(awakeSchedule.endMinute)}${awakeSchedule.endMinute <= awakeSchedule.startMinute ? " (overnight)" : ""}`;
    if (awakeSnoozed) return `${span} · you released this one, so the next window starts it again`;
    if (awakeBySchedule) return `${span} · holding now, until ${awakeClock(awakeSchedule.endMinute)}`;
    return `${span} · WinT starts it for you, as long as it is running`;
  }
  /** Any control in the schedule panel that has the caret right now. The page
   *  redraws itself once a second, and a redraw underneath a half-typed time
   *  would take the caret with it. */
  function awakeEditing() {
    const focused = document.activeElement;
    return !!(focused && host && host.contains(focused) && focused.matches("input") && focused.closest(".awake-schedule"));
  }
  function applyAwakeStatus(state) {
    if (!state) return false;
    const changed = awakeActive !== !!state.active || awakeLog.length !== (state.log || []).length
      || JSON.stringify(awakeSchedule) !== JSON.stringify(state.schedule || awakeSchedule);
    awakeBySchedule = !!state.bySchedule;
    awakeSnoozed = !!state.snoozed;
    if (state.schedule) {
      awakeSchedule = state.schedule;
      awakeScheduleKnown = true;
    }
    awakeActive = !!state.active;
    awakeStarted = state.startedAt || 0;
    awakeUntil = state.until || 0;
    awakeNudges = state.nudges || 0;
    awakeLastNudge = state.lastNudge || 0;
    awakeLog = state.log || [];
    if (awakeActive) {
      awakeSystem = !!state.system;
      awakeDisplay = !!state.display;
      awakeAway = !!state.awayMode;
      awakeNudge = !!state.nudge;
      awakeDuration = state.minutes || 0;
      if (state.nudgeSeconds) awakeNudgeSeconds = state.nudgeSeconds;
    }
    return changed;
  }
  function refreshKeepAwake(rerender = true) {
    return invoke("keep_awake_status")
      .then((state) => {
        const changed = applyAwakeStatus(state);
        if (rerender && changed && active === "keep-awake" && host) renderKeepAwake(catalog.find((x) => x.id === "keep-awake"));
        return changed;
      })
      .catch(() => false);
  }
  /** The line under the state: until when, and how long it has held. */
  function awakeUntilLine() {
    if (!awakeActive) return awakeSchedule.enabled ? awakeScheduleLine() : "Windows can dim, sleep and lock on its usual schedule.";
    const until = awakeUntil ? `Until ${new Date(awakeUntil).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : "Until you stop it";
    return `${until}${awakeBySchedule ? " · started by the schedule" : ""}`;
  }
  function renderKeepAwake(tool) {
    const flags = awakeFlags();
    const log = awakeLog.length ? awakeLog.map((row) => `<div class="awake-log-row"><time>${esc(new Date(row.at || 0).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }))}</time><span class="awake-log-dot ${row.tone}"></span><div><strong>${esc(row.title)}</strong><small>${esc(row.detail)}</small></div></div>`).join("") : '<div class="awake-empty">No holds yet.</div>';
    const what = [awakeSystem && "computer", awakeDisplay && "display", awakeAway && "away mode"].filter(Boolean).join(", ");
    const scheduleOff = awakeSchedule.enabled ? "" : " disabled";
    host.innerHTML = header(tool, `<div class="tool-layout"><div class="tool-main">
      <section class="tool-state" data-tone="${awakeActive ? "ok" : ""}"><div class="tool-state-text"><small>Now</small><strong>${awakeActive ? `Awake · ${esc(what)}` : "Not held"}</strong><span>${esc(awakeUntilLine())}${awakeActive ? ` · <span data-awake-remaining>${esc(awakeRemaining())}</span>` : ""}</span>${awakeActive ? `<span>Held for <b data-awake-elapsed>${awakeElapsed()}</b> · <span data-awake-nudges>${esc(awakeNudgeLine())}</span></span>` : ""}</div><div class="tool-state-actions"><button class="btn awake-main ${awakeActive ? "release" : "primary"}" data-awake-toggle>${icon(awakeActive ? "bedtime" : "coffee")}${awakeActive ? "Let it sleep" : "Keep awake"}</button></div></section>
      <h3 class="tool-heading">Keep awake</h3>
      <div class="tool-options">${[["system","memory","Computer","Prevents idle sleep while work is running.",awakeSystem],["display","desktop_windows","Display","Prevents the screen from dimming or turning off.",awakeDisplay],["away","cloud","Away mode","Keeps background media tasks available with the display off.",awakeAway]].map(([id,glyph,title,detail,on]) => `<button class="${on ? "on" : ""}" data-awake-flag="${id}" title="${esc(detail)}" aria-pressed="${on}">${icon(glyph)}${title}</button>`).join("")}</div>
      <h3 class="tool-heading">For</h3>
      <div class="tool-options">${[[0,"Until I stop it"],[30,"30 min"],[120,"2 h"],[480,"8 h"]].map(([minutes,label]) => `<button class="${awakeDuration === minutes ? "on" : ""}" data-awake-duration="${minutes}" aria-pressed="${awakeDuration === minutes}">${label}</button>`).join("")}<span>or a preset:</span>${[["Long build","computer · 4 h",240],["Presenting","computer and display · 2 h",120],["Overnight transfer","computer and away mode · 8 h",480],["Attached debugger","computer and display · until stopped",0]].map(([name,detail,minutes]) => `<button data-awake-preset="${minutes}" data-awake-preset-name="${name}" title="${esc(detail)}">${icon(name === "Presenting" ? "cast" : name === "Overnight transfer" ? "cloud_upload" : name === "Attached debugger" ? "bug_report" : "build")}${name}</button>`).join("")}</div>
      <h3 class="tool-heading">Look present</h3>
      <div class="tool-options"><button class="${awakeNudge ? "on" : ""}" data-awake-nudge aria-pressed="${awakeNudge}" title="Moves the pointer one pixel and back, so chat apps and the lock screen stop counting you as idle. Skipped while you are typing.">${icon("mouse")}Nudge the pointer</button>${[[60,"1 min"],[120,"2 min"],[240,"4 min"],[540,"9 min"]].map(([seconds,label]) => `<button class="${awakeNudgeSeconds === seconds ? "on" : ""}" data-awake-nudge-every="${seconds}"${awakeNudge ? "" : " disabled"}>every ${label}</button>`).join("")}</div>
      <h3 class="tool-heading">Scheduled hours</h3>
      <div class="tool-options awake-schedule"><button class="${awakeSchedule.enabled ? "on" : ""}" data-awake-schedule-toggle aria-pressed="${awakeSchedule.enabled}" title="WinT takes the hold when the window opens and lets it go when it closes. Released by hand, it stays released until the next window.">${icon("event_available")}Hold these hours</button>${AWAKE_DAY_ORDER.map((day) => `<button class="${(awakeSchedule.days || []).includes(day) ? "on" : ""}" data-awake-day="${day}"${scheduleOff}>${AWAKE_DAY_NAMES[day]}</button>`).join("")}${[["1,2,3,4,5","Weekdays"],["0,6","Weekend"],["0,1,2,3,4,5,6","Every day"]].map(([days,label]) => `<button class="${String([...(awakeSchedule.days || [])].sort()) === days ? "on" : ""}" data-awake-days="${days}"${scheduleOff}>${label}</button>`).join("")}<label>From<input type="time" data-awake-from value="${esc(awakeClock(awakeSchedule.startMinute))}"${scheduleOff}></label><label>To<input type="time" data-awake-to value="${esc(awakeClock(awakeSchedule.endMinute))}"${scheduleOff}></label></div>
      <p class="tool-note" data-awake-schedule-note>${esc(awakeScheduleLine())}</p>
      <h3 class="tool-heading">Hold log</h3>
      <div class="tool-detail"><div class="awake-panel awake-history"><div>${log}</div></div><div class="awake-call"><span>The call, as issued</span><button data-awake-copy>${icon("content_copy")}Copy</button><code>SetThreadExecutionState(ES_CONTINUOUS${flags.length ? ` | ${flags.join(" | ")}` : ""});</code></div></div>
    </div>${foot(awakeActive ? "Holding. The hold belongs to WinT and keeps going when this tool is closed." : "Ready", `<button type="button" class="tool-foot-btn" data-awake-power>${icon("open_in_new")}Windows power settings</button>`)}</div>`);
    startAwakeTimer();
  }
  /** Once a second while the page is showing: ask the backend where the hold
   *  stands — it owns the timer and the nudges — and repaint the clock in
   *  place, redrawing the page only when something actually changed. */
  async function tickKeepAwake() {
    const changed = await refreshKeepAwake(false);
    if (!host || active !== "keep-awake") return;
    if (changed && !awakeEditing()) return renderKeepAwake(catalog.find((x) => x.id === "keep-awake"));
    const elapsed = host.querySelector("[data-awake-elapsed]");
    const remaining = host.querySelector("[data-awake-remaining]");
    const nudges = host.querySelector("[data-awake-nudges]");
    const note = host.querySelector("[data-awake-nudge-note]");
    const scheduleNote = host.querySelector("[data-awake-schedule-note]");
    if (elapsed) elapsed.textContent = awakeElapsed();
    if (remaining) remaining.textContent = awakeActive ? awakeRemaining() : "idle";
    if (nudges) nudges.textContent = awakeNudgeLine();
    if (note) note.textContent = awakeNudgeLine();
    if (scheduleNote) scheduleNote.textContent = awakeScheduleLine();
  }
  function startAwakeTimer() {
    clearInterval(awakeTimer);
    awakeTimer = setInterval(tickKeepAwake, 1000);
  }
  /** The schedule is the backend's, not this page's: every edit is written
   *  straight through and the answer is what the page then draws. Settings
   *  edits the same one, from the same commands. */
  async function saveAwakeSchedule(patch) {
    // Until the backend has read the saved schedule it answers with none, and
    // what this page holds is only its own default. Saving that merged with
    // one change would write the default days and hours over the user's own.
    if (!awakeScheduleKnown) {
      status("The saved schedule is still loading. Try again in a moment.", "bad");
      return;
    }
    const schedule = { ...awakeSchedule, ...patch, system: awakeSystem, display: awakeDisplay, awayMode: awakeAway, nudge: awakeNudge, nudgeSeconds: awakeNudgeSeconds };
    awakeSchedule = schedule;
    try {
      applyAwakeStatus(await invoke("keep_awake_schedule_set", { schedule }));
      status(schedule.enabled ? "Schedule saved." : "Scheduled hours off.", "ok");
    } catch (error) { status(String(error), "bad"); }
    // A redraw underneath a time field would take the caret with it; the
    // second-by-second tick keeps the summary line honest either way.
    if (active === "keep-awake" && !awakeEditing()) renderKeepAwake(catalog.find((x) => x.id === "keep-awake"));
  }
  async function setKeepAwake(enabled, minutes = 0, reason = "") {
    if (enabled && !awakeFlags().length) awakeSystem = true;
    try {
      const state = await invoke("keep_awake_set", {
        system: enabled && awakeSystem,
        display: enabled && awakeDisplay,
        awayMode: enabled && awakeAway,
        minutes: enabled ? Number(minutes) || 0 : 0,
        nudge: enabled && awakeNudge,
        nudgeSeconds: awakeNudgeSeconds,
        reason,
      });
      applyAwakeStatus(state);
      lastStatus = { tool: "keep-awake", message: !enabled ? "Released. Windows sleeps on its usual schedule." : minutes ? `Holding for ${minutes >= 60 ? `${Math.round(minutes / 6) / 10} h` : `${minutes} min`}.` : "Holding until you stop it.", tone: "ok" };
      if (active === "keep-awake") renderKeepAwake(catalog.find((x) => x.id === active));
    } catch (error) { status(String(error), "bad"); }
  }

  function exportTrackerCsv() {
    const quote = (value) => `"${String(value ?? "").replace(/"/g, '""')}"`;
    const lines = [["start","end","duration_seconds","process","window_title","executable"], ...trackerVisibleRows().map((row) => [new Date(row.start).toISOString(), new Date(row.end).toISOString(), Math.round((row.end-row.start)/1000), row.process, row.title, row.path])];
    const blob = new Blob([lines.map((line) => line.map(quote).join(",")).join("\r\n")], { type: "text/csv" });
    const link = document.createElement("a"); link.href = URL.createObjectURL(blob); link.download = `wint-time-${new Date().toISOString().slice(0,10)}.csv`; link.click(); setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  function renderEventDetail(){const row=eventRows[eventSelected];if(!row)return '<div class="win-empty">Select an event to inspect its message and XML.</div>';return `<header><span class="event-level ${esc((row.level||'').toLowerCase())}">${esc(row.level||'Log')}</span><div><strong>${esc(row.provider)}</strong><small>${esc(row.channel)} · Event ${esc(row.id)} · ${esc(new Date(row.time).toLocaleString())}</small></div></header><div class="event-detail-tabs"><button class="${eventDetailTab==='message'?'on':''}" data-event-detail-tab="message">Message</button><button class="${eventDetailTab==='xml'?'on':''}" data-event-detail-tab="xml">XML</button></div><pre>${esc(eventDetailTab==='xml'?(row.xml||'XML unavailable'):(row.message||'No message'))}</pre>`;}
  async function loadEvents() {
    if (!host?.querySelector("[data-event-text]")) return;
    const channels = [...host.querySelectorAll("[data-event-channel]:checked")].map((x) => x.value);
    const levels = [...host.querySelectorAll("[data-event-level]:checked")].map((x) => x.value);
    const text = host.querySelector("[data-event-text]").value.trim();
    const seq = ++eventSeq;
    status(`Reading the newest events from ${channels.join(", ") || "no channel"}`);
    try {
      const rows = await work("event-log", "Reading Windows Event Log", invoke("event_log_query", { query: { channels, levels, text, limit: 200 } }));
      // A filter changed while this was reading: its own read is the answer.
      if (seq !== eventSeq || active !== "events") return;
      eventRows=rows;eventSelected=Math.min(eventSelected,Math.max(0,rows.length-1));const out = host.querySelector("[data-event-results]");
      out.innerHTML = rows.length ? rows.map((row,index) => `<button class="event-row${index===eventSelected?' on':''}" data-event-row="${index}" type="button"><time>${esc(new Date(row.time).toLocaleTimeString())}</time><span class="event-level ${esc((row.level || "").toLowerCase())}">${esc(row.level || "Log")}</span><strong>${esc(row.provider)}</strong><code>${esc(row.id)}</code><small>${esc(row.channel)}</small><p>${esc((row.message||'No message').split(/\r?\n/)[0])}</p></button>`).join("") : `<div class="win-empty">No events match.</div>`;
      const detail=host.querySelector('[data-event-detail]');if(detail)detail.innerHTML=renderEventDetail();
      eventState(rows.length);
      status(`${rows.length} matching event${rows.length === 1 ? "" : "s"} · read ${new Date().toLocaleTimeString()}`, "ok");
    } catch (error) { if (seq === eventSeq) status(String(error), "bad"); }
  }
  function renderHelp(tool){
    const utility=(window.wintUtilTools?.catalog?.()||[]).map((item)=>({id:item.id,name:item.name,icon:item.icon,hint:item.hint}));
    const byId=(id)=>catalog.find((item)=>item.id===id);
    // Tools that live in the main window rather than in this catalog, so the
    // help screen can name them too. Only the ones the shell will actually
    // open: a card that leads nowhere is worse than no card.
    const shellTools={
      overview:{name:'Home',icon:'home',hint:'what needs attention, and where you left off'},
      projects:{name:'Projects',icon:'folder_copy',hint:'git state, running servers and detected tech per repo'},
      git:{name:'Git',icon:'commit',hint:'stage, commit, branch, merge and history'},
      github:{name:'GitHub',icon:'merge',hint:'pull requests, issues and Actions in one inbox'},
      explorer:{name:'Files',icon:'folder_open',hint:'browse a folder and filter by file type'},
      ports:{name:'Processes and ports',icon:'lan',hint:'ports, processes, resource use and safe kill'},
      network:{name:'Connections',icon:'network_check',hint:'live traffic and the process behind it'},
      dns:{name:'DNS',icon:'dns',hint:'lookups and resolver comparison'},
      hosts:{name:'Hosts file',icon:'edit_note',hint:'safely edit hostname overrides'},
      'path-ping':{name:'Path ping',icon:'route',hint:'latency and packet loss at every hop'},
      'disk-space':{name:'Disk space',icon:'hard_drive',hint:'see what fills a drive, drill into folders'},
    };
    const describe=(id)=>{
      const known=byId(id);
      if(known)return{id,name:known.name,icon:known.icon,hint:known.hint};
      const one=shellTools[id];
      return one?{id,...one}:null;
    };
    // The same sections, in the same order, as the rail on the left
    // (NAV_SECTIONS in app.js). This page also runs in a tool window that
    // cannot read app.js, so the list is mirrored here: keep the two in step.
    const groups=[
      ['Home','home',['overview']],
      ['Code','code',['projects','git','github','explorer','cli']],
      ['Network','lan',['ports','network','speed-test','dns','hosts','path-ping','browser','torrents']],
      ['Windows','grid_view',['registry','system','events','log-tail','disk-space','disk-check','startup','lock-inspector','sidebar']],
      ['Health and fixes','health_and_safety',['security-audit','stall-watch','health','repair-audio','repair-gpu','repair-bounds','repair-net','repair-wifi','repair-radio','repair-usb','repair-shell','repair-spooler']],
      ['Everyday','wb_sunny',['repair-swap','notepad','clipboard','screenshot','focus-mode','keep-awake','time-tracker']],
    ].map(([name,glyph,ids])=>({name,glyph,items:ids.map(describe).filter(Boolean)}));
    // A tool added to the catalog and never named above still has to show up,
    // or the help screen quietly stops listing part of the app.
    const placed=new Set(['help',...groups.flatMap((group)=>group.items.map((item)=>item.id))]);
    const rest=catalog.filter((item)=>!placed.has(item.id)).map((item)=>({id:item.id,name:item.name,icon:item.icon,hint:item.hint}));
    if(rest.length)groups.push({name:'More',glyph:'more_horiz',items:rest});
    if(utility.length)groups.push({name:'Convert',glyph:'swap_horiz',items:utility});
    const cards=(items)=>items.map((item)=>`<button type="button" class="help-tool" data-help-tool="${esc(item.id)}" title="Open ${esc(item.name)}">${icon(item.icon)}<span><strong>${esc(item.name)}</strong><small>${esc(item.hint)}</small></span>${icon('arrow_forward')}</button>`).join('');
    const rows=(items)=>items.map(([name,detail])=>`<div class="help-command"><code>${esc(name)}</code><span>${esc(detail)}</span></div>`).join('');
    const searchableCommands=rows([['<project>','Open that project'],['Run <project>','Run its detected start command; only offered when one is known'],['Terminal — <project>','Open a terminal in its folder'],['Pull <project>','Run git pull; only offered for Git projects'],['Rescan projects','Scan configured project folders again (F5)'],['Toggle terminal panel','Show or hide docked terminals (Ctrl+`)'],['Show / Remove <filter>','Turn a project filter on or off'],['Kill <process | PID | port>','Terminate a matching process']]);
    const projectActions=rows([['Run','Run the detected project command'],['Code / VS Code','Open the project folder in VS Code'],['Terminal','Open a terminal in the project folder'],['Pull','Run git pull for a Git project'],['Explorer','Open the folder in Windows Explorer'],['External shell','Open the configured shell outside WinT'],['Copy path','Copy the project folder path']]);
    const total=groups.reduce((sum,group)=>sum+group.items.length,0);
    host.innerHTML=header(tool,`<div class="help-page"><section class="help-lead"><span>${icon('search')}</span><div><h2>Search is how you get anywhere</h2><p>Press <kbd>Ctrl</kbd> + <kbd>K</kbd> from any screen, or type <kbd>&gt;</kbd> while you are not editing a field. Search for a tool, project, action, technology, port, or process.</p></div></section><div class="help-columns"><section class="help-panel"><header>${icon('bolt')}<strong>Available commands</strong></header>${searchableCommands}</section><section class="help-panel"><header>${icon('folder_open')}<strong>Actions on an open project</strong></header>${projectActions}</section></div><section class="help-tools"><header><div>${icon('handyman')}<strong>Available tools</strong></div><small>${total} tools · type any name in search</small></header>${groups.map((group)=>`<h3>${icon(group.glyph)}<span>${esc(group.name)}</span><small>${group.items.length}</small></h3><div class="help-tool-grid">${cards(group.items)}</div>`).join('')}</section></div>`);
  }
  function renderRegistry(tool) {
    host.innerHTML = header(tool, `<div class="registry-tabs"><button class="${regMode==='browse'?'on':''}" data-reg-mode="browse">${icon('account_tree')}Browse</button><button class="${regMode==='watch'?'on':''}" data-reg-mode="watch">${icon('visibility')}Change Watch</button></div><div class="registry-workspace"><aside class="registry-nav">${regMode==='browse'?`<div class="registry-nav-actions"><button class="btn" data-win-refresh>${icon('refresh')}Reload key</button></div>`:''}<h3>Hives</h3>${[['HKCR','HKEY_CLASSES_ROOT'],['HKCU','HKEY_CURRENT_USER'],['HKLM','HKEY_LOCAL_MACHINE'],['HKU','HKEY_USERS']].map(([short,long])=>`<button data-reg-jump="${short}">${icon('database')}<span><strong>${short}</strong><small>${long}</small></span></button>`).join('')}<h3>Bookmarks</h3>${[['HKCU\\Environment','User environment'],['HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run','Startup apps'],['HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced','Explorer advanced'],['HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment','Machine environment'],['HKLM\\SYSTEM\\CurrentControlSet\\Services','Services']].map(([path,name])=>`<button data-reg-jump="${esc(path)}">${icon('bookmark')}<span><strong>${esc(name)}</strong><small>${esc(path)}</small></span></button>`).join('')}</aside><section class="registry-main">${regMode==='browse'?`<div class="registry-path"><button data-reg-up title="Parent key">${icon('arrow_upward')}</button><input data-reg-path value="${esc(regPath)}" spellcheck="false"><button class="btn primary" data-reg-go>${icon('arrow_forward')}Go</button></div><div class="win-status" data-win-status>Read-only until you explicitly save or delete a value.</div><div class="registry-results" data-reg-results><div class="win-empty">Reading key…</div></div>`:`<div class="registry-watch-head"><div><strong>Watching ${esc(regPath)}</strong><small>Polling the selected key for creates, edits and deletes</small></div><button class="btn primary" data-reg-watch>${icon(timer?'pause':'play_arrow')}${timer?'Pause':'Start watch'}</button></div><div class="win-status" data-win-status>${timer?'Watching for registry changes…':'Watch is paused.'}</div><div class="registry-feed" data-reg-feed>${renderRegistryFeed()}</div>`}</section><aside class="registry-detail" data-reg-detail><div class="win-empty">Select a value to inspect and edit it.</div></aside></div>`);
    if(regMode==='browse') loadRegistry();
  }
  function renderRegistryFeed(){return regFeed.length?regFeed.map((x)=>`<div class="registry-feed-row"><time>${esc(x.time)}</time>${icon(x.op==='deleted'?'delete':x.op==='created'?'add_circle':'edit')}<strong>${esc(x.op)}</strong><span class="mono">${esc(x.name)}</span><small>${esc(x.value)}</small></div>`).join(''):'<div class="win-empty">No changes observed yet.</div>';}
  async function loadRegistry() {
    const input=host.querySelector("[data-reg-path]");const path=(input?.value||regPath).trim();regPath=path; status(`Reading ${path}…`);
    try {
      const rows = await work("registry", `Reading ${path}`, invoke("registry_list", { path }));
      regRows=rows;const keys=rows.filter((r)=>r.isKey),values=rows.filter((r)=>!r.isKey);host.querySelector("[data-reg-results]").innerHTML = rows.length ? `${keys.length?`<div class="registry-key-grid">${keys.map((r)=>`<button data-reg-key="${esc(r.name)}">${icon('folder')}<span>${esc(r.name)}</span>${icon('chevron_right')}</button>`).join('')}</div>`:''}<table class="win-table registry-values"><thead><tr><th>Name</th><th>Type</th><th>Data</th></tr></thead><tbody>${values.map((r)=>`<tr class="${regSelected===r.name?'on':''}" data-reg-value="${esc(r.name)}"><td>${icon('draft')} ${esc(r.name)}</td><td>${esc(r.kind)}</td><td class="mono">${esc(r.value)}</td></tr>`).join('')}</tbody></table>` : `<div class="win-empty">This key has no children or values.</div>`;
      renderRegistryDetail();
      status(`${rows.length} item${rows.length === 1 ? "" : "s"}`, "ok");
    } catch (error) { status(String(error), "bad"); }
  }
  function renderRegistryDetail(){const pane=host.querySelector('[data-reg-detail]');if(!pane)return;const row=regRows.find((r)=>!r.isKey&&r.name===regSelected);pane.innerHTML=row?`<header>${icon('draft')}<div><strong>${esc(row.name)}</strong><small>${esc(regPath)}</small></div></header><label>Type<select data-reg-kind>${['String','ExpandString','DWord','QWord','MultiString','Binary'].map((k)=>`<option${row.kind===k?' selected':''}>${k}</option>`).join('')}</select></label><label>Value data<textarea data-reg-data class="mono" spellcheck="false">${esc(row.value)}</textarea></label><div class="registry-detail-actions"><button class="btn primary" data-reg-save>${icon('save')}Save value</button><button class="btn${armed===`reg:${row.name}`?' danger':''}" data-reg-delete="${esc(row.name)}">${icon('delete')}${armed===`reg:${row.name}`?'Confirm delete':'Delete'}</button></div><p>Changes are written directly to Windows. Machine keys may require administrator rights.</p>`:'<div class="win-empty">Select a value to inspect and edit it.</div>';}
  async function pollRegistry(){try{const rows=await invoke('registry_list',{path:regPath});const next=new Map(rows.filter((r)=>!r.isKey).map((r)=>[r.name,`${r.kind}\0${r.value}`]));if(regWatch.size){for(const [name,value] of next){if(!regWatch.has(name))regFeed.unshift({time:new Date().toLocaleTimeString(),op:'created',name,value:value.split('\0')[1]});else if(regWatch.get(name)!==value)regFeed.unshift({time:new Date().toLocaleTimeString(),op:'changed',name,value:value.split('\0')[1]});}for(const name of regWatch.keys())if(!next.has(name))regFeed.unshift({time:new Date().toLocaleTimeString(),op:'deleted',name,value:''});regFeed=regFeed.slice(0,200);}regWatch=next;const feed=host.querySelector('[data-reg-feed]');if(feed)feed.innerHTML=renderRegistryFeed();}catch(error){status(String(error),'bad');}}
  async function changeRegistry(change) {
    const result = await work("registry-write", change.delete ? "Deleting registry value" : "Saving registry value", invoke("registry_change", { change }));
    if (!result.ok) return status(result.error || "Registry change failed.", "bad");
    armed = ""; await loadRegistry();
  }
  function renderSystem(tool) {
    host.innerHTML = header(tool, `<div class="system-env" data-system-results><div class="win-empty">Reading user and machine environment…</div></div>`);
    loadSystem();
  }
  async function loadSystem() {
    status("Scanning user and machine environment…");
    try {
      const report = await work("system-report", "Auditing PATH and environment", invoke("system_report"));
      systemReport=report;renderSystemEnvironment();const bad = report.paths.filter((x) => x.status !== "ok").length;
      status(`${report.paths.length} PATH entries scanned`, bad ? "warn" : "ok");
    } catch (error) { status(String(error), "bad"); }
  }
  function renderSystemEnvironment(){
    const root=host.querySelector('[data-system-results]');if(!root)return;
    const paths=systemReport.paths.filter((p)=>p.scope===systemScope);
    const vars=systemReport.variables.filter((v)=>v.scope===systemScope);
    const issues=paths.filter((p)=>p.status!=='ok');
    const selected=systemSelected==='Path'?{name:'Path',value:paths.map((p)=>p.value).join(';')}:(vars.find((v)=>v.name===systemSelected)||vars[0]||{name:'Variable',value:''});
    const varRows=vars.map((v)=>`<button class="system-var ${systemSelected===v.name?'on':''}" data-system-var="${esc(v.name)}">${icon('data_object')}<span><strong>${esc(v.name)}</strong><small>${esc(v.value)}</small></span></button>`).join('');
    const pathRows=paths.map((p,index)=>{const glyph=p.status==='ok'?'check_circle':p.status==='missing'?'folder_off':p.status==='duplicate'?'filter_none':'help';const note=p.detail?`<small>${icon('subdirectory_arrow_right')}${esc(p.detail)}</small>`:'';return `<div class="system-path-row path-${esc(p.status)}"><code>${index+1}</code>${icon(glyph)}<span><strong class="mono">${esc(p.value)}</strong>${note}</span><em>${esc(p.status)}</em></div>`;}).join('');
    const findingRows=issues.length?issues.map((p)=>{const glyph=p.status==='missing'?'folder_off':p.status==='duplicate'?'filter_none':'help';return `<div>${icon(glyph)}<span><strong>${esc(p.status)}</strong><small class="mono">${esc(p.value)} · ${esc(p.detail)}</small></span></div>`;}).join(''):`<div class="system-clean">${icon('check_circle')}No PATH findings in this scope.</div>`;
    root.innerHTML=`<aside class="system-vars"><div class="system-vars-actions"><button class="btn" data-win-refresh>${icon('refresh')}Scan again</button></div><div class="system-scopes"><button class="${systemScope==='user'?'on':''}" data-system-scope="user">${icon('person')}User</button><button class="${systemScope==='machine'?'on':''}" data-system-scope="machine">${icon('computer')}Machine</button></div><button class="system-var ${systemSelected==='Path'?'on':''}" data-system-var="Path">${icon('route')}<span><strong>Path</strong><small>${paths.length} entries · ${issues.length} findings</small></span></button>${varRows}<footer>${vars.length+1} variables in ${systemScope} scope</footer></aside><section class="system-path-panel"><header>${icon('route')}<strong>${systemScope==='user'?'User':'Machine'} PATH</strong><span>${paths.length} entries</span><i></i></header><div class="system-path-rows">${pathRows}</div></section><aside class="system-findings"><section><header>${icon('data_object')}<strong>${esc(selected.name)}</strong><small>${esc(systemScope)}</small></header><p class="mono">${esc(selected.value)}</p></section><section class="findings"><header>${icon('rule')}<strong>Findings</strong><small>${issues.length}</small></header>${findingRows}</section></aside>`;
  }
  // The repairs, in the tool layout: what the repair would touch and how it
  // stands now, the action next to it, the rows themselves, and a footer.
  // Four of them act on one chosen target; the rest run as a whole.
  const TARGET_REPAIRS = ["bounds", "wifi", "radio", "usb"];
  // Named so the rows still being read are drawn in place as skeletons.
  const REPAIR_PARTS = {
    audio: ["Windows Audio", "Windows Audio Endpoint Builder"],
    gpu: ["Display adapters", "Monitors"],
    net: ["Flush resolver cache", "Reset Winsock catalog", "Clear ARP table", "Renew DHCP lease"],
    shell: ["Windows Explorer", "Icon cache", "Thumbnail databases"],
    spooler: ["Print Spooler", "Queued jobs"],
    bounds: ["Open windows"],
    wifi: ["Every connection on this machine", "Network adapters"],
    radio: ["Network adapters", "Bluetooth devices"],
    usb: ["USB devices"],
  };
  const REPAIR_READING = {
    audio: "Reading audio services", gpu: "Reading display adapters", net: "Listing the reset steps",
    shell: "Reading Explorer and its caches", spooler: "Reading the print queue", bounds: "Reading open windows",
    wifi: "Reading network connections", radio: "Reading adapters and Bluetooth devices", usb: "Reading USB devices",
  };
  const REPAIR_IMPACT = {
    audio: "Dependent audio services briefly stop.",
    gpu: "The screen may blank for about a second.",
    net: "Winsock reset may require a reboot.",
    shell: "The taskbar and Explorer windows briefly close, and windows left off-screen come back.",
    spooler: "Every queued print job will be removed.",
    bounds: "The chosen window is moved back onto a screen.",
    wifi: "The chosen connection drops for a few seconds. Windows asks for administrator once.",
    radio: "The chosen device is disabled and enabled again.",
    usb: "The chosen device is restarted by Plug and Play.",
  };
  const REPAIR_RELATED = { audio: ["swap"], gpu: ["bounds"], net: ["wifi"], wifi: ["net"], radio: ["usb", "wifi"], usb: ["radio"], bounds: ["shell"], shell: ["bounds"], spooler: [] };
  let repairRows = null;
  let repairBusy = "";
  const repairResult = {};
  function repairCount(count, word) { return `${count} ${word}${count === 1 ? "" : "s"}`; }
  /** The large line in the state zone, and the one under it, from the rows. */
  function repairNow(id, rows) {
    const is = (row, word) => String(row.status || "").toLowerCase() === word;
    if (id === "audio") {
      const running = rows.filter((row) => is(row, "running")).length;
      return [!rows.length ? "Not found" : running === rows.length ? "Running" : `${running} of ${rows.length} running`, rows.map((row) => `${row.name}: ${row.status}`).join(" · "), running === rows.length && rows.length ? "ok" : "warn"];
    }
    if (id === "gpu") {
      const adapters = rows.filter((row) => row.detail !== "display endpoint");
      return [`${repairCount(adapters.length, "adapter")}, ${repairCount(rows.length - adapters.length, "display")}`, adapters.map((row) => row.name).join(" · "), ""];
    }
    if (id === "net") return ["Ready", `${repairCount(rows.length, "step")}, run in order. ${REPAIR_IMPACT.net}`, ""];
    if (id === "shell") {
      const explorer = rows.find((row) => row.id === "explorer");
      return [explorer ? `Explorer ${explorer.status}` : "Explorer not found", rows.filter((row) => row.id !== "explorer").map((row) => `${row.name} ${row.detail}`).join(" · "), explorer && is(explorer, "running") ? "ok" : "warn"];
    }
    if (id === "spooler") {
      const service = rows.find((row) => row.id === "service");
      const jobs = rows.length - (service ? 1 : 0);
      return [service ? `${service.status} · ${repairCount(jobs, "queued job")}` : "Spooler not found", REPAIR_IMPACT.spooler, service && is(service, "running") ? (jobs ? "warn" : "ok") : "warn"];
    }
    if (id === "bounds") return [rows.length ? `${repairCount(rows.length, "window")} off-screen` : "Every window is on-screen", rows.length ? "Pick one to move it back into view." : "Nothing to recover.", rows.length ? "warn" : "ok"];
    if (id === "wifi") {
      const adapters = rows.filter((row) => row.id !== "all");
      const up = adapters.filter((row) => is(row, "up")).length;
      return [`${up} of ${repairCount(adapters.length, "connection")} up`, "Pick a connection, or every connection, to reset.", up ? "ok" : "warn"];
    }
    if (id === "radio") return [repairCount(rows.length, "device"), "Pick one to power-cycle it.", ""];
    return [repairCount(rows.length, "USB device"), "Pick one to restart it.", ""];
  }
  function repairRowHtml(id, row, index) {
    if (TARGET_REPAIRS.includes(id)) {
      const busy = repairBusy === row.id;
      return `<button type="button" class="target-row" data-target-id="${esc(row.id)}"${repairBusy ? " disabled" : ""}><span>${icon(busy ? "progress_activity" : "radio_button_unchecked")}<strong>${esc(row.name)}</strong><small>${esc(row.detail)}</small></span><em>${esc(busy ? "Running" : row.status)}</em></button>`;
    }
    const glyph = id === "net" ? "check_circle" : id === "shell" && row.id !== "explorer" ? "database" : id === "spooler" && row.id !== "service" ? "description" : id === "gpu" ? "monitor" : "settings_applications";
    return `<div class="repair-state-row"><code>${id === "net" ? index + 1 : ""}</code>${icon(glyph)}<span><strong>${esc(row.name)}</strong><small class="mono">${esc(row.detail)}</small></span><em class="state-pill">${esc(row.status)}</em></div>`;
  }
  function repairEmpty(id) {
    return id === "bounds" ? "Every visible window is already on-screen." : id === "wifi" ? "No physical network adapters were found on this machine." : TARGET_REPAIRS.includes(id) ? "No matching active devices were found." : "No matching services or devices were found.";
  }
  function renderRepair(tool, afterRun = false) {
    const row = repairTools.find((item) => `repair-${item[0]}` === active);
    if (!row) return;
    const [id, , , , action] = row;
    const targeted = TARGET_REPAIRS.includes(id);
    repairRows = null;
    const refresh = `<button type="button" class="${targeted ? "btn" : "tool-foot-btn"}" data-win-refresh>${icon("refresh")}Inspect again</button>`;
    const related = (REPAIR_RELATED[id] || []).map((other) => {
      const match = repairTools.find((item) => item[0] === other);
      return match ? `<button type="button" class="tool-foot-btn" data-related-tool="repair-${other}">${icon(match[2])}${esc(match[1])}</button>` : "";
    }).join("");
    const main = targeted ? refresh : `<button class="btn primary" type="button" data-repair="${id}"${repairBusy ? " disabled" : ""}>${icon("play_arrow")}${esc(action)}</button>`;
    host.innerHTML = header(tool, `<div class="tool-layout"><div class="tool-main">
      <section class="tool-state" data-repair-tone><div class="tool-state-text"><small>Now</small><strong class="is-loading" data-repair-now>${esc(REPAIR_READING[id])}</strong><span data-repair-note>${esc(REPAIR_IMPACT[id] || "")}</span></div><div class="tool-state-actions">${main}</div></section>
      <h3 class="tool-heading">${targeted ? "Targets" : "What it touches"}</h3>
      <div class="tool-detail"><div class="${targeted ? "target-list" : "repair-designed"}" data-repair-state>${skelRows(REPAIR_PARTS[id] || [])}</div>
      <div data-repair-result>${repairResult[id] ? `<pre class="tool-result" data-tone="${repairResult[id].ok ? "ok" : "bad"}">${esc(repairResult[id].text)}</pre>` : ""}</div></div>
    </div>${foot(REPAIR_READING[id], `${targeted ? "" : refresh}${related}`)}</div>`);
    loadRepair(id, afterRun);
  }
  function drawRepairRows(id) {
    const list = host?.querySelector("[data-repair-state]");
    if (!list || !repairRows || active !== `repair-${id}`) return;
    list.innerHTML = repairRows.length ? repairRows.map((row, index) => repairRowHtml(id, row, index)).join("") : `<div class="win-empty">${repairEmpty(id)}</div>`;
    const [now, note, tone] = repairNow(id, repairRows);
    const strong = host.querySelector("[data-repair-now]");
    if (strong) { strong.textContent = now; strong.classList.remove("is-loading"); }
    const noteNode = host.querySelector("[data-repair-note]");
    if (noteNode && note) noteNode.textContent = note;
    const zone = host.querySelector("[data-repair-tone]");
    if (zone) zone.dataset.tone = tone;
  }
  /** `quiet` keeps a repair's result in the footer while the rows are read
   *  again after it. */
  async function loadRepair(id, quiet = false) {
    try {
      const rows = await work(`repair-targets-${id}`, REPAIR_READING[id] || "Reading repair targets", invoke("repair_targets", { id }));
      if (active !== `repair-${id}`) return;
      repairRows = Array.isArray(rows) ? rows : [];
      drawRepairRows(id);
      if (!quiet) status(`${repairCount(repairRows.length, TARGET_REPAIRS.includes(id) ? "target" : "item")} inspected`, "ok");
    } catch (error) {
      if (active !== `repair-${id}`) return;
      const strong = host?.querySelector("[data-repair-now]");
      if (strong) { strong.textContent = "Could not read"; strong.classList.remove("is-loading"); }
      const list = host?.querySelector("[data-repair-state]");
      if (list) list.innerHTML = `<div class="win-empty">${esc(String(error))}</div>`;
      status(String(error), "bad");
    }
  }
  /** One confirmation for every repair, in WinT's own dialog. Without it the
   *  repair does not run: a repair that runs unasked is worse than none. */
  async function confirmRepair(title, message, confirmLabel, glyph, tone = "danger") {
    if (!window.wintConfirm) { status("Could not ask before running the repair, so nothing was run.", "bad"); return false; }
    return (await window.wintConfirm({ title, message, confirmLabel, tone, icon: glyph })) === true;
  }
  function showRepairResult(id, result) {
    const text = result.ok ? (result.output || "Completed.") : (result.error || "Repair failed.");
    repairResult[id] = { ok: result.ok, text };
    const box = host?.querySelector("[data-repair-result]");
    if (box && active === `repair-${id}`) box.innerHTML = `<pre class="tool-result" data-tone="${result.ok ? "ok" : "bad"}">${esc(text)}</pre>`;
    status(text.split(/\r?\n/)[0], result.ok ? "ok" : "bad");
  }
  async function runTargetRepair(target) {
    const id = active.replace("repair-", "");
    if (repairBusy) return;
    const row = repairRows?.find((item) => item.id === target);
    const tool = repairTools.find((item) => item[0] === id);
    if (!row || !tool) return;
    if (!await confirmRepair(`${tool[1]}: ${row.name}?`, REPAIR_IMPACT[id] || "", tool[1], tool[2], id === "bounds" ? "accent" : "danger")) return;
    repairBusy = target;
    drawRepairRows(id);
    status(id === "wifi" ? `Resetting ${row.name}` : `${tool[1]}: ${row.name}`);
    try {
      const result = await work(`repair-target-${id}`, id === "wifi" ? "Resetting the connection" : `${tool[1]}: ${row.name}`, invoke("repair_target_run", { id, target }));
      repairBusy = "";
      if (active !== `repair-${id}`) return;
      if (result.ok) await loadRepair(id, true); else drawRepairRows(id);
      showRepairResult(id, result);
    } catch (error) {
      repairBusy = "";
      drawRepairRows(id);
      status(String(error), "bad");
    }
  }
  async function runRepair(id) {
    if (repairBusy) return;
    const tool = repairTools.find((x) => x[0] === id);
    if (!tool) return;
    if (!await confirmRepair(`${tool[4]}?`, REPAIR_IMPACT[id] || "", tool[4], tool[2])) return;
    repairBusy = id;
    const button = host?.querySelector(`[data-repair="${id}"]`);
    if (button) button.disabled = true;
    status(`${tool[1]}: running`);
    try {
      const result = await work(`repair-${id}`, `Running ${tool[1]}`, invoke("repair_run", { id }));
      repairBusy = "";
      repairResult[id] = { ok: result.ok, text: result.ok ? (result.output || "Completed.") : (result.error || "Repair failed.") };
      status(repairResult[id].text.split(/\r?\n/)[0], result.ok ? "ok" : "bad");
      if (active === `repair-${id}`) renderRepair(catalog.find((x) => x.id === active), true);
    } catch (error) {
      repairBusy = "";
      if (button?.isConnected) button.disabled = false;
      status(String(error), "bad");
    }
  }
  // Sound, in the new design: one column per side, Output | Input. Each side
  // holds its default device (volume, mute, live level), the devices to pick
  // from and the apps using it. The frame is drawn once and refreshes write
  // into it, so a slider being dragged is never replaced under the pointer.
  const SND_SIDES = [
    { flow: "playback", title: "Output", apps: "Apps playing", appsKey: "playing", glyph: "volume_up", off: "volume_off", none: "No app is playing sound." },
    { flow: "recording", title: "Input", apps: "Apps recording", appsKey: "recording", glyph: "mic", off: "mic_off", none: "No app is recording." },
  ];
  const SND_BARS = 24;
  let snd = { rows: null, apps: null, hist: {}, polling: false, tick: 0, ids: "" };
  // Windows names an endpoint "Headphones (WH-1000XM5)": the part in
  // brackets is the hardware, shown on its own line.
  function sndSplit(name) { const m = /^(.*?)\s*\((.+)\)\s*$/.exec(name || ""); return m ? [m[1], m[2]] : [name || "", ""]; }
  function sndRow(id) { return snd.rows?.find((r) => r.id === id); }
  function sndApp(name) { return name ? name.charAt(0).toUpperCase() + name.slice(1) : name; }
  function renderAudioChooser(tool) {
    snd = { rows: null, apps: null, hist: {}, polling: false, tick: 0, ids: "" };
    const skeleton = `<div class="snd-dev skel"><span class="snd-ring"></span><span class="snd-dev-text"><strong>Reading devices</strong><small>&nbsp;</small></span></div>`;
    const column = (s) => `<section class="snd-col" data-snd-flow="${s.flow}" aria-label="${s.title}">
<h2>${s.title}</h2>
<div class="snd-now">
<div class="snd-now-head"><small>Default</small><strong data-snd-name class="skel-text">Reading devices</strong><span data-snd-hw>&nbsp;</span></div>
<div class="snd-vol"><button type="button" class="snd-mute" data-snd-mute disabled aria-label="Mute">${icon(s.glyph)}</button><input type="range" min="0" max="100" value="0" data-snd-volume disabled aria-label="${s.title} volume"><output data-snd-level>–</output></div>
<div class="snd-meter" data-snd-meter role="img" aria-label="${s.title} level">${"<i></i>".repeat(SND_BARS)}</div>
</div>
<h3>Devices</h3><div class="snd-devices" data-snd-devices>${skeleton.repeat(2)}</div>
<h3>${s.apps}</h3><div class="snd-apps" data-snd-apps><div class="snd-empty skel-text">Reading apps</div></div>
</section>`;
    host.innerHTML = header(tool, `<div class="nd snd"><div class="snd-cols">${SND_SIDES.map(column).join("")}</div>${foot("Reading audio devices", `<button type="button" class="tool-foot-btn" data-snd-test>${icon("play_arrow")}Play test sound</button><button type="button" class="tool-foot-btn" data-related-tool="repair-audio">${icon("restart_alt")}Restart audio</button><button type="button" class="tool-foot-btn quiet" data-snd-settings>${icon("open_in_new")}Windows settings</button>`)}</div>`);
    loadAudioDevices();
    loadAudioApps();
    timer = setInterval(sndPoll, 100);
  }
  async function loadAudioDevices(quiet) {
    try {
      const read = invoke("audio_devices");
      const rows = await (quiet ? read : work("audio-devices", "Reading audio devices", read));
      snd.rows = Array.isArray(rows) ? rows : [];
      snd.ids = snd.rows.map((r) => r.id).sort().join("|");
      drawSound();
      if (!quiet) status(`${snd.rows.length} device${snd.rows.length === 1 ? "" : "s"} read`, "ok");
    } catch (error) { status(String(error), "bad"); }
  }
  async function loadAudioApps() {
    try { snd.apps = await invoke("audio_apps"); drawApps(); }
    catch (error) { snd.apps = { playing: [], recording: [] }; drawApps(); status(String(error), "bad"); }
  }
  function drawSound() {
    if (!host || !snd.rows) return;
    for (const s of SND_SIDES) {
      const col = host.querySelector(`[data-snd-flow="${s.flow}"]`);
      if (!col) continue;
      const list = snd.rows.filter((r) => r.flow === s.flow);
      const cur = list.find((r) => r.isDefault);
      const [name, hw] = cur ? sndSplit(cur.name) : [list.length ? "No default device" : "No device", ""];
      const nameNode = col.querySelector("[data-snd-name]");
      nameNode.textContent = name; nameNode.classList.remove("skel-text");
      col.querySelector("[data-snd-hw]").textContent = hw || " ";
      const mute = col.querySelector("[data-snd-mute]");
      const muted = Boolean(cur?.muted);
      mute.disabled = !cur;
      mute.dataset.sndMute = cur?.id || "";
      mute.classList.toggle("is-muted", muted);
      mute.setAttribute("aria-pressed", String(muted));
      mute.setAttribute("aria-label", `${muted ? "Unmute" : "Mute"} ${name}`);
      mute.innerHTML = icon(muted ? s.off : s.glyph);
      const slider = col.querySelector("[data-snd-volume]");
      slider.disabled = !cur;
      slider.dataset.sndVolume = cur?.id || "";
      slider.setAttribute("aria-label", `${name} volume`);
      if (cur && document.activeElement !== slider) slider.value = String(cur.volume);
      const level = col.querySelector("[data-snd-level]");
      level.textContent = !cur ? "–" : muted ? "muted" : `${cur.volume}%`;
      level.classList.toggle("muted", muted);
      col.querySelector("[data-snd-devices]").innerHTML = list.map((r) => {
        const [n, h] = sndSplit(r.name);
        return `<button type="button" class="snd-dev${r.isDefault ? " on" : ""}" data-snd-default="${esc(r.id)}" aria-pressed="${r.isDefault}"><span class="snd-ring"></span><span class="snd-dev-text"><strong>${esc(n)}</strong><small>${esc(h || " ")}</small></span><em>${r.muted ? "muted" : `${r.volume}%`}</em></button>`;
      }).join("") || `<div class="snd-empty">No active ${s.flow === "playback" ? "output" : "input"} devices.</div>`;
    }
    drawApps();
    drawMeters();
  }
  function drawApps() {
    if (!host || !snd.apps) return;
    for (const s of SND_SIDES) {
      const box = host.querySelector(`[data-snd-flow="${s.flow}"] [data-snd-apps]`);
      if (!box) continue;
      const apps = snd.apps[s.appsKey] || [];
      box.innerHTML = apps.map((a) => {
        const device = sndRow(a.device);
        const on = device ? sndSplit(device.name)[0] : "";
        return `<div class="snd-app"><span class="snd-initial">${esc(sndApp(a.name).charAt(0))}</span><span class="snd-app-text"><strong>${esc(sndApp(a.name))}</strong><small>${esc(on ? `on ${on}` : `PID ${a.pid}`)}</small></span>${a.executable ? `<button type="button" class="snd-btn" data-snd-show="${esc(a.executable)}" aria-label="Show ${esc(sndApp(a.name))} window">Show</button>` : ""}</div>`;
      }).join("") || `<div class="snd-empty">${s.none}</div>`;
    }
  }
  function drawMeters() {
    if (!host || !snd.rows) return;
    for (const s of SND_SIDES) {
      const meter = host.querySelector(`[data-snd-flow="${s.flow}"] [data-snd-meter]`);
      if (!meter) continue;
      const cur = snd.rows.find((r) => r.flow === s.flow && r.isDefault);
      const hist = (cur && !cur.muted && snd.hist[cur.id]) || [];
      const pad = SND_BARS - hist.length;
      [...meter.children].forEach((bar, i) => {
        const peak = i < pad ? 0 : hist[i - pad];
        bar.style.height = `${Math.max(10, peak)}%`;
        bar.classList.toggle("on", peak > 1);
      });
    }
  }
  // Peaks are cheap to read, so they are polled while the tool is open. A
  // device that appears or disappears shows up as a change in the ids, which
  // is the only time the (slower) device list is read again on its own.
  async function sndPoll() {
    if (!host?.isConnected || active !== "repair-swap") { clearInterval(timer); timer = 0; return; }
    if (document.hidden || snd.polling) return;
    snd.polling = true;
    try {
      const levels = await invoke("audio_levels");
      for (const { id, peak } of levels) {
        const h = snd.hist[id] || (snd.hist[id] = []);
        h.push(peak);
        if (h.length > SND_BARS) h.shift();
      }
      drawMeters();
      const ids = levels.map((l) => l.id).sort().join("|");
      if (snd.rows && ids !== snd.ids) { snd.ids = ids; loadAudioDevices(true); loadAudioApps(); }
    } catch (_) {
      // A missed sample leaves the meter as it was; the next one redraws it.
    } finally { snd.polling = false; }
    snd.tick += 1;
    if (snd.tick % 30 === 0) loadAudioApps();
  }
  async function sndDefault(id) {
    const row = sndRow(id);
    if (!row || row.isDefault) return;
    const [name] = sndSplit(row.name);
    const side = row.flow === "playback" ? "output" : "input";
    status(`Setting ${name} as default ${side}`);
    try {
      const result = await work("audio-default", `Setting default ${side}`, invoke("audio_set_default", { id }));
      if (!result.ok) return status(result.error || "Windows did not change the default device.", "bad");
      await loadAudioDevices(true);
      loadAudioApps();
      status(`Default ${side}: ${name}`, "ok");
    } catch (error) { status(String(error), "bad"); }
  }
  async function sndMute(button) {
    const row = sndRow(button.dataset.sndMute);
    if (!row) return;
    const [name] = sndSplit(row.name);
    const muted = !row.muted;
    button.disabled = true;
    try {
      const result = await work("audio-muted", `${muted ? "Muting" : "Unmuting"} ${name}`, invoke("audio_set_muted", { id: row.id, muted }));
      if (!result.ok) return status(result.error || "Windows did not change the mute state.", "bad");
      row.muted = muted;
      drawSound();
      status(`${muted ? "Muted" : "Unmuted"} ${name}`, "ok");
    } catch (error) { status(String(error), "bad"); }
    finally { if (button.isConnected) button.disabled = !sndRow(button.dataset.sndMute); }
  }
  function sndVolumeInput(slider) {
    const out = slider.closest(".snd-vol")?.querySelector("[data-snd-level]");
    if (out && !out.classList.contains("muted")) out.textContent = `${slider.value}%`;
  }
  async function sndVolume(slider) {
    const row = sndRow(slider.dataset.sndVolume);
    if (!row) return;
    const volume = Number(slider.value);
    const [name] = sndSplit(row.name);
    try {
      const result = await work("audio-volume", `Setting ${name} volume`, invoke("audio_set_volume", { id: row.id, volume }));
      if (!result.ok) { status(result.error || "Windows did not change the volume.", "bad"); return loadAudioDevices(true); }
      row.volume = volume;
      drawSound();
      status(`${name} volume ${volume}%`, "ok");
    } catch (error) { status(String(error), "bad"); }
  }
  async function sndTest(button) {
    const cur = snd.rows?.find((r) => r.flow === "playback" && r.isDefault);
    if (!cur) return status("There is no default output device.", "warn");
    const [name] = sndSplit(cur.name);
    button.disabled = true;
    status(`Playing a test sound on ${name}`);
    try {
      const result = await work("audio-test", "Playing test sound", invoke("audio_test", { id: cur.id, flow: "playback" }));
      status(result.ok ? `Played a test sound on ${name}` : (result.error || "Could not play the test sound."), result.ok ? "ok" : "bad");
    } catch (error) { status(String(error), "bad"); }
    finally { if (button.isConnected) button.disabled = false; }
  }
  async function sndSettings() {
    try { await work("open-settings", "Opening Windows sound settings", invoke("sidebar_open_settings", { page: "sound" })); status("Opened Windows sound settings", "ok"); }
    catch (error) { status(String(error), "bad"); }
  }
  async function sndShow(executable) {
    try { await work("audio-show", "Bringing the app to the front", invoke("media_focus", { sourceId: executable, launchTarget: null, title: null, artist: null })); }
    catch (error) { status(String(error), "bad"); }
  }
  // ---- Disk Check -------------------------------------------------------
  // chkdsk is a good tool with a terrible readout: one line, rewritten in
  // place, that says "12 percent complete" without ever saying what it is 12
  // percent of. Everything below exists to turn that into a stage list, a
  // bar that moves, and a verdict in words.

  const DISK_STAGES = [
    ["File records", "description", "Every file record on the volume is read and checked against the master file table."],
    ["Indexes", "list", "Directory indexes are matched against the files they claim to hold."],
    ["Security descriptors", "shield", "Ownership and permissions are verified for every object."],
    ["USN journal", "history", "The change journal is verified against the volume."],
    ["File data", "data_usage", "The contents of each file are read to find unreadable sectors."],
    ["Free space", "space_dashboard", "The volume bitmap is checked against the space actually in use."],
  ];

  /** The three things chkdsk can be asked to do, in order of how much they
   *  touch. Only the last one writes to the volume, and only the last one can
   *  fence off bad media: `/R` reads every sector, moves what it can out of
   *  the ones it cannot read, and records them so NTFS never uses them again.
   *  That is also why it needs the drive to itself and runs for hours. */
  const DISK_MODES = [
    ["readonly", "visibility", "Read-only check", "Reports what is wrong and changes nothing. No administrator rights needed."],
    ["scan", "build", "Online scan", "Windows' own /scan pass. Finds and queues repairs while the volume stays mounted — it never asks to dismount or to check at the next boot."],
    ["repair", "healing", "Repair and check sectors", "Windows' /R pass. Fixes what it finds and reads every sector, marking any it cannot read so they are never used again. Locks the volume and runs for hours."],
  ];
  const DISK_MODE_ARGS = { readonly: "", scan: " /scan /perf", repair: " /R" };

  const diskBytes = (bytes) => {
    const units = ["B", "KB", "MB", "GB", "TB"];
    let value = Number(bytes) || 0, unit = 0;
    while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit += 1; }
    return `${value >= 100 || unit === 0 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`;
  };
  const diskElapsed = () => {
    const end = disk.finished || Date.now();
    const seconds = Math.max(0, Math.round((end - disk.started) / 1000));
    return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, "0")}s`;
  };
  /** How far the whole run is, not how far the current stage is — a bar that
   *  restarts at zero five times is worse than no bar at all. */
  const diskOverall = () => {
    if (!disk.stage) return disk.percent;
    const stages = Math.max(disk.stages || DISK_STAGES.length, disk.stage);
    return Math.min(100, Math.round(((disk.stage - 1) + disk.percent / 100) * (100 / stages)));
  };

  function renderDiskCheck(tool) {
    host.innerHTML = header(tool, `<div class="disk-check">
      <section class="disk-volumes" data-disk-volumes>${diskVolumesHtml()}</section>
      <section class="disk-run">
        <div class="disk-modes">${DISK_MODES.map(([id, glyph, name, detail]) => `<button type="button" class="disk-mode${disk.mode === id ? " on" : ""}" data-disk-mode="${id}" ${disk.running ? "disabled" : ""}><span class="disk-check-mark">${icon(disk.mode === id ? "check" : "")}</span>${icon(glyph)}<span><strong>${name}</strong><small>${esc(detail)}</small>${id !== "readonly" && !disk.elevated ? `<em class="disk-needs-admin">${icon("shield")}Windows asks for administrator when it starts</em>` : ""}</span></button>`).join("")}</div>
        ${disk.mode === "repair" ? `<div class="disk-warning">${icon("warning")}<span><strong>This one takes the drive out of use and takes hours.</strong> A repair pass locks the volume, so close anything reading or writing it first — including torrents seeding from it. It then reads every sector on the disk, which on a large drive runs for hours, and there is no useful progress through that stage beyond the percentage. It is the only mode that writes to the volume.</span></div>` : ""}
        <div class="win-status" data-win-status>${esc(disk.error || diskStatusLine())}</div>
        ${diskProgressHtml()}
        <footer class="disk-action-bar">
          <code>chkdsk ${esc(disk.drive || "C:")}${DISK_MODE_ARGS[disk.mode] || ""}</code>
          <span>${disk.mode === "readonly" ? "A read-only check never writes to the volume." : `Windows ${disk.elevated ? "already granted" : "asks for"} administrator${disk.elevated ? "" : " — one prompt, for this run only"}. It keeps running if you leave this tool.`}</span>
          <button class="btn ${disk.running ? "danger" : "primary"}" data-disk-run>${icon(disk.running ? "stop" : "play_arrow")}${disk.running ? "Stop the check" : "Check this drive"}</button>
        </footer>
      </section>
      <section class="disk-report">
        <header>${icon("assignment")}<strong>What chkdsk reported</strong><button class="btn" data-disk-log>${icon(disk.showLog ? "expand_less" : "expand_more")}${disk.showLog ? "Hide raw output" : "Raw output"}</button></header>
        <div data-disk-summary>${diskSummaryHtml()}</div>
        <pre class="disk-log" data-disk-log-output ${disk.showLog ? "" : "hidden"}>${esc(disk.lines.join("\n"))}</pre>
      </section>
    </div>`);
    if (!disk.loaded) loadDiskVolumes();
  }

  function diskStatusLine() {
    if (disk.stopping) return `Asking chkdsk to stop checking ${disk.drive}…`;
    if (disk.awaitingAdmin) return "Waiting for the Windows administrator prompt for this scan…";
    if (disk.running) return `Checking ${disk.drive} · ${disk.stageName || "starting chkdsk"} · ${diskOverall()}%`;
    if (disk.finished) return `${disk.verdict || "Check finished"} · ${disk.drive} · ${diskElapsed()}`;
    if (!disk.loaded) return "Reading the volumes on this machine…";
    return disk.drive ? `Ready to check ${disk.drive}.` : "Choose a drive to check.";
  }

  function diskVolumesHtml() {
    if (!disk.loaded) return `<div class="disk-volume skeleton"></div><div class="disk-volume skeleton"></div><div class="disk-volume skeleton"></div>`;
    if (!disk.volumes.length) return '<div class="win-empty">No local volumes were found on this machine.</div>';
    return disk.volumes.map((volume) => {
      const used = volume.totalBytes ? Math.round(((volume.totalBytes - volume.freeBytes) / volume.totalBytes) * 100) : 0;
      return `<button type="button" class="disk-volume${disk.drive === volume.letter ? " on" : ""}" data-disk-volume="${esc(volume.letter)}" ${disk.running ? "disabled" : ""}>
        <span class="disk-letter">${esc(volume.letter)}</span>
        <span class="disk-volume-name"><strong>${esc(volume.label || (volume.removable ? "Removable volume" : "Local disk"))}</strong><small>${esc(volume.fileSystem || "Unknown file system")}${volume.system ? " · Windows" : ""}${volume.removable ? " · Removable" : ""}</small></span>
        <span class="disk-volume-space"><span class="disk-bar"><i style="width:${used}%"></i></span><small>${diskBytes(volume.freeBytes)} free of ${diskBytes(volume.totalBytes)}</small></span>
      </button>`;
    }).join("");
  }

  function diskProgressHtml() {
    const stages = disk.stages || DISK_STAGES.length;
    const overall = diskOverall();
    return `<div class="disk-progress${disk.running ? " running" : ""}" data-disk-progress>
      <div class="disk-overall"><span data-disk-phase>${esc(disk.stageName || (disk.awaitingAdmin ? "Waiting for administrator" : disk.running ? "Starting chkdsk" : disk.finished ? "Finished" : "Not started"))}</span><em data-disk-percent>${disk.running || disk.finished ? `${overall}%` : "—"}</em></div>
      <div class="disk-bar big"><i data-disk-fill style="width:${disk.running || disk.finished ? overall : 0}%"></i></div>
      <div class="disk-stages" data-disk-stages>${DISK_STAGES.slice(0, Math.max(stages, disk.stage)).map(([name, glyph, detail], index) => {
        const number = index + 1;
        const state = disk.stage > number || (disk.finished && !disk.error) ? "done" : disk.stage === number ? "now" : "todo";
        return `<div class="disk-stage ${state}" data-disk-stage="${number}">${icon(state === "done" ? "check_circle" : state === "now" ? "progress_activity" : "radio_button_unchecked")}<span><strong>Stage ${number} · ${esc(name)}</strong><small>${esc(detail)}</small></span><em data-disk-stage-percent>${state === "now" ? `${disk.percent}%` : ""}</em></div>`;
      }).join("")}</div>
      <div class="disk-elapsed" data-disk-elapsed>${disk.started ? `Running for ${diskElapsed()}` : "chkdsk reads every file record on the volume; on a large disk this takes minutes."}</div>
    </div>`;
  }

  function diskSummaryHtml() {
    if (!disk.summary.length) return `<div class="win-empty">${disk.running ? "chkdsk reports its findings when the last stage completes." : "Nothing has been checked yet."}</div>`;
    return disk.summary.map((row) => `<div class="disk-summary-row"><span>${esc(row.label)}</span><strong>${esc(row.value)}</strong></div>`).join("");
  }

  async function loadDiskVolumes() {
    try {
      const survey = await work("disk-check-volumes", "Reading local volumes", invoke("chkdsk_volumes"));
      disk.volumes = survey.volumes || [];
      disk.elevated = Boolean(survey.elevated);
      disk.loaded = true;
      if (!disk.drive) disk.drive = (disk.volumes.find((volume) => volume.system) || disk.volumes[0])?.letter || "";
      if (disk.mode === "scan" && !disk.elevated) disk.mode = "readonly";
      if (active === "disk-check") renderDiskCheck(catalog.find((item) => item.id === "disk-check"));
    } catch (error) {
      disk.loaded = true;
      status(String(error), "bad");
    }
  }

  async function startDiskCheck() {
    if (disk.running) return stopDiskCheck();
    if (!disk.drive) return status("Choose a drive to check.", "warn");
    // The online scan needs rights WinT does not have, so Windows is asked for
    // them for this one run. The prompt is what the user sees next, and the
    // panel says so instead of showing a bar that cannot move yet.
    disk = { ...disk, running: true, stopping: false, awaitingAdmin: disk.mode === "scan" && !disk.elevated, percent: 0, stage: 0, stages: 0, stageName: "", lines: [], summary: [], verdict: "", error: "", started: Date.now(), finished: 0 };
    renderDiskCheck(catalog.find((item) => item.id === "disk-check"));
    window.wintWork?.beginWork("disk-check", `Checking ${disk.drive}`, disk.awaitingAdmin ? "Waiting for administrator" : "Starting chkdsk");
    try {
      disk.token = await invoke("chkdsk_start", { options: { drive: disk.drive, mode: disk.mode } });
    } catch (error) {
      disk.running = false;
      disk.error = String(error);
      window.wintWork?.endWork("disk-check");
      renderDiskCheck(catalog.find((item) => item.id === "disk-check"));
    }
  }

  /** Asking is all this can do. An administrator scan belongs to Windows, not
   *  to WinT, so the run itself reports whether it actually stopped. */
  async function stopDiskCheck() {
    disk.stopping = true;
    status(diskStatusLine(), "warn");
    try { await invoke("chkdsk_cancel"); } catch { /* it had already finished */ }
  }

  /** One console fragment from chkdsk. Percentages are patched straight into
   *  the nodes that show them — a full rerender per percent would throw away
   *  the scroll position of the log several times a second. */
  function diskLine(text) {
    const line = String(text || "");
    // The first line is proof the prompt was answered and chkdsk is running.
    if (disk.awaitingAdmin) {
      disk.awaitingAdmin = false;
      window.wintWork?.updateWork?.("disk-check", `${disk.drive} · starting chkdsk`);
      if (active === "disk-check" && host) renderDiskCheck(catalog.find((item) => item.id === "disk-check"));
    }
    disk.lines.push(line);
    if (disk.lines.length > 2000) disk.lines.splice(0, disk.lines.length - 2000);

    const stage = line.match(/Stage (\d+)(?:\s+of\s+(\d+))?\s*[:.]\s*(.*)/i);
    const percent = line.match(/(\d+)\s*percent complete/i);
    const total = line.match(/Total\s+of\s+(\d+)\s+stages/i) || line.match(/(\d+)\s+stages\b/i);
    if (total) disk.stages = Number(total[1]) || disk.stages;
    if (stage) {
      const number = Number(stage[1]);
      if (stage[2]) disk.stages = Number(stage[2]);
      const named = stage[3].replace(/\.+\s*$/, "").trim();
      if (number !== disk.stage) disk.percent = 0;
      disk.stage = number;
      disk.stageName = named || DISK_STAGES[number - 1]?.[0] || `Stage ${number}`;
      window.wintWork?.updateWork?.("disk-check", `${disk.drive} · ${disk.stageName}`);
      if (active === "disk-check" && host) return renderDiskCheck(catalog.find((item) => item.id === "disk-check"));
      return;
    }
    if (percent) disk.percent = Math.min(100, Number(percent[1]) || 0);
    diskCollect(line);
    if (active === "disk-check" && host) diskPaint(percent ? "" : line);
  }

  /** The findings chkdsk prints once, at the end. Kept as label/value pairs so
   *  the report reads as a report rather than as console output. */
  function diskCollect(line) {
    const space = line.match(/^\s*([\d.,]+)\s*KB\s+(.+?)\.?\s*$/i);
    if (space) {
      const kb = Number(space[1].replace(/[.,]/g, ""));
      if (Number.isFinite(kb)) disk.summary.push({ label: space[2].replace(/^in /, "In "), value: diskBytes(kb * 1024) });
      return;
    }
    const counted = line.match(/^\s*([\d.,]+)\s+(.+?(?:processed|files|records|indexes|descriptors|reparse records|unindexed files))\.?\s*$/i);
    if (counted) { disk.summary.push({ label: counted[2], value: counted[1] }); return; }
    if (/found no problems|no further action is required/i.test(line)) disk.verdict = "No problems found";
    else if (/found problems|errors found|corruption/i.test(line)) disk.verdict = "Problems found";
    else if (/bad sectors/i.test(line)) disk.verdict = "Bad sectors reported";
    if (/^Windows |found (no )?problems|action is required|scanned the file system/i.test(line)) disk.summary.push({ label: line.replace(/\s+/g, " ").trim(), value: "" });
  }

  /** Patch the live numbers in place; nothing else in the panel moves. */
  function diskPaint(logLine) {
    const overall = diskOverall();
    const fill = host.querySelector("[data-disk-fill]");
    if (fill) fill.style.width = `${overall}%`;
    const shown = host.querySelector("[data-disk-percent]");
    if (shown) shown.textContent = `${overall}%`;
    const elapsed = host.querySelector("[data-disk-elapsed]");
    if (elapsed) elapsed.textContent = `Running for ${diskElapsed()}`;
    const stageNode = host.querySelector(`[data-disk-stage="${disk.stage}"] [data-disk-stage-percent]`);
    if (stageNode) stageNode.textContent = `${disk.percent}%`;
    const statusNode = host.querySelector("[data-win-status]");
    if (statusNode) statusNode.textContent = diskStatusLine();
    if (logLine && disk.showLog) {
      const log = host.querySelector("[data-disk-log-output]");
      if (log) {
        const atBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 24;
        log.textContent = disk.lines.join("\n");
        if (atBottom) log.scrollTop = log.scrollHeight;
      }
    }
  }

  function diskFinish(payload) {
    const stopped = disk.stopping;
    disk.running = false;
    disk.stopping = false;
    disk.awaitingAdmin = false;
    disk.finished = Date.now();
    disk.error = payload.ok ? "" : (payload.error || "");
    if (payload.ok && !disk.verdict) disk.verdict = "No problems found";
    // A cancelled run comes back as a failure with nothing to say, because
    // stopping it was not a fault of the volume.
    if (!payload.ok && !payload.error) disk.verdict = "Stopped before it finished";
    else if (!payload.ok && !disk.verdict) disk.verdict = stopped ? "Still running" : "chkdsk could not finish";
    if (payload.ok) { disk.stage = disk.stages || disk.stage; disk.percent = 100; }
    window.wintWork?.endWork("disk-check");
    if (active === "disk-check" && host) renderDiskCheck(catalog.find((item) => item.id === "disk-check"));
  }

  // Log tail and Lock inspector in the tool layout. The inputs are drawn once
  // when the tool opens and every reading is written into the page around
  // them, so a path half typed never loses its caret.
  let logLast = { path: "", lines: [], size: 0 };
  function logName(path) { return String(path || "").split(/[\\/]/).filter(Boolean).pop() || path; }
  function renderLogTail(tool) {
    host.innerHTML = header(tool, `<div class="tool-layout"><div class="tool-main">
      <section class="tool-state"><div class="tool-state-text"><small>Now</small><strong data-log-now>Not following</strong><span data-log-note>Choose a local text log to follow.</span></div><div class="tool-state-actions"><button class="btn primary" type="button" data-log-start>${icon("play_arrow")}Follow</button></div></section>
      <div class="win-controls tool-options-fields"><label class="grow">Log file<input data-log-path spellcheck="false" placeholder="C:\\logs\\app.log"></label><label>Lines<input data-log-lines type="number" min="10" max="2000" value="300"></label><label class="grow">Filter<input data-log-filter placeholder="text or regular expression"></label></div>
      <div class="tool-detail"><pre class="log-tail-output" data-log-output></pre></div>
    </div>${foot("Choose a local text log to follow.", `<button type="button" class="tool-foot-btn" data-win-refresh>${icon("refresh")}Read now</button><button type="button" class="tool-foot-btn" data-related-tool="lock-inspector">${icon("lock_open")}Lock inspector</button>`)}</div>`);
  }
  /** The state zone: following or not, and which file. */
  function logState() {
    const now = host?.querySelector("[data-log-now]");
    const note = host?.querySelector("[data-log-note]");
    const button = host?.querySelector("[data-log-start]");
    if (now) now.textContent = timer ? `Following ${logName(logLast.path)}` : logLast.path ? `Paused on ${logName(logLast.path)}` : "Not following";
    if (note) note.textContent = logLast.path ? `${logLast.path} · ${(logLast.size / 1024).toFixed(1)} KB` : "Choose a local text log to follow.";
    if (button) { button.innerHTML = `${icon(timer ? "pause" : "play_arrow")}${timer ? "Pause" : "Follow"}`; button.classList.toggle("primary", !timer); }
  }
  /** The filter applies to the lines already read, as it is typed. */
  function drawLogLines() {
    const out = host?.querySelector("[data-log-output]");
    if (!out) return 0;
    const filter = host.querySelector("[data-log-filter]")?.value || "";
    let rows = logLast.lines;
    if (filter) { try { const re = new RegExp(filter, "i"); rows = rows.filter((line) => re.test(line)); } catch { rows = rows.filter((line) => line.toLowerCase().includes(filter.toLowerCase())); } }
    const atEnd = out.scrollTop + out.clientHeight >= out.scrollHeight - 4;
    out.textContent = rows.join("\n");
    if (atEnd || timer) out.scrollTop = out.scrollHeight;
    return rows.length;
  }
  async function loadLogTail() {
    const path = host.querySelector("[data-log-path]")?.value.trim();
    if (!path) return status("Enter a log file path.", "warn");
    const lines = Number(host.querySelector("[data-log-lines]")?.value) || 300;
    try {
      const result = await work("log-tail", `Reading ${logName(path)}`, invoke("log_tail", { path, lines }));
      logLast = { path, lines: result.lines || [], size: result.size || 0 };
      const shown = drawLogLines();
      logState();
      status(`${shown} lines shown · ${(logLast.size / 1024).toFixed(1)} KB`, "ok");
    } catch (error) { status(String(error), "bad"); }
  }
  function renderLockInspector(tool) {
    host.innerHTML = header(tool, `<div class="tool-layout"><div class="tool-main">
      <section class="tool-state"><div class="tool-state-text"><small>Now</small><strong data-lock-now>No path inspected</strong><span data-lock-note>Restart Manager asks Windows which processes hold a file or folder.</span></div><div class="tool-state-actions"><button class="btn primary" type="button" data-lock-go>${icon("search")}Inspect</button></div></section>
      <div class="win-controls tool-options-fields"><label class="grow">File or folder<input data-lock-path spellcheck="false" placeholder="C:\\code\\project\\target"></label></div>
      <div class="tool-detail" data-lock-results></div>
    </div>${foot("Enter a file or folder, then Inspect.", `<button type="button" class="tool-foot-btn" data-related-tool="ports">${icon("lan")}Processes and ports</button>`)}</div>`);
  }
  function renderClipboard(tool) {
    const rows = readClips();
    if (!clipboardSelected && rows[0]) clipboardSelected = rows[0].id;
    const visible = rows.filter((row) => (clipboardKind === "all" || row.kind === clipboardKind) && (!clipboardPinnedOnly || row.pinned));
    const selected = rows.find((row) => row.id === clipboardSelected) || visible[0] || null;
    if (selected) clipboardSelected = selected.id;
    const count = (kind) => rows.filter((row) => kind === "all" || row.kind === kind).length;
    const kinds = [["all","All","select_all"],["text","Text","notes"],["links","Links","link"],["code","Code","code"],["images","Images","image"]];
    host.innerHTML = header(tool, `<div class="tool-layout"><div class="clipboard-toolbar"><button class="btn primary" data-clip-capture>${icon("content_paste")}Capture current clipboard</button><button class="btn danger" data-clip-clear>${icon("delete")}Forget unpinned</button></div><div class="clipboard-workspace">
      <aside class="clipboard-kinds"><h3>Kinds</h3>${kinds.map(([id,label,glyph])=>`<button class="${clipboardKind===id?'on':''}" data-clip-kind="${id}">${icon(glyph)}<strong>${label}</strong><small>${count(id)}</small></button>`).join("")}</aside>
      <section class="clipboard-list"><header><strong>${clipboardKind === 'all' ? 'All clips' : clipboardKind}</strong><button class="${clipboardPinnedOnly?'on':''}" data-clip-pinned>${icon("push_pin")}Pinned only</button><small>${visible.length} of ${rows.length} entries</small></header><div>${visible.length ? visible.map((row)=>`<button class="clipboard-row${row.id===clipboardSelected?' on':''}" data-clip-row="${esc(row.id)}">${row.kind === 'images' ? `<img src="${esc(row.dataUrl)}" alt="">` : icon(clipIcon(row.kind))}<span><strong>${row.kind === 'images' ? `${esc(row.width || '?')} × ${esc(row.height || '?')} ${esc(row.mime || 'image')}` : esc(row.text.replace(/\s+/g,' ').slice(0,160))}</strong><small>${esc(new Date(row.time).toLocaleString())} · ${row.kind === 'images' ? `${Math.round((row.size || 0) / 1024)} KB` : `${row.text.length} characters`}</small></span>${row.pinned?icon('push_pin'):''}</button>`).join('') : `<div class="win-empty">${rows.length ? 'No clips match this view.' : 'Copy something to start a private local history.'}</div>`}</div></section>
      <aside class="clipboard-detail">${selected ? `<header>${icon(clipIcon(selected.kind))}<strong>Entry</strong><small>${esc(selected.kind)}</small></header>${selected.kind === 'images' ? `<div class="clipboard-image-preview"><img src="${esc(selected.dataUrl)}" alt="Clipboard image"></div>` : `<pre>${esc(selected.text)}</pre>`}<dl><dt>Captured</dt><dd>${esc(new Date(selected.time).toLocaleString())}</dd><dt>Size</dt><dd>${selected.kind === 'images' ? `${esc(selected.width)} × ${esc(selected.height)} · ${Math.round((selected.size || 0) / 1024)} KB` : `${selected.text.length} characters`}</dd><dt>Format</dt><dd>${esc(selected.mime || 'text/plain')}</dd><dt>Store</dt><dd>local · up to 250 entries</dd></dl><footer><button class="btn primary" data-clip-copy>${icon('content_copy')}Copy back</button><button class="btn" data-clip-pin>${icon('push_pin')}${selected.pinned?'Unpin':'Pin'}</button><button class="btn danger" data-clip-forget>${icon('delete')}Forget</button></footer>` : '<div class="win-empty">Select an entry to inspect it.</div>'}</aside>
    </div>${foot(`${rows.length} ${rows.length === 1 ? "entry" : "entries"} · recorded while WinT runs, whether or not this tool is open`)}</div>`);
  }
  // The listener already records every copy; this is for the case where the
  // clipboard was filled before WinT started, or by an app that replaced its
  // own entry without announcing it.
  async function captureClipboard() {
    try {
      const clip = await work("clip-capture", "Reading the clipboard", invoke("clipboard_capture"));
      if (!clip) return status("The clipboard holds nothing WinT can keep, or it is already the newest entry.", "warn");
      setClips([clip, ...clipboardRows.filter((row) => row.id !== clip.id)]);
      clipboardSelected = clip.id;
      renderClipboard(catalog.find((item) => item.id === "clipboard"));
      status("Clipboard entry captured.", "ok");
    } catch (error) { status(String(error), "bad"); }
  }
  async function updateSelectedClip(action) {
    const row = clipboardRows.find((item) => item.id === clipboardSelected);
    if (!row) return;
    try {
      const rows = action === "pin"
        ? await invoke("clipboard_pin", { id: row.id, pinned: !row.pinned })
        : await invoke("clipboard_forget", { id: row.id });
      setClips(rows);
      if (action === "forget") clipboardSelected = clipboardRows[0]?.id || "";
      lastStatus = { tool: "clipboard", message: action === "forget" ? "Entry forgotten." : row.pinned ? "Entry unpinned." : "Entry pinned.", tone: "ok" };
      renderClipboard(catalog.find((item) => item.id === "clipboard"));
    } catch (error) { status(String(error), "bad"); }
  }
  async function clearClips() {
    if (!window.wintConfirm) return status("Could not ask before forgetting, so nothing was forgotten.", "bad");
    const unpinned = clipboardRows.filter((row) => !row.pinned).length;
    if (!unpinned) return status("There are no unpinned entries to forget.", "warn");
    const answer = await window.wintConfirm({ title: "Forget unpinned entries?", message: `${unpinned} unpinned ${unpinned === 1 ? "entry is" : "entries are"} deleted from this PC. Pinned entries stay.`, confirmLabel: "Forget", tone: "danger", icon: "delete" });
    if (answer !== true) return;
    try {
      setClips(await invoke("clipboard_clear"));
      clipboardSelected = clipboardRows[0]?.id || "";
      renderClipboard(catalog.find((item) => item.id === "clipboard"));
      status("Unpinned entries forgotten.", "ok");
    } catch (error) { status(String(error), "bad"); }
  }
  async function inspectLocks() {
    const path = host.querySelector("[data-lock-path]")?.value.trim();
    if (!path) return status("Enter a file or folder path.", "warn");
    const results = host.querySelector("[data-lock-results]");
    const now = host.querySelector("[data-lock-now]");
    const note = host.querySelector("[data-lock-note]");
    if (results) results.innerHTML = skelRows([`Processes holding ${logName(path)}`]);
    if (now) { now.textContent = `Inspecting ${logName(path)}`; now.classList.add("is-loading"); }
    status(`Asking Restart Manager about ${path}`);
    try {
      const rows = await work("lock-inspect", `Inspecting locks on ${path}`, invoke("lock_inspect", { path }));
      if (active !== "lock-inspector") return;
      if (results) results.innerHTML = rows.length ? `<table class="win-table"><thead><tr><th>Process</th><th>PID</th><th>Service</th><th>Restartable</th></tr></thead><tbody>${rows.map((r) => `<tr><td>${esc(r.name || "Unknown")}</td><td class="mono">${esc(r.pid)}</td><td>${esc(r.service || "—")}</td><td>${r.restartable ? "yes" : "no"}</td></tr>`).join("")}</tbody></table>` : `<div class="win-empty">Windows reports no process holding this path.</div>`;
      if (now) { now.textContent = rows.length ? `${rows.length} process${rows.length === 1 ? "" : "es"} hold it` : "Nothing holds it"; now.classList.remove("is-loading"); }
      if (note) note.textContent = path;
      status(`${rows.length} locking process${rows.length === 1 ? "" : "es"}`, rows.length ? "warn" : "ok");
    } catch (error) {
      if (results) results.innerHTML = "";
      if (now) { now.textContent = "Could not inspect"; now.classList.remove("is-loading"); }
      status(String(error), "bad");
    }
  }
  function click(event) {
    const helpTool=event.target.closest('[data-help-tool]');if(helpTool){window.wintShell?.openTool(helpTool.dataset.helpTool);return;}
    const cliCopy=event.target.closest('[data-cli-copy]');if(cliCopy){window.wintCopy.copy(cliCopy.dataset.cliCopy,cliCopy).catch(()=>{});return;}
    const cliToggleButton=event.target.closest('[data-cli-toggle]');if(cliToggleButton){cliToggle(cliToggleButton);return;}
    if(event.target.closest('[data-cli-recheck]')){refreshCliPage();return;}
    const cliAdminButton=event.target.closest('[data-cli-admin]');if(cliAdminButton){cliAdmin(cliAdminButton);return;}
    if(event.target.closest('[data-cli-aliases]')){cliOpenAliases(null);return;}
    if(event.target.closest('[data-cli-copy-report]')){navigator.clipboard.writeText(cliReport()).then(()=>cliSay('Details copied.','ok'),()=>cliSay('Could not copy the details.','bad'));return;}
    if (event.target.closest("[data-close-win]")) return window.wintShell?.openTool("overview");
    const pop = event.target.closest("[data-popout-tool]");
    if (pop) return window.wintShell?.popOutTool?.(pop.dataset.popoutTool);
    const pin = event.target.closest("[data-win-pin]");
    if (pin) { window.wintShell?.toggleToolPin(pin.dataset.winPin); return render(); }
    const sndDef=event.target.closest("[data-snd-default]");if(sndDef)return sndDefault(sndDef.dataset.sndDefault);
    const sndMuteBtn=event.target.closest("[data-snd-mute]");if(sndMuteBtn)return sndMute(sndMuteBtn);
    const sndTestBtn=event.target.closest("[data-snd-test]");if(sndTestBtn)return sndTest(sndTestBtn);
    if(event.target.closest("[data-snd-settings]"))return sndSettings();
    const sndShowBtn=event.target.closest("[data-snd-show]");if(sndShowBtn)return sndShow(sndShowBtn.dataset.sndShow);
    const related=event.target.closest("[data-related-tool]");if(related){window.wintShell?.openTool(related.dataset.relatedTool);return;}
    if (event.target.closest("[data-win-refresh]")) return active === "events" ? loadEvents() : active === "registry" ? (regMode === "watch" ? pollRegistry() : loadRegistry()) : active === "system" ? loadSystem() : active === "log-tail" ? loadLogTail() : active === "lock-inspector" ? inspectLocks() : render();
    if (event.target.closest("[data-tracker-toggle]")) return setTrackerEnabled(!trackerStatus.enabled);
    if (event.target.closest("[data-awake-toggle]")) return setKeepAwake(!awakeActive, awakeDuration);
    const awakeFlag=event.target.closest("[data-awake-flag]");if(awakeFlag){const id=awakeFlag.dataset.awakeFlag;if(id==="system"){awakeSystem=!awakeSystem;if(!awakeSystem)awakeAway=false;}if(id==="display")awakeDisplay=!awakeDisplay;if(id==="away"){awakeAway=!awakeAway;if(awakeAway)awakeSystem=true;}if(awakeActive){return setKeepAwake(true,awakeUntil?Math.max(1,Math.ceil((awakeUntil-Date.now())/60000)):0);}return renderKeepAwake(catalog.find((x)=>x.id===active));}
    const awakeDurationButton=event.target.closest("[data-awake-duration]");if(awakeDurationButton){awakeDuration=Number(awakeDurationButton.dataset.awakeDuration);if(awakeActive)return setKeepAwake(true,awakeDuration);return renderKeepAwake(catalog.find((x)=>x.id===active));}if(event.target.closest("[data-awake-power]")){invoke("sidebar_open_settings",{page:"power"}).then(()=>status("Opened Windows power settings.","ok")).catch((error)=>status(String(error),"bad"));return;}
    if(event.target.closest("[data-awake-schedule-toggle]"))return saveAwakeSchedule({enabled:!awakeSchedule.enabled});
    const awakeDay=event.target.closest("[data-awake-day]");if(awakeDay){const day=Number(awakeDay.dataset.awakeDay);const days=(awakeSchedule.days||[]).includes(day)?awakeSchedule.days.filter((x)=>x!==day):[...(awakeSchedule.days||[]),day].sort();return saveAwakeSchedule({days});}
    const awakeDays=event.target.closest("[data-awake-days]");if(awakeDays)return saveAwakeSchedule({days:awakeDays.dataset.awakeDays.split(",").map(Number)});
    if(event.target.closest("[data-awake-nudge]")){awakeNudge=!awakeNudge;if(awakeActive)return setKeepAwake(true,awakeDuration);return renderKeepAwake(catalog.find((x)=>x.id==="keep-awake"));}
    const awakeEvery=event.target.closest("[data-awake-nudge-every]");if(awakeEvery){awakeNudgeSeconds=Number(awakeEvery.dataset.awakeNudgeEvery);if(awakeActive)return setKeepAwake(true,awakeDuration);return renderKeepAwake(catalog.find((x)=>x.id==="keep-awake"));}
    const awakePreset=event.target.closest("[data-awake-preset]");if(awakePreset){const name=awakePreset.dataset.awakePresetName;awakeSystem=true;awakeDisplay=name==="Presenting"||name==="Attached debugger";awakeAway=name==="Overnight transfer";return setKeepAwake(true,Number(awakePreset.dataset.awakePreset));}
    const awakeCopy=event.target.closest("[data-awake-copy]");if(awakeCopy){const call=host.querySelector(".awake-call code")?.textContent||"";return window.wintCopy.copy(call,awakeCopy).catch(()=>{});}
    if (event.target.closest("[data-tracker-export]")) return exportTrackerCsv();
    if (event.target.closest("[data-tracker-clear]")) return clearTrackerHistory();
    const trackerRangeButton=event.target.closest("[data-tracker-range]");if(trackerRangeButton){trackerRange=trackerRangeButton.dataset.trackerRange;trackerSelected="";return loadTrackerSessions();}
    const trackerApp=event.target.closest("[data-tracker-app]");if(trackerApp){trackerSelected=trackerApp.dataset.trackerApp;return renderTimeTracker(catalog.find((x)=>x.id==="time-tracker"));}
    const dockToolFilterButton=event.target.closest("[data-dock-tool-filter]");if(dockToolFilterButton){dockToolFilter=dockToolFilterButton.dataset.dockToolFilter;return renderSidebar(catalog.find((x)=>x.id==="sidebar"));}
    if(event.target.closest("[data-dock-tools-clear]")){bar={...bar,tools:[]};saveBar();return renderSidebar(catalog.find((x)=>x.id==="sidebar"));}
    if(event.target.closest("[data-dock-toggle]"))return dockCall(dock.docked?"sidebar_close":"sidebar_open",dock.docked?undefined:{edge:dock.edge,width:dock.width,hideTaskbar:bar.hideTaskbar!==false,hideCompletely:bar.hideTaskbarCompletely===true});
    const dockEdge=event.target.closest("[data-dock-edge]");if(dockEdge){const edge=dockEdge.dataset.dockEdge;if(dock.docked)return dockCall("sidebar_configure",{edge});dock={...dock,edge};return renderSidebar(catalog.find((x)=>x.id==="sidebar"));}
    if(event.target.closest('[data-clip-capture]'))return captureClipboard();
    if(event.target.closest('[data-clip-clear]'))return clearClips();
    const clipKindButton=event.target.closest('[data-clip-kind]');if(clipKindButton){clipboardKind=clipKindButton.dataset.clipKind;return renderClipboard(catalog.find((item)=>item.id==='clipboard'));}
    if(event.target.closest('[data-clip-pinned]')){clipboardPinnedOnly=!clipboardPinnedOnly;return renderClipboard(catalog.find((item)=>item.id==='clipboard'));}
    const clipRow=event.target.closest('[data-clip-row]');if(clipRow){clipboardSelected=clipRow.dataset.clipRow;return renderClipboard(catalog.find((item)=>item.id==='clipboard'));}
    const clipCopy=event.target.closest('[data-clip-copy]');if(clipCopy){const row=readClips().find((item)=>item.id===clipboardSelected);if(!row)return;if(row.kind==='images'){const blob=dataUrlBlob(row.dataUrl);navigator.clipboard.write([new ClipboardItem({[blob.type]:blob})]).then(()=>window.wintCopy.feedback(clipCopy,true)).catch(()=>window.wintCopy.feedback(clipCopy,false));}else window.wintCopy.copy(row.text,clipCopy).catch(()=>{});return;}
    if(event.target.closest('[data-clip-pin]'))return updateSelectedClip('pin');
    if(event.target.closest('[data-clip-forget]'))return updateSelectedClip('forget');
    if (event.target.closest("[data-event-stream]")) { if(timer){clearInterval(timer);timer=0;eventState();status("Paused.");}else{timer=setInterval(loadEvents,3000);eventState();loadEvents();} return; }
    const preset=event.target.closest('[data-event-preset]');if(preset){host.querySelector('[data-event-text]').value=preset.dataset.eventPreset;return loadEvents();}
    if(event.target.closest('[data-event-clear]')){eventRows=[];eventSelected=0;host.querySelector('[data-event-results]').innerHTML='<div class="win-empty">The captured events were cleared.</div>';host.querySelector('[data-event-detail]').innerHTML=renderEventDetail();return status('Captured events cleared.');}
    const eventRow=event.target.closest('[data-event-row]');if(eventRow){eventSelected=Number(eventRow.dataset.eventRow);for(const row of host.querySelectorAll('[data-event-row]'))row.classList.toggle('on',row===eventRow);host.querySelector('[data-event-detail]').innerHTML=renderEventDetail();return;}
    const detailTab=event.target.closest('[data-event-detail-tab]');if(detailTab){eventDetailTab=detailTab.dataset.eventDetailTab;host.querySelector('[data-event-detail]').innerHTML=renderEventDetail();return;}
    if (event.target.closest("[data-reg-go]")) return loadRegistry();
    const mode=event.target.closest('[data-reg-mode]');if(mode){clearInterval(timer);timer=0;regMode=mode.dataset.regMode;return renderRegistry(catalog.find((x)=>x.id==='registry'));}
    const jump=event.target.closest('[data-reg-jump]');if(jump){regPath=jump.dataset.regJump;regMode='browse';return renderRegistry(catalog.find((x)=>x.id==='registry'));}
    if(event.target.closest('[data-reg-up]')){const cut=regPath.lastIndexOf('\\');if(cut>0)regPath=regPath.slice(0,cut);return renderRegistry(catalog.find((x)=>x.id==='registry'));}
    const valueRow=event.target.closest('[data-reg-value]');if(valueRow){regSelected=valueRow.dataset.regValue;for(const row of host.querySelectorAll('[data-reg-value]'))row.classList.toggle('on',row===valueRow);return renderRegistryDetail();}
    if(event.target.closest('[data-reg-save]')){const row=regRows.find((r)=>r.name===regSelected);if(!row)return;return changeRegistry({path:regPath,name:row.name,kind:host.querySelector('[data-reg-kind]').value,value:host.querySelector('[data-reg-data]').value,delete:false});}
    if(event.target.closest('[data-reg-watch]')){const button=event.target.closest('[data-reg-watch]');if(timer){clearInterval(timer);timer=0;button.innerHTML=`${icon('play_arrow')}Start watch`;return status('Watch paused.');}regWatch.clear();pollRegistry();timer=setInterval(pollRegistry,2000);button.innerHTML=`${icon('pause')}Pause`;return status(`Watching ${regPath}…`,'ok');}
    if(event.target.closest("[data-log-start]")){if(timer){clearInterval(timer);timer=0;logState();return status("Tail paused.");}if(!host.querySelector("[data-log-path]")?.value.trim())return status("Enter a log file path.","warn");timer=setInterval(loadLogTail,1500);logState();loadLogTail();return;}
    const diskVolume=event.target.closest("[data-disk-volume]");if(diskVolume){if(disk.running)return;disk.drive=diskVolume.dataset.diskVolume;return renderDiskCheck(catalog.find((item)=>item.id==="disk-check"));}
    const diskMode=event.target.closest("[data-disk-mode]");if(diskMode){if(disk.running)return;disk.mode=diskMode.dataset.diskMode;return renderDiskCheck(catalog.find((item)=>item.id==="disk-check"));}
    if(event.target.closest("[data-disk-log]")){disk.showLog=!disk.showLog;return renderDiskCheck(catalog.find((item)=>item.id==="disk-check"));}
    if(event.target.closest("[data-disk-run]"))return startDiskCheck();
    if(event.target.closest("[data-lock-go]"))return inspectLocks();
    const scopeButton=event.target.closest('[data-system-scope]');if(scopeButton){systemScope=scopeButton.dataset.systemScope;systemSelected='Path';return renderSystemEnvironment();}
    const variable=event.target.closest('[data-system-var]');if(variable){systemSelected=variable.dataset.systemVar;return renderSystemEnvironment();}
    const key=event.target.closest("[data-reg-key]"); if(key){regPath += `\\${key.dataset.regKey}`;regSelected='';return renderRegistry(catalog.find((x)=>x.id==='registry')); }
    const del=event.target.closest("[data-reg-delete]"); if(del){const key=`reg:${del.dataset.regDelete}`;if(armed!==key){armed=key;renderRegistryDetail();status(`Click delete again to confirm ${del.dataset.regDelete}.`,"warn");return;}return changeRegistry({path:regPath,name:del.dataset.regDelete,kind:"REG_SZ",value:"",delete:true});}
    const repair=event.target.closest("[data-repair]"); if(repair)return runRepair(repair.dataset.repair);
    const target=event.target.closest("[data-target-id]");if(target)return runTargetRepair(target.dataset.targetId);
  }

  function preparePopout(id) {
    if (id !== "events" || active !== "events" || !host) return;
    const transfer = {
      channels: [...host.querySelectorAll("[data-event-channel]:checked")].map((x) => x.value),
      levels: [...host.querySelectorAll("[data-event-level]:checked")].map((x) => x.value),
      text: host.querySelector("[data-event-text]")?.value || "",
      rows: eventRows,
      selected: eventSelected,
      detailTab: eventDetailTab,
      streaming: Boolean(timer),
    };
    try {
      localStorage.setItem(EVENT_TRANSFER_KEY, JSON.stringify(transfer));
    } catch (_) {
      // Event XML can be unusually large. Preserve the live subscription and
      // filters even when the captured row payload exceeds the storage quota.
      try { localStorage.setItem(EVENT_TRANSFER_KEY, JSON.stringify({ ...transfer, rows: [] })); } catch (_) { /* open with defaults */ }
    }
    clearInterval(timer);
    timer = 0;
  }

  function restoreEventPopout() {
    let transfer = null;
    try {
      transfer = JSON.parse(localStorage.getItem(EVENT_TRANSFER_KEY) || "null");
      if (transfer) localStorage.removeItem(EVENT_TRANSFER_KEY);
    } catch (_) { /* malformed or unavailable handoff */ }
    if (!transfer) return;
    for (const input of host.querySelectorAll("[data-event-channel]")) input.checked = transfer.channels?.includes(input.value) === true;
    for (const input of host.querySelectorAll("[data-event-level]")) input.checked = transfer.levels?.includes(input.value) === true;
    const text = host.querySelector("[data-event-text]");
    if (text) text.value = transfer.text || "";
    eventRows = Array.isArray(transfer.rows) ? transfer.rows : [];
    eventSelected = Math.min(Number(transfer.selected) || 0, Math.max(0, eventRows.length - 1));
    eventDetailTab = transfer.detailTab === "xml" ? "xml" : "message";
    const out = host.querySelector("[data-event-results]");
    if (out && eventRows.length) out.innerHTML = eventRows.map((row,index) => `<button class="event-row${index===eventSelected?' on':''}" data-event-row="${index}" type="button"><time>${esc(new Date(row.time).toLocaleTimeString())}</time><span class="event-level ${esc((row.level || "").toLowerCase())}">${esc(row.level || "Log")}</span><strong>${esc(row.provider)}</strong><code>${esc(row.id)}</code><small>${esc(row.channel)}</small><p>${esc((row.message||'No message').split(/\r?\n/)[0])}</p></button>`).join("");
    const detail = host.querySelector("[data-event-detail]");
    if (detail) detail.innerHTML = renderEventDetail();
    if (transfer.streaming) {
      timer = setInterval(loadEvents, 3000);
      eventState();
    }
  }
  function exportState(id) {
    const live = (id || active) === "security-audit";
    return { active:id||active, html:live?"":(active===(id||active)?host?.innerHTML||"":""), running:Boolean(timer), armed,
      audit: live ? window.wintSecurityAudit?.exportState?.() || null : null,
      regPath,regRows,regSelected,regMode,regWatch:[...regWatch],regFeed,eventRows,eventSelected,eventDetailTab,
      systemMode,systemScope,systemReport,systemSelected,clipboardKind,clipboardPinnedOnly,clipboardSelected,
      trackerRange,trackerSelected };
  }
  function importState(state) {
    if(!state)return;
    clearInterval(timer);timer=0;clearInterval(awakeTimer);awakeTimer=0;
    ({armed,regPath,regRows,regSelected,regMode,regFeed,eventRows,eventSelected,eventDetailTab,
      systemMode,systemScope,systemReport,systemSelected,clipboardKind,clipboardPinnedOnly,clipboardSelected,
      trackerRange,trackerSelected}=state);
    regWatch=new Map(state.regWatch||[]);handoffHtml=state.html||"";handoffRunning=state.running===true;
    // Handed to PC Detective by its own mount, whenever that happens: the
    // tool is loaded on demand and may not exist yet.
    if(state.audit)window.wintAuditHandoff=state.audit;
  }
  function resumeHandoff(id){
    if(id==="security-audit"){handoffHtml="";handoffRunning=false;return;}
    if(handoffHtml){host.innerHTML=handoffHtml;handoffHtml="";}
    if(handoffRunning&&!timer){
      const tick=id==="events"?loadEvents:id==="registry"?pollRegistry:id==="log-tail"?loadLogTail:null;
      if(tick)timer=setInterval(tick,id==="events"?3000:id==="registry"?2000:1500);
    }
    handoffRunning=false;
    if(id==="keep-awake")refreshKeepAwake();
  }
  window.wintWindowsTools = {
    catalog: () => catalog.map((x) => ({ ...x })),
    mount(node) { host = node; host.onclick = click; host.oninput = (event) => { if(event.target.closest("[data-event-text]")){clearTimeout(eventTextTimer);eventTextTimer=setTimeout(loadEvents,300);return;} if(event.target.closest("[data-log-filter]")){drawLogLines();return;} const toolSearch=event.target.closest("[data-dock-tool-search]");if(toolSearch){dockToolQuery=toolSearch.value;filterDockTools();return;} const barSize=event.target.closest("[data-dock-size]");if(barSize){const key=barSize.dataset.dockSize;bar={...bar,[key]:Number(barSize.value)};saveBar();host.querySelector(`[data-dock-size-out="${key}"]`)?.replaceChildren(`${barSize.value} px`);return;} const sndVol=event.target.closest("[data-snd-volume]");if(sndVol)return sndVolumeInput(sndVol); const width=event.target.closest("[data-dock-width]");if(width)host.querySelector("[data-dock-width-out]")?.replaceChildren(`${width.value} dip`); }; host.onchange = (event) => { if(event.target.closest("[data-event-channel],[data-event-level]")){eventState();loadEvents();return;} if(event.target.closest("[data-log-lines]")){if(timer)loadLogTail();return;} const toolChoice=event.target.closest("[data-dock-tool-choice]");if(toolChoice){const tool=(toolCatalog||[]).find((x)=>x.id===toolChoice.dataset.dockToolChoice);if(tool){const without=barTools().filter((x)=>x.id!==tool.id);bar={...bar,tools:toolChoice.checked?[...without,{id:tool.id,name:tool.name,icon:tool.icon}]:without};saveBar();renderSidebar(catalog.find((x)=>x.id==="sidebar"));requestAnimationFrame(()=>host.querySelector("[data-dock-tool-search]")?.focus());}return;} const preset=event.target.closest("[data-dock-preset]");if(preset){bar={...bar,iconSize:Number(preset.dataset.iconSize),textSize:Number(preset.dataset.textSize),trayIconSize:Number(preset.dataset.trayIconSize)};return saveBar();} const media=event.target.closest("[data-dock-media]");if(media){bar={...bar,mediaMode:media.value};return saveBar();} const onStart=event.target.closest("[data-dock-on-start]");if(onStart){bar={...bar,dockOnStart:onStart.checked};return saveBar();} const seconds=event.target.closest("[data-dock-clock-seconds]");if(seconds){bar={...bar,clockSeconds:seconds.checked};return saveBar();} const hideBar=event.target.closest("[data-dock-hide-taskbar]");if(hideBar){bar={...bar,hideTaskbar:hideBar.checked};saveBar();host.querySelectorAll("[data-dock-hide-taskbar-completely]").forEach((box)=>{box.disabled=!hideBar.checked;});return dock.docked?dockCall("sidebar_configure",{hideTaskbar:hideBar.checked,hideCompletely:bar.hideTaskbarCompletely===true}):undefined;} const hideAll=event.target.closest("[data-dock-hide-taskbar-completely]");if(hideAll){bar={...bar,hideTaskbarCompletely:hideAll.checked};saveBar();return dock.docked?dockCall("sidebar_configure",{hideCompletely:hideAll.checked}):undefined;} const barSlot=event.target.closest("[data-dock-slot]");if(barSlot){bar={...bar,slots:{...bar.slots,[barSlot.dataset.dockSlot]:barSlot.checked}};return saveBar();} const dockWidth=event.target.closest("[data-dock-width]");if(dockWidth){dock={...dock,width:Number(dockWidth.value)};return dockCall("sidebar_configure",{width:dock.width});} const sndVol=event.target.closest("[data-snd-volume]");if(sndVol)return sndVolume(sndVol); const from=event.target.closest("[data-awake-from]");if(from){const minute=awakeMinutes(from.value);if(minute!==null)saveAwakeSchedule({startMinute:minute});return;} const to=event.target.closest("[data-awake-to]");if(to){const minute=awakeMinutes(to.value);if(minute!==null)saveAwakeSchedule({endMinute:minute});} }; host.onkeydown = (e) => { if (e.key !== "Enter") return; if(e.target.matches("[data-event-text]"))loadEvents();else if(e.target.matches("[data-reg-path]"))loadRegistry();else if(e.target.matches("[data-log-path],[data-log-filter]"))loadLogTail();else if(e.target.matches("[data-lock-path]"))inspectLocks(); }; render(); },
    open(id) { if (!catalog.some((x) => x.id === id)) return; active = id; render(); if (id === "events") restoreEventPopout(); resumeHandoff(id); },
    opened() { if (active === "events" && timer) loadEvents(); },
    active: () => active,
    preparePopout,
    exportState,
    importState,
  };
})();
