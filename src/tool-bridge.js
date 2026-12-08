// WinT isolated tool protocol v1. This is the only API a tool renderer gets
// from the parent shell. Requests are correlated and session-scoped.
(() => {
  "use strict";
  const invoke = window.__TAURI__.core.invoke;
  const emit = window.__TAURI__.event.emit;
  const listen = window.__TAURI__.event.listen;
  const query = new URLSearchParams(location.search);
  const id = query.get("id") || "";
  const session = query.get("session") || "";
  const pending = new Map();
  let sequence = 0, context = null, api = null, persistTimer = 0, awake = true, persistLoop = 0;
  const responseListening = listen("tool:bridge-response", (event) => {
    const response = event.payload || {};
    if (response.session !== session) return;
    const waiter = pending.get(response.requestId);
    if (!waiter) return;
    pending.delete(response.requestId);
    response.ok ? waiter.resolve(response.value) : waiter.reject(expected(new Error(response.error || "Tool bridge request failed.")));
  });
  listen("tool:bridge-command", async (event) => {
    const command = event.payload || {};
    if (command.session !== session) return;
    let ok = true, error = "";
    try {
      if (command.action === "persist") await persist(true);
      // The shell now keeps the last few tools alive after you leave them, so
      // a tool can be running with nothing on screen. Suspend is what stops
      // that being a tool polling forever behind your back - destroying the
      // webview used to do it for free. Anything the user explicitly started,
      // like a packet capture or a log tail, is left to keep running.
      else if (command.action === "suspend") setAwake(false);
      else if (command.action === "resume") setAwake(true);
      else throw new Error(`Unknown shell command: ${command.action}`);
    } catch (caught) { ok = false; error = String(caught); }
    await emit("tool:bridge-command-result", { session, commandId: command.commandId, ok, error }).catch(() => {});
  });
  /** A shell that said no, or did not answer in time, is an outcome a tool
   *  is expected to meet now and then - not a bug. error-log.js skips errors
   *  marked this way, so a click handler that let one through does not open
   *  the fault dialog over something that is already reported as work. */
  function expected(error) {
    error.expected = true;
    return error;
  }
  function request(action, value = null, timeout = 15000) {
    const requestId = `${session}:${++sequence}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { pending.delete(requestId); reject(expected(new Error(`Tool bridge timed out: ${action}`))); }, timeout);
      pending.set(requestId, { resolve(value) { clearTimeout(timer); resolve(value); }, reject(error) { clearTimeout(timer); reject(error); } });
      emit("tool:bridge-request", { session, requestId, action, value }).catch((error) => {
        clearTimeout(timer);
        pending.delete(requestId);
        reject(expected(error instanceof Error ? error : new Error(String(error))));
      });
    });
  }
  const ready = responseListening.then(() => request("context")).then((value) => { context = value; return value; });
  const icon = (name) => `<span class="ms" aria-hidden="true">${name}</span>`;
  const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
  /** Saves only what changed since the last save, and only when something
   *  can have changed. This used to serialise the tool's whole state every two
   *  seconds and again 250 ms after every repaint just to find out that it was
   *  the same as last time - and a tool's state is not small: Files keeps its
   *  whole listing in it, a capture keeps four thousand frames. That stringify
   *  ran on the tool's only thread, so a busy Files window was spending a
   *  frame or more of every second proving it had nothing to say.
   *
   *  Now every markDirty moves `version` on, and a save only happens when the
   *  version has moved since the last one. The save itself waits for an idle
   *  moment (requestIdleCallback, with a deadline so it cannot be starved
   *  forever), so the serialisation never lands inside a click or a scroll.
   *  The string is still compared before it crosses IPC: a repaint does not
   *  always mean the saved part changed, and IPC is the dearer half.
   *
   *  A tool can change state without asking for a repaint (an event that
   *  draws its own row in place), so a slow sweep still looks once every
   *  fifteen seconds, in idle time too. Shutdown paths - the shell's
   *  "persist" command, suspend, pagehide - save at once with `force`. */
  let persisted = "", version = 0, savedVersion = -1, idleHandle = 0, sweepAt = 0;
  const idle = (fn, timeout) => window.requestIdleCallback
    ? window.requestIdleCallback(fn, { timeout })
    : setTimeout(fn, 0);
  const cancelIdle = (handle) => {
    if (!handle) return;
    if (window.cancelIdleCallback) window.cancelIdleCallback(handle);
    else clearTimeout(handle);
  };
  async function persist(force = false) {
    clearTimeout(persistTimer);
    persistTimer = 0;
    cancelIdle(idleHandle);
    idleHandle = 0;
    const at = version;
    const state = api?.exportState?.(id);
    if (state === undefined) return;
    let json;
    try { json = JSON.stringify(state); } catch (_) { return; }
    savedVersion = at;
    sweepAt = Date.now();
    if (json === undefined || (!force && json === persisted)) return;
    persisted = json;
    await invoke("tool_bridge_state_put", { id, json }).catch(() => { persisted = ""; savedVersion = -1; });
  }
  /** Queue a save for the next idle moment, if one is not already queued. */
  function persistWhenIdle() {
    if (idleHandle) return;
    idleHandle = idle(() => { idleHandle = 0; persist().catch(() => {}); }, 2000);
  }
  /** The two-second tick. It does nothing at all unless a repaint has been
   *  asked for since the last save, or the slow sweep is due. */
  function persistTick() {
    if (version !== savedVersion || Date.now() - sweepAt >= 15000) persistWhenIdle();
  }
  function schedulePersist() {
    version += 1;
    if (persistTimer) return;
    // A burst of repaints - a scan, a typed filter - is one save, a second
    // after it settles rather than one per keystroke.
    persistTimer = setTimeout(() => { persistTimer = 0; persistWhenIdle(); }, 1000);
  }
  /** Awake means visible. Asleep, the tool stops its own automatic polling and
   *  the bridge stops its save timer; one last save happens on the way down so
   *  nothing is lost if the shell evicts it while it sleeps. */
  function setAwake(next) {
    if (awake === next) return;
    awake = next;
    if (awake) {
      persistLoop = setInterval(persistTick, 2000);
      api?.resume?.(id);
    } else {
      clearInterval(persistLoop);
      persistLoop = 0;
      api?.suspend?.(id);
      persist().catch(() => {});
    }
  }
  /** One repaint per frame, and a repaint that throws stays inside it.
   *
   *  markDirty used to call the tool's render() there and then. Files asks for
   *  a repaint from fifty places, and each one rebuilds its whole list, so a
   *  burst of them (a folder streaming in, a selection sweep) was the same
   *  list drawn a dozen times before the frame could be shown - the window
   *  sat frozen in between. Now a request only marks the frame, and the frame
   *  draws once with everything asked for. This is the same batch the shell
   *  runs (markDirty / flushRender in app.js).
   *
   *  And a render that throws no longer throws into whoever asked for it: a
   *  click handler that called markDirty used to die half way through its own
   *  work because the paint after it failed. The failure is logged, shown once
   *  in the fault dialog, and the next markDirty tries again - so a tool that
   *  tripped over one bad row is still usable the moment that row goes. */
  let renderFrame = 0, renderFaulted = false;
  function safeRender() {
    try {
      api?.render?.();
      renderFaulted = false;
    } catch (error) {
      window.wintErrorLog?.report?.("tool render", error);
      if (!renderFaulted) {
        renderFaulted = true;
        const name = context?.tool?.name || id || "This tool";
        window.wintErrorLog?.fault?.(
          `${name} could not redraw`,
          `Part of ${name} failed to draw and may show stale content. It will try again the next time something changes; Reload this window starts it fresh.`,
          error,
        );
      }
    }
  }
  function flushRender() {
    if (renderFrame) cancelAnimationFrame(renderFrame);
    renderFrame = 0;
    safeRender();
  }
  function requestRender() {
    if (renderFrame) return;
    renderFrame = requestAnimationFrame(() => { renderFrame = 0; safeRender(); });
  }
  window.wintToolBridge = {
    protocol: 1, id, session, ready, request, context: () => context,
    attach(nextApi) { api = nextApi; }, persist,
    takeState: () => invoke("tool_bridge_state_take", { id }).catch(() => null),
    reportReady: () => request("ready"),
  };
  window.wintShell = {
    icon, esc,
    // Regions are accepted for the shell's signature, but every isolated tool
    // has one region - itself - so a frame simply repaints the tool.
    markDirty() { requestRender(); schedulePersist(); },
    // For the rare caller that must read the DOM it just asked for.
    flushRender,
    isToolPinned: (toolId) => toolId === id && context?.pinned === true,
    isToolPopped: (toolId) => toolId === id && context?.popped === true,
    async toggleToolPin() { const result = await request("toggle-pin"); if (context) context.pinned = result?.pinned === true; requestRender(); },
    // Called straight from tools' click handlers, which do not catch. A shell
    // that refused or timed out is logged here and the promise resolves, so
    // a missed navigation never surfaces as an unhandled rejection.
    openTool: (toolId) => request("navigate", toolId).catch((error) => { window.wintErrorLog?.report?.("tool navigate", error); }),
    popOutTool: () => request("pop-out").catch((error) => { window.wintErrorLog?.report?.("tool pop-out", error); }),
    projects: () => (context?.projects || []).map((project) => ({ ...project })),
  };
  // wintConfirm comes from confirm-dialog.js, loaded before this file.
  // A tool runs in a webview of its own, so the status bar along the bottom of
  // the shell is not its to write to directly. These used to be empty stubs,
  // which meant every "what is it doing" line a tool reported - and every error
  // it tried to show - was dropped on the floor. They are forwarded now.
  const work = (kind, key, text) => {
    request("work", { kind, key: String(key ?? ""), text: String(text ?? "") }).catch(() => {});
  };
  window.wintWork = {
    beginWork(key, label) { work("begin", key, label); },
    updateWork(key, detail) { work("update", key, detail); },
    endWork(key) { work("end", key); },
  };
  document.addEventListener("keydown", (event) => {
    const target = event.target;
    const editing = target instanceof Element && (target.matches("input,textarea,select") || target.isContentEditable);
    const controlSearch = event.ctrlKey && !event.altKey && ["k", "f"].includes(event.key.toLowerCase());
    const commandSearch = event.key === ">" && !event.ctrlKey && !event.altKey && !editing;
    if (!controlSearch && !commandSearch) return;
    event.preventDefault();
    request("search", commandSearch ? { initialQuery: "> " } : null).catch(() => {});
  });
  // The mouse's back button leaves the tool, as it does in the shell. The shell
  // cannot hear it while the pointer is over this webview, so without this it
  // only worked on the header. Listening on the way back up lets a tool with a
  // back of its own (Files walks its folder history) claim it first.
  for (const type of ["mousedown", "mouseup", "auxclick"]) {
    document.addEventListener(type, (event) => {
      if (event.button !== 3 && event.button !== 4) return;
      const claimed = event.defaultPrevented;
      event.preventDefault();
      if (type === "mouseup" && event.button === 3 && !claimed) request("navigate", "back").catch(() => {});
    });
  }
  persistLoop = setInterval(persistTick, 2000);
  window.addEventListener("pagehide", () => { persist().catch(() => {}); });
})();
