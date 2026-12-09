// Popped-out tool window. Each tool remounts here independently — there is no
// shared session the way terminals have — and docks back by telling WinT to
// open it again and destroying this frame.

(async () => {
  const invoke = window.__TAURI__.core.invoke;
  const emit = window.__TAURI__.event.emit;
  const listen = window.__TAURI__.event.listen;
  const win = window.__TAURI__.window.getCurrentWindow();

  const id = new URLSearchParams(location.search).get("id");
  const instance = new URLSearchParams(location.search).get("instance") || null;
  const host = document.getElementById("tool-host");
  const PREFS_KEY = "wint.prefs.v1";
  const ONTOP_KEY = "wint.tools.ontop.v1";

  let handedOver = false;
  let closed = false;

  const readPrefs = () => {
    try {
      return JSON.parse(localStorage.getItem(PREFS_KEY) || "{}");
    } catch {
      return {};
    }
  };

  const writePrefs = (patch) => {
    try {
      const next = { ...readPrefs(), ...patch };
      localStorage.setItem(PREFS_KEY, JSON.stringify(next));
      return next;
    } catch {
      return readPrefs();
    }
  };

  const applyTheme = () => {
    // Opener query wins — it matches the native webview colour set at create.
    const fromQuery = new URLSearchParams(location.search).get("theme");
    const fromPrefs = readPrefs().theme;
    const theme = fromQuery === "light" || fromQuery === "dark"
      ? fromQuery
      : fromPrefs === "light" || fromPrefs === "dark"
        ? fromPrefs
        : "dark";
    document.documentElement.dataset.theme = theme;
  };
  applyTheme();

  // Window was created visible(false). Reveal only after theme + chrome have
  // painted so the user never sees white → black → grey → content.
  let revealed = false;
  const reveal = async () => {
    if (revealed) return;
    revealed = true;
    await new Promise((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(resolve));
    });
    await win.show().catch(() => {});
    await win.setFocus().catch(() => {});
  };
  const revealFallback = setTimeout(() => { reveal(); }, 2000);

  // The loading screen is painted by tool.html and is already naming the tool
  // from the URL. From here it only ever gets a truer phase, or goes away.
  const boot = document.getElementById("tool-loading");
  const bootName = document.getElementById("tool-loading-name");
  const bootPhase = document.getElementById("tool-loading-phase");
  const showBoot = (name, phase) => {
    if (!boot) return;
    if (name && bootName) bootName.textContent = name;
    if (phase && bootPhase) bootPhase.textContent = phase;
    boot.hidden = false;
  };
  const hideBoot = () => {
    if (boot) boot.hidden = true;
  };
  /** A window that cannot mount its tool keeps this screen and says why, so
   *  the reason is never traded for an empty page. */
  const failBoot = (message) => {
    if (!boot) return;
    boot.querySelector(".tool-loading-ring")?.remove();
    boot.querySelector(".tool-loading-body")?.remove();
    if (bootPhase) bootPhase.textContent = message;
    boot.hidden = false;
    // A dead end needs a way out, and closing the window to open it again
    // from WinT is a long way round. A reload re-runs this whole file - the
    // tool's code fetch, its saved state, its mount - which is every step
    // that can have failed.
    const retry = document.getElementById("tool-loading-retry");
    if (retry && retry.hidden) {
      retry.hidden = false;
      retry.addEventListener("click", () => {
        retry.disabled = true;
        retry.textContent = "Retrying…";
        location.reload();
      }, { once: true });
      retry.focus();
    }
  };

  /** The file each tool lives in. A window loads its own and nothing else.
   *
   *  Anything not named here is one of the two catalogs — Utilities and
   *  Windows tools — which own a whole shelf of ids between them, so those are
   *  the fallback rather than an error. */
  const TOOL_SCRIPTS = {
    ports: "ports-tool.js?v=1",
    dns: "dns.js",
    hosts: "hosts.js",
    network: "network.js?v=0.28.2",
    "path-ping": "path-ping.js",
    explorer: "explorer.js?v=0.94.1",
    "disk-space": "disk-space.js",
    github: "github.js?v=0.43.20",
    git: "git-client.js?v=0.5.7",
  };
  const CATALOG_SCRIPTS = ["util-tools.js?v=0.28.1", "windows-tools.js?v=0.176.1"];

  const loadScript = (src) => new Promise((resolve, reject) => {
    const tag = document.createElement("script");
    tag.src = src;
    tag.onload = () => resolve();
    tag.onerror = () => reject(new Error(src));
    document.head.appendChild(tag);
  });

  /** Fetch the code this window's tool needs, in parallel where there is more
   *  than one file. Failing to load is reported as the tool failing to mount,
   *  which is what it is. */
  const loadToolCode = async (toolId) => {
    const wanted = TOOL_SCRIPTS[toolId] ? [TOOL_SCRIPTS[toolId]] : CATALOG_SCRIPTS;
    await Promise.all(wanted.map((src) => loadScript(src)));
  };

  const icon = (name) => `<span class="ms" aria-hidden="true">${name}</span>`;
  const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => (
    { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]
  ));

  const catalogEntry = () => {
    if (id === "ports") {
      return { id: "ports", name: "Processes and ports", icon: "lan", hint: "ports, PIDs, what is holding :3000, and kill" };
    }
    if (id === "dns") {
      return { id: "dns", name: "DNS", icon: "dns", hint: "resolve a name, compare resolvers, see who really answers" };
    }
    if (id === "hosts") {
      return { id: "hosts", name: "Hosts file", icon: "edit_note", hint: "point a name at your own machine — it beats every DNS server" };
    }
    if (id === "network") {
      return { id: "network", name: "Connections", icon: "network_check", hint: "watch the packets crossing the wire, live" };
    }
    if (id === "path-ping") {
      return { id: "path-ping", name: "Path ping", icon: "route", hint: "latency and loss, hop by hop" };
    }
    if (id === "explorer") {
      return { id: "explorer", name: "Files", icon: "folder_open", hint: "browse a folder and filter it by type in one click" };
    }
    if (id === "disk-space") {
      return { id: "disk-space", name: "Disk space", icon: "hard_drive", hint: "see what fills a drive and drill into every folder" };
    }
    if (id === "github") {
      return { id: "github", name: "GitHub", icon: "merge", hint: "inbox, pull requests, issues, Actions and repositories" };
    }
    if (id === "git") {
      return { id: "git", name: "Git", icon: "bookmark_added", hint: "save, upload and restore versions of your work" };
    }
    const util = window.wintUtilTools?.catalog?.().find((tool) => tool.id === id);
    if (util) return { ...util, kind: "util" };
    const winTool = window.wintWindowsTools?.catalog?.().find((tool) => tool.id === id);
    if (winTool) return { ...winTool, kind: "windows" };
    return null;
  };

  // A tool with work that only this page is driving - Torrents part-way
  // through removing a selection and deleting its files - registers a check
  // in `wintCloseGuards`. Closing or docking destroys this page, and with it
  // whatever was not reached yet, so that is asked about first rather than
  // discovered later as torrents still listed and files still on disk.
  let askingToClose = false;
  const mayClose = async () => {
    const guard = (window.wintCloseGuards || [])
      .map((check) => { try { return check(); } catch { return null; } })
      .find(Boolean);
    if (!guard || !window.wintConfirm) return true;
    if (askingToClose) return false;
    askingToClose = true;
    try {
      await win.unminimize?.().catch(() => {});
      await win.setFocus?.().catch(() => {});
      const answer = await window.wintConfirm({
        title: guard.title,
        message: guard.message,
        confirmLabel: guard.closeLabel || "Close anyway",
        cancelLabel: guard.keepLabel || "Keep it open",
        icon: guard.icon || "warning",
        tone: "danger",
      });
      return answer === true;
    } finally {
      askingToClose = false;
    }
  };

  const finishClose = async () => {
    if (handedOver || closed) return;
    if (!(await mayClose()) || handedOver || closed) return;
    closed = true;
    await emit("tool:closed", { id, instance }).catch(() => {});
    await win.destroy().catch(() => {});
  };

  const handOver = async () => {
    if (handedOver || closed) return;
    if (!(await mayClose()) || handedOver || closed) return;
    await window.wintToolState?.send?.(id);
    handedOver = true;
    await emit("tool:docked", { id, instance }).catch(() => {});
    await win.destroy().catch(() => {});
  };

  document.querySelector(".win-btns").addEventListener("click", (event) => {
    const btn = event.target.closest(".win-btn");
    if (!btn) return;
    // This listener runs in the capture phase. The pin owns its click below;
    // do not stop the event before it reaches that handler.
    if (btn.id === "pop-ontop") return;
    event.preventDefault();
    event.stopPropagation();
    if (btn.id === "pop-dock") {
      handOver();
      return;
    }
    const act = btn.dataset.win;
    if (act === "min") win.minimize().catch(() => {});
    else if (act === "max") {
      win.toggleMaximize().then(() => syncMaximizeButton()).catch(() => {});
    } else if (act === "close") finishClose();
  }, true);

  const maxButton = document.querySelector('[data-win="max"]');
  async function syncMaximizeButton() {
    if (!maxButton) return;
    const maxed = await win.isMaximized().catch(() => false);
    const glyph = maxButton.querySelector(".ms");
    if (glyph) glyph.textContent = maxed ? "filter_none" : "crop_square";
    maxButton.title = maxed ? "Restore" : "Maximize";
    maxButton.setAttribute("aria-label", maxed ? "Restore" : "Maximize");
  }
  syncMaximizeButton();
  let explorerSizeTimer = 0;

  // A tool reopens the size it was left, on the screen it was left on, and
  // maximized if it was maximized. The measuring and the reporting are shared
  // with every other window WinT owns; see window-geometry.js.
  const geometry = window.wintWindowGeometry.track(win, "tool-window", id || "tool");
  win.onResized(() => {
    syncMaximizeButton();
    if (id !== "explorer") return;
    clearTimeout(explorerSizeTimer);
    explorerSizeTimer = setTimeout(async () => {
      if (await win.isMaximized().catch(() => false)) return;
      const size = await win.innerSize().catch(() => null);
      const scale = await win.scaleFactor().catch(() => 1);
      if (size) window.wintExplorer?.rememberWindowSize?.(size.width / scale, size.height / scale);
    }, 250);
  });

  win.onCloseRequested(async (event) => {
    if (!closed && !handedOver) event.preventDefault();
    // The last resize may still be sitting in the debounce. Measure now, while
    // there is still a window to measure.
    await geometry.save();
    await finishClose();
  });

  // The name WinT put in the URL. It is the display name, never the id, and
  // it is all this window has to go on until the tool catalog has loaded.
  const openedAs = new URLSearchParams(location.search).get("name") || "";

  if (!id) {
    failBoot("This window was opened without a tool.");
    clearTimeout(revealFallback);
    await reveal();
    return;
  }

  // Everything down to the reveal is drawn from the URL alone. The name WinT
  // put there is the same name the catalog would give, and waiting for the
  // catalog to confirm it would mean waiting for the tool's code — which is
  // the whole reason the window used to sit there doing nothing after a click.
  document.title = openedAs || "Tool";
  document.getElementById("pop-name").textContent = openedAs;
  const applyBrandIcon = () => {
    const brandImg = document.querySelector(".brand img");
    if (!brandImg) return;
    const themeKey = document.documentElement.dataset.theme === "light" ? "light" : "dark";
    brandImg.src = `tool-icons/${themeKey}/${encodeURIComponent(id)}.png`;
    brandImg.onerror = () => {
      brandImg.onerror = null;
      brandImg.src = `tool-icons/${themeKey}/_default.png`;
    };
  };
  applyBrandIcon();
  window.addEventListener("storage", (event) => {
    if (event.key !== PREFS_KEY) return;
    applyTheme();
    applyBrandIcon();
  });
  // The title bar is the only place this window says what it is: the name, and
  // beside it the Alpha/Beta mark that used to sit in the page header. The hint
  // sentence stays out — it crowds the bar and reads as centered noise.
  document.getElementById("pop-hint").innerHTML = window.wintMaturity?.badge(id) ?? "";
  showBoot(openedAs, `Starting ${openedAs}…`);
  // Show themed chrome and the named loading screen — never the blank flash.
  clearTimeout(revealFallback);
  await reveal();

  // The window is up and saying what it is. Only now is the tool's own code
  // fetched, and only its own.
  try {
    await loadToolCode(id);
  } catch (_) {
    failBoot(`${openedAs || "That tool"} could not be loaded.`);
    return;
  }

  const meta = catalogEntry();
  if (!meta) {
    failBoot(`${openedAs || "That tool"} is not a tool this version knows how to open.`);
    return;
  }
  window.wintTrackPageView?.(`/tool-popout/${id}`);
  // The catalog's own name is the true one; the URL only got the window open.
  if (meta.name !== openedAs) {
    document.title = meta.name;
    document.getElementById("pop-name").textContent = meta.name;
    showBoot(meta.name, `Starting ${meta.name}…`);
  }

  /** What the tool says it is doing, drawn along the bottom of this window.
   *
   *  This used to be a Map that nothing read: a tool popped out into its own
   *  window said "Scanning…" or "Could not reach the server" into the void,
   *  and the window looked idle - or worse, done - while it worked or after it
   *  failed. The main window draws the same calls in its status bar; this is
   *  that bar, cut down to the one line a tool window needs, in the same
   *  styles. Like the main one it is never empty and never hidden: with
   *  nothing in flight it says what last finished, so it can be glanced at. */
  const workBusy = new Map();
  const activityHost = document.getElementById("pop-activity");
  let lastDone = "";
  let activityQueued = 0;
  const drawActivity = () => {
    activityQueued = 0;
    if (!activityHost) return;
    const items = [...workBusy.values()];
    if (!items.length) {
      activityHost.innerHTML = `<span class="act idle"><i class="act-dot"></i><span class="act-label">Idle</span>${
        lastDone ? `<span class="act-detail">${esc(lastDone)}</span>` : ""}</span>`;
      return;
    }
    activityHost.innerHTML = items.map((entry) => `<span class="act"><i class="act-spin"></i><span class="act-label">${
      esc(entry.label)}</span>${entry.detail ? `<span class="act-detail">${esc(entry.detail)}</span>` : ""}</span>`).join("");
  };
  const queueActivity = () => {
    if (!activityQueued) activityQueued = requestAnimationFrame(drawActivity);
  };
  window.wintWork = {
    beginWork(key, label, detail = "") {
      workBusy.set(key, { label: String(label ?? ""), detail: String(detail ?? "") });
      queueActivity();
    },
    updateWork(key, detail, label) {
      const entry = workBusy.get(key);
      if (!entry) return;
      entry.detail = String(detail ?? "");
      if (label) entry.label = String(label);
      queueActivity();
    },
    endWork(key) {
      const entry = workBusy.get(key);
      if (!entry) return;
      workBusy.delete(key);
      lastDone = `Last: ${entry.label}${entry.detail ? ` - ${entry.detail}` : ""}`;
      queueActivity();
    },
  };
  drawActivity();

  const pinnedIds = () => {
    const list = readPrefs().toolPins;
    return Array.isArray(list) ? list.filter((value) => typeof value === "string") : [];
  };

  // The tool modules never paint directly: they mark themselves dirty and the
  // shell paints on the next frame. In the main window that is app.js's
  // markDirty / flushRender; without it here a tool mounts once and then never
  // updates again — every result it streams in lands on a page nobody redraws.
  const renderers = {
    dns: () => window.wintDns?.render(),
    hosts: () => window.wintHosts?.render(),
    network: () => window.wintNetwork?.render(),
    "path-ping": () => window.wintPathPing?.render(),
    "disk-space": () => window.wintDiskSpace?.render(),
    explorer: () => window.wintExplorer?.render(),
    tools: () => window.wintUtilTools?.render(),
  };
  const dirtyRegions = new Set();
  let renderQueued = 0;

  window.wintShell = {
    icon,
    esc,
    markDirty(...regions) {
      for (const region of regions) {
        if (renderers[region]) dirtyRegions.add(region);
      }
      if (renderQueued || !dirtyRegions.size) return;
      renderQueued = requestAnimationFrame(() => {
        renderQueued = 0;
        const due = [...dirtyRegions];
        dirtyRegions.clear();
        // One region that throws must not take the others with it, nor leave
        // this frame half drawn with no word of why. Each is drawn on its own;
        // a failure is logged, shown once in the fault dialog, and the region
        // is tried again the next time it is marked - a tool that tripped on
        // one bad row recovers the moment the row goes.
        for (const region of due) {
          try {
            renderers[region]();
          } catch (error) {
            window.wintErrorLog?.report?.(`render ${region}`, error);
            window.wintErrorLog?.fault?.(
              `${meta.name} could not redraw`,
              `Part of ${meta.name} failed to draw and may show stale content. It will try again the next time something changes; Reload this window starts it fresh.`,
              error,
            );
          }
        }
      });
    },
    isToolPinned: (toolId) => pinnedIds().includes(toolId),
    toggleToolPin(toolId) {
      const pins = pinnedIds();
      const next = pins.includes(toolId)
        ? pins.filter((pin) => pin !== toolId)
        : [...pins, toolId];
      writePrefs({ toolPins: next });
      emit("tool:pins-changed", { id: toolId, pinned: next.includes(toolId) }).catch(() => {});
    },
    openTool(toolId) {
      if (toolId === "overview" || toolId === id) return handOver();
      // Switching to another tool from Help cards: ask the main window and dock.
      emit("tool:open", { id: toolId }).catch(() => {});
      return handOver();
    },
    popOutTool() {},
    /** Files can open another window from a pop-out without docking back. */
    openExplorerWindow(path) {
      return window.wintExplorer?.openInNewWindow?.(path);
    },
    projects() {
      return [];
    },
  };

  let portHandoff = null;
  window.wintPortsState = {
    exportState() { return { search:document.getElementById("pop-port-filter")?.value||"", ...portHandoff }; },
    importState(state) { portHandoff=state||null; const input=document.getElementById("pop-port-filter");if(input)input.value=portHandoff?.search||""; },
  };

  // Hide the in-page pin/close chrome — the title bar owns dock and close here.
  window.wintExternalToolChrome = true;
  document.body.classList.add("tool-popout-chrome");

  let mounted = false;
  try {
    await window.wintToolState?.receive?.(id, instance);
    if (id === "ports") {
      host.className = "tool-pop-host ports-page tool-pop-ports";
      window.wintPortsTool?.mount(host);
      await window.wintPortsTool?.opened();
    } else if (id === "dns") {
      host.className = "tool-pop-host dns-page";
      window.wintDns?.mount(host);
      window.wintDns?.opened();
    } else if (id === "hosts") {
      host.className = "tool-pop-host hosts-page";
      window.wintHosts?.mount(host);
      window.wintHosts?.opened();
    } else if (id === "network") {
      host.className = "tool-pop-host net-page";
      window.wintNetwork?.mount(host);
      window.wintNetwork?.opened();
    } else if (id === "path-ping") {
      host.className = "tool-pop-host path-page";
      window.wintPathPing?.mount(host);
      window.wintPathPing?.opened();
    } else if (id === "explorer") {
      host.className = "tool-pop-host fx-page";
      window.wintExplorer?.mount(host);
      window.wintExplorer?.opened();
    } else if (id === "disk-space") {
      host.className = "tool-pop-host disk-page";
      window.wintDiskSpace?.mount(host);
      window.wintDiskSpace?.opened();
    } else if (id === "github") {
      host.className = "tool-pop-host github-page";
      window.wintGithub?.mount(host);
      window.wintGithub?.opened();
    } else if (id === "git") {
      host.className = "tool-pop-host git-page";
      window.wintGit?.mount(host);
      window.wintGit?.opened();
    } else if (window.wintUtilTools?.byId?.(id)) {
      host.className = "tool-pop-host tools-page";
      window.wintUtilTools.mount(host);
      window.wintUtilTools.open(id);
      window.wintUtilTools.opened();
    } else if (window.wintWindowsTools?.catalog?.().some((tool) => tool.id === id)) {
      host.className = "tool-pop-host windows-tools-page";
      window.wintWindowsTools.mount(host);
      window.wintWindowsTools.open(id);
      window.wintWindowsTools.opened();
    } else {
      failBoot(`${meta.name} could not be mounted in its own window.`);
      return;
    }
    mounted = true;
  } catch (error) {
    // A tool whose mount throws used to leave "Starting…" spinning forever -
    // this was a try with a finally and no catch, so the error went to the
    // console and the screen kept promising. Now the screen says it failed
    // and why, offers a retry, and the fault is logged and shown.
    failBoot(`${meta.name} could not start. ${error?.message || String(error)}`);
    window.wintErrorLog?.fault?.(
      `${meta.name} could not start`,
      `${meta.name} failed while opening in its own window. Try again reloads it; docking it back into WinT may also work.`,
      error,
    );
    return;
  } finally {
    // Only a tool that actually drew gets the screen taken away. A failure
    // keeps it, because it is now the thing carrying the explanation.
    if (mounted) hideBoot();
  }
  // The main shell keeps its current tool covered until this exact point: the
  // pop-out exists, its tool has mounted, and it is safe to release the source.
  await emit("tool:ready", { id, instance }).catch(() => {});

  // Always-on-top, remembered per tool id the way terminals remember per session.
  const readOnTop = () => {
    try {
      const list = JSON.parse(localStorage.getItem(ONTOP_KEY) || "[]");
      return Array.isArray(list) ? list.filter((value) => typeof value === "string") : [];
    } catch {
      return [];
    }
  };
  const writeOnTop = (list) => {
    try {
      localStorage.setItem(ONTOP_KEY, JSON.stringify(list));
    } catch { /* ignore */ }
  };
  const ontopButton = document.getElementById("pop-ontop");
  let onTop = readOnTop().includes(id);
  const applyOnTop = async () => {
    ontopButton.classList.toggle("on", onTop);
    ontopButton.setAttribute("aria-pressed", String(onTop));
    ontopButton.title = onTop ? "Stop keeping this window on top" : "Keep this window on top";
    await win.setAlwaysOnTop(onTop).catch(() => {});
  };
  ontopButton.onclick = async () => {
    onTop = !onTop;
    const list = readOnTop().filter((value) => value !== id);
    if (onTop) list.push(id);
    writeOnTop(list);
    await applyOnTop();
  };
  await applyOnTop();

  // Dragging the title bar moves the window and double clicking it maximizes
  // (window-edge.js, which leaves the maturity badge and corner icon their own
  // clicks). Nothing else: dropping a tool onto WinT used to dock it, which
  // made an ordinary move look like the window had vanished. Docking is the
  // dock button, and only the dock button.

  // Double clicking that icon closes the window, the way double clicking a
  // Windows system menu always has.
  document.querySelector(".titlebar .brand img")?.addEventListener("dblclick", (e) => {
    e.preventDefault();
    e.stopPropagation();
    finishClose();
  });

  // Ctrl+W closes the window, as it closes a tab or a window everywhere else.
  // Same path as the close button, so a tool with work in hand still asks.
  // A terminal keeps the key: there it deletes the word before the caret.
  window.addEventListener("keydown", (e) => {
    if (!e.ctrlKey || e.altKey || e.shiftKey || e.metaKey || e.key.toLowerCase() !== "w") return;
    if (e.target instanceof Element && e.target.closest(".xterm")) return;
    e.preventDefault();
    e.stopPropagation();
    if (!e.repeat) finishClose();
  }, true);

  /** Compact Process Explorer for the pop-out. Full shelving/pins stay in main. */
  async function mountPorts(root) {
    root.innerHTML = `
      <header class="tool-head">
        <span class="tool-plate">${icon("lan")}</span>
        <span class="tool-title">
          <strong>Processes and ports</strong>
          <small>listening ports and what is holding them</small>
        </span>
        <button class="btn" type="button" data-ports-refresh title="Read the process table again">${icon("refresh")}Refresh</button>
      </header>
      <div class="ports-pop-toolbar">
        <label class="field ports-filter" for="pop-port-filter">${icon("filter_alt")}
          <input id="pop-port-filter" spellcheck="false" placeholder="Port, process, PID..." />
        </label>
        <span class="win-status" data-ports-status>Reading listening ports</span>
      </div>
      <div class="ports-pop-list" data-ports-list></div>`;

    let entries = [];
    const list = root.querySelector("[data-ports-list]");
    const status = root.querySelector("[data-ports-status]");
    const filter = root.querySelector("#pop-port-filter");
    filter.value = portHandoff?.search || "";

    const flatten = (processes) => {
      const out = [];
      for (const row of processes || []) {
        for (const binding of row.ports || []) {
          out.push({
            port: binding.port,
            pid: row.pid,
            process: row.process || "",
            path: row.executablePath || row.cwd || "",
            executablePath: row.executablePath || "",
          });
        }
      }
      return out;
    };

    const paint = () => {
      const words = filter.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
      const visible = entries.filter((row) => {
        if (!words.length) return true;
        const hay = `${row.port} ${row.process} ${row.pid} ${row.path}`.toLowerCase();
        return words.every((word) => hay.includes(word));
      });
      if (!visible.length) {
        list.innerHTML = `<div class="win-empty">${entries.length ? "Nothing matches." : "No listening ports."}</div>`;
        return;
      }
      list.innerHTML = visible.map((row) => `
        <div class="ports-pop-row">
          <span class="mono ports-pop-port">:${esc(row.port)}</span>
          <strong>${esc(row.process || "Unknown")}</strong>
          <span class="mono">PID ${esc(row.pid)}</span>
          <small title="${esc(row.path)}">${esc(row.path)}</small>
          <button type="button" class="btn danger" data-kill-pid="${esc(row.pid)}"
            data-kill-exe="${esc(row.executablePath)}" data-kill-name="${esc(row.process)}"
            title="End this process">${icon("stop_circle")}Kill</button>
        </div>`).join("");
    };

    const load = async () => {
      status.textContent = "Reading listening ports";
      try {
        const rows = await invoke("port_list");
        entries = flatten(Array.isArray(rows) ? rows : []);
        status.textContent = `${entries.length} listening`;
        paint();
      } catch (error) {
        status.textContent = String(error);
        list.innerHTML = `<div class="win-empty">${esc(String(error))}</div>`;
      }
    };

    root.onclick = async (event) => {
      if (event.target.closest("[data-ports-refresh]")) return load();
      const kill = event.target.closest("[data-kill-pid]");
      if (!kill) return;
      const pid = Number(kill.dataset.killPid);
      if (!pid) return;
      status.textContent = `Ending PID ${pid}…`;
      try {
        await invoke("port_kill", {
          pid,
          expectedExecutable: kill.dataset.killExe || "",
          expectedProcess: kill.dataset.killName || "",
          tree: true,
        });
        await load();
      } catch (error) {
        status.textContent = String(error);
      }
    };
    filter.oninput = paint;
    await load();
    setInterval(() => { if (!document.hidden) load(); }, 4000);
  }
})();
