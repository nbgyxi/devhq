// Front-end faults, written to the durable health log.
//
// Every tool is a webview of its own, and a webview's console belongs to
// nobody: an exception thrown in the torrent window on the dev machine is
// invisible unless devtools happened to be open on that particular view at
// that particular moment. So the errors are sent to the Rust side instead,
// where `health.log` already survives the tool, the window and the app.
//
// This is loaded first in every entry point, before any other script, so a
// syntax or start-up error in one of them is itself reported.
(() => {
  "use strict";
  if (window.wintErrorLog) return;

  // Repeats are the normal case, not the exception: one bad selector inside a
  // render throws again on every snapshot, three times a second. Reporting
  // each one would push everything else out of a 512 KB log within seconds,
  // so the same fault is sent once, then counted.
  const WINDOW_MS = 10000;
  const MAX_TEXT = 1200;
  const seen = new Map();
  let queue = [];

  const where = () => {
    const page = (location.pathname.split("/").pop() || "index.html").replace(/\.html$/, "");
    const name = new URLSearchParams(location.search).get("name");
    return name ? `${page}:${name}` : page;
  };

  // The engine and its version, for the environment line on a report. The
  // user agent carries far more than that, so only the build number is taken
  // from it and the rest is left behind.
  const engine = () => {
    const found = /Edg\/([\d.]+)/.exec(navigator.userAgent) || /Chrome\/([\d.]+)/.exec(navigator.userAgent);
    return found ? `WebView2 ${found[1]}` : "";
  };

  const send = (fault) => {
    const invoke = window.__TAURI__?.core?.invoke;
    // Before the Tauri bridge exists there is nowhere to send it. Hold it:
    // the earliest errors are the start-up ones, and they are the ones most
    // worth keeping.
    if (!invoke) {
      if (queue.length < 50) queue.push(fault);
      return;
    }
    if (queue.length) {
      const held = queue;
      queue = [];
      for (const earlier of held) invoke("ui_error", { fault: earlier }).catch(() => {});
    }
    invoke("ui_error", { fault }).catch(() => {});
  };

  const report = (kind, detail, source) => {
    const at = Date.now();
    const key = `${kind}|${detail}`.slice(0, 200);
    const previous = seen.get(key);
    if (previous && at - previous.at < WINDOW_MS) {
      previous.suppressed += 1;
      return;
    }
    const repeat = previous?.suppressed ? ` (+${previous.suppressed} more since)` : "";
    seen.set(key, { at, suppressed: 0 });
    let text = `${where()}  ${kind}: ${detail}${repeat}`;
    if (source) text += `\n    at ${source}`;
    // `kind`, `detail` and the page travel alongside the line rather than
    // being parsed back out of it in Rust: they are the same fields a feedback
    // report needs, and the backend decides whether this fault earns one.
    send({
      text: text.slice(0, MAX_TEXT),
      kind,
      detail: String(detail).slice(0, 300),
      page: where(),
      environment: engine(),
    });
  };

  const describe = (value) => {
    if (value instanceof Error) {
      // The stack already carries the message and the frames; the bare
      // message alone is rarely enough to find the line.
      return (value.stack || `${value.name}: ${value.message}`).replace(/\s+/g, " ").trim();
    }
    if (typeof value === "string") return value;
    try { return JSON.stringify(value); } catch { return String(value); }
  };

  // A page whose own scripts did not arrive draws nothing at all — not even
  // the title bar, which is ours too — and leaves a black, immovable window.
  // That happened on waking from sleep, when the dev server was not answering
  // yet. Once the page has finished trying, a missing entry script — the last
  // one on every page, which starts it — means the page is dead: say so on
  // screen and load it again, backing off while it keeps failing. Any other
  // missing script is only reported, because covering a page that did start
  // would be worse than the feature that is missing from it. The attempt count
  // lives in sessionStorage because it only has to survive the reload it causes.
  const RELOAD_KEY = "wint.missing-script-reloads";
  const missing = [];
  const attempts = () => {
    try { return Number(sessionStorage.getItem(RELOAD_KEY)) || 0; } catch { return 0; }
  };
  const setAttempts = (count) => {
    try {
      if (count) sessionStorage.setItem(RELOAD_KEY, String(count));
      else sessionStorage.removeItem(RELOAD_KEY);
    } catch {}
  };

  const recover = () => {
    const entry = [...document.querySelectorAll("script[src]")].pop()?.src;
    if (!entry || !missing.includes(entry)) {
      setAttempts(0);
      return;
    }
    const attempt = attempts() + 1;
    setAttempts(attempt);
    const seconds = Math.min(2 ** attempt, 30);
    const t = (text, values) => window.wintI18n?.t?.(text, values) ?? text.replace(/\{(\w+)\}/g, (_, name) => values?.[name] ?? "");
    window.wintErrorLog.note(`${missing.length} script(s) failed to load; reloading in ${seconds}s (attempt ${attempt})`);

    // Inline styles only: styles.css may be among what did not arrive.
    const screen = document.createElement("div");
    screen.setAttribute("data-tauri-drag-region", "");
    screen.style.cssText = "position:fixed;inset:0;z-index:2147483647;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:16px;background:#f3f3f3;color:#1b1b1b;font:14px 'Segoe UI',system-ui,sans-serif;text-align:center";
    const heading = document.createElement("div");
    heading.style.cssText = "font-size:16px;font-weight:600";
    heading.textContent = t("This window could not load");
    const detail = document.createElement("div");
    const button = document.createElement("button");
    button.style.cssText = "padding:6px 16px;font:inherit;cursor:pointer";
    button.textContent = t("Retry now");
    button.addEventListener("click", () => location.reload());
    screen.append(heading, detail, button);
    document.body.append(screen);

    let left = seconds;
    const tick = () => {
      if (left <= 0) return location.reload();
      detail.textContent = t("{count} of its files did not arrive. Trying again in {seconds}s.", { count: missing.length, seconds: left });
      left -= 1;
      setTimeout(tick, 1000);
    };
    tick();
  };
  window.addEventListener("load", recover);

  window.addEventListener("error", (event) => {
    // A failed <script>/<img>/<link> fires the same event with no `error`.
    if (event.target && event.target !== window && event.target.tagName) {
      if (event.target.tagName === "SCRIPT" && event.target.src?.startsWith(location.origin)) {
        missing.push(event.target.src);
      }
      return report("resource", `${event.target.tagName.toLowerCase()} failed to load: ${event.target.src || event.target.href || "?"}`);
    }
    // Not a fault: the engine dropped a resize notification for one frame and
    // delivers it on the next. It names no file and no line, so as a report it
    // only cost a feedback mail nobody could act on. Kept in the log as a step.
    if (/^ResizeObserver loop/.test(String(event.message))) {
      return window.wintErrorLog?.note(String(event.message));
    }
    const place = event.filename ? `${event.filename}:${event.lineno}:${event.colno}` : "";
    report("error", event.error ? describe(event.error) : String(event.message), place);
    showScriptFault("error", event.error || String(event.message), place);
  }, true);

  window.addEventListener("unhandledrejection", (event) => {
    report("unhandled rejection", describe(event.reason));
    // A rejected `invoke` arrives as a plain string: a command that said no,
    // which the page was free not to care about. An Error is code that threw
    // inside an async function and nobody caught it - a bug, the same as an
    // uncaught throw, and shown the same way.
    // A failure the page already told the user about is marked `expected`.
    if (event.reason instanceof Error && event.reason.expected !== true) showScriptFault("unhandled rejection", event.reason);
  });

  // The page's pulse. The native watchdog can only see the thread that draws
  // the window frame, and that thread stays healthy while a page is stuck in
  // its own script - the window moves and repaints, and nothing inside it
  // answers a click. So the page says once a second that its event loop is
  // still turning, and Rust writes down a visible page that goes quiet.
  // Long tasks ride along on the next pulse: a page that froze for two
  // seconds and came back is the same fault, caught before it got worse.
  let busiest = 0;
  let busy = 0;
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        busiest = Math.max(busiest, entry.duration);
        busy += entry.duration;
      }
    }).observe({ type: "longtask", buffered: false });
  } catch { /* no long-task timing in this engine: the pulse alone still works */ }
  const pulse = () => {
    const invoke = window.__TAURI__?.core?.invoke;
    if (!invoke) return;
    const visible = !document.hidden;
    const busiestMs = Math.round(busiest);
    const busyMs = Math.round(busy);
    busiest = 0;
    busy = 0;
    invoke("page_pulse", { page: where(), visible, busiestMs, busyMs }).catch(() => {});
  };
  // A hidden page is throttled by the engine and is not expected to pulse; it
  // says so once as it goes, and pulses again the moment it is back.
  setInterval(() => { if (!document.hidden) pulse(); }, 1000);
  document.addEventListener("visibilitychange", pulse);
  // Leaving the page - a reload, or a webview sent to a site that carries no
  // pulse of its own - must not read as the page going quiet.
  window.addEventListener("pagehide", () => {
    window.__TAURI__?.core?.invoke?.("page_pulse", { page: where(), visible: false, busiestMs: 0, busyMs: 0 }).catch(() => {});
  });

  // The fault dialog.
  //
  // WinT is not allowed to crash, and it is not allowed to go wrong quietly
  // either: a list that came back empty because the code behind it panicked
  // looks exactly like a list that is empty. So anything that would have been
  // a crash or a hang - code that threw and nobody caught, a panic in the
  // backend, a page that froze and was reloaded, a WinT that had to be
  // started again - is said out loud, in a dialog, in the window the user is
  // looking at, and the app carries on.
  //
  // It lives here, in the first script every page loads, because it has to
  // work in exactly the pages where something has already gone wrong: it
  // depends on nothing but `styles.css` (and draws even without that), and
  // each window draws its own, since a child webview sits above the shell's
  // DOM and a dialog drawn behind it could never be answered.
  //
  // Each fault is shown once per window per session, however often it
  // happens: one bad line in a render throws on every frame, and a dialog
  // that comes back faster than it can be closed is a hang of its own. The
  // set survives the reload the dialog itself offers.
  const SHOWN_KEY = "wint.faults-shown";
  const FAULT_ICON = "report";
  const faultQueue = [];
  let faultOpen = false;
  const t = (text, values) => window.wintI18n?.t?.(text, values) ?? String(text).replace(/\{(\w+)\}/g, (_, name) => values?.[name] ?? "");
  const shownBefore = (key) => {
    try { return JSON.parse(sessionStorage.getItem(SHOWN_KEY) || "[]").includes(key); } catch { return false; }
  };
  const rememberShown = (key) => {
    try {
      const keys = JSON.parse(sessionStorage.getItem(SHOWN_KEY) || "[]");
      keys.push(key);
      sessionStorage.setItem(SHOWN_KEY, JSON.stringify(keys.slice(-200)));
    } catch {}
  };

  // `fault`: { title, message, detail, key?, page?, onClose? }. `detail` is
  // what Copy details and Send report carry: the stack, the place, the time.
  function showFault(fault) {
    try {
      const key = String(fault.key || `${fault.title}|${fault.message}`).slice(0, 300);
      if (shownBefore(key) || faultQueue.some((queued) => queued.key === key)) return false;
      faultQueue.push({ ...fault, key });
      nextFault();
      return true;
    } catch { return false; }
  }

  function nextFault() {
    if (faultOpen || !faultQueue.length) return;
    if (!document.body) {
      document.addEventListener("DOMContentLoaded", nextFault, { once: true });
      return;
    }
    faultOpen = true;
    const fault = faultQueue.shift();
    rememberShown(fault.key);
    const page = fault.page || where();
    const when = new Date().toLocaleString();
    const details = [
      fault.title,
      fault.message,
      "",
      `${t("Where")}: ${page}`,
      `${t("When")}: ${when}`,
      engine() && `${t("Engine")}: ${engine()}`,
      "",
      fault.detail || "",
    ].filter((line) => line !== false && line !== undefined).join("\n").trim();

    const layer = document.createElement("div");
    layer.className = "confirm-layer fault-layer";
    // Inline fallbacks for a page whose stylesheet is what failed: the class
    // rules win when they are there, these keep the dialog usable when not.
    layer.style.cssText = "position:fixed;inset:0;z-index:2147483646;display:grid;place-items:center;padding:24px;background:rgba(20,20,18,.68)";
    const card = document.createElement("section");
    card.className = "confirm-card fault-card";
    card.setAttribute("role", "alertdialog");
    card.setAttribute("aria-modal", "true");
    card.setAttribute("aria-labelledby", "wint-fault-title");
    card.setAttribute("aria-describedby", "wint-fault-message");
    card.style.cssText = "max-width:560px;font:13px 'Segoe UI',system-ui,sans-serif";
    card.innerHTML = `
      <span class="confirm-icon danger" aria-hidden="true"><span class="ms">${FAULT_ICON}</span></span>
      <div class="confirm-copy">
        <h2 id="wint-fault-title"></h2>
        <p id="wint-fault-message"></p>
        <details class="fault-details"><summary></summary><pre></pre></details>
        <p class="fault-status" role="status"></p>
      </div>
      <div class="confirm-actions">
        <button class="btn" type="button" data-fault="copy"><span class="ms" aria-hidden="true">content_copy</span><span></span></button>
        <button class="btn" type="button" data-fault="send"><span class="ms" aria-hidden="true">send</span><span></span></button>
        <button class="btn" type="button" data-fault="reload"><span class="ms" aria-hidden="true">refresh</span><span></span></button>
        <button class="btn primary" type="button" data-fault="continue"><span></span></button>
      </div>`;
    card.querySelector("h2").textContent = fault.title;
    card.querySelector("#wint-fault-message").textContent = `${fault.message || ""} ${t("WinT carried on.")}`.trim();
    card.querySelector("summary").textContent = t("Details");
    card.querySelector("pre").textContent = details;
    const label = (name, text) => { card.querySelector(`[data-fault="${name}"] span:last-child`).textContent = t(text); };
    label("copy", "Copy details");
    label("send", "Send report");
    label("reload", "Reload this window");
    label("continue", "Continue");
    const status = card.querySelector(".fault-status");
    layer.append(card);
    document.body.append(layer);
    // Native webviews (an embedded tool, the workspace browser) draw above
    // every page element, this dialog included. Pages that host one step it
    // aside on this event and bring it back on `wint:fault-close`.
    try { window.dispatchEvent(new CustomEvent("wint:fault-open")); } catch {}

    const close = () => {
      document.removeEventListener("keydown", onKey, true);
      layer.remove();
      faultOpen = false;
      try { window.dispatchEvent(new CustomEvent("wint:fault-close")); } catch {}
      try { fault.onClose?.(); } catch {}
      nextFault();
    };
    const onKey = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        close();
      }
    };
    document.addEventListener("keydown", onKey, true);

    card.addEventListener("click", async (event) => {
      const action = event.target.closest?.("[data-fault]")?.dataset.fault;
      if (!action) return;
      if (action === "continue") return close();
      if (action === "reload") return location.reload();
      if (action === "copy") {
        const copied = await copyText(details);
        status.textContent = copied ? t("Copied.") : t("Could not copy. Select the text under Details instead.");
        return;
      }
      if (action === "send") {
        const button = event.target.closest("button");
        const invoke = window.__TAURI__?.core?.invoke;
        if (!invoke) {
          status.textContent = t("Could not send: this window cannot reach WinT.");
          return;
        }
        button.disabled = true;
        status.textContent = t("Sending…");
        try {
          await invoke("fault_report", { title: fault.title, detail: details, page, environment: engine() });
          status.textContent = t("Sent. Thank you.");
        } catch (error) {
          button.disabled = false;
          status.textContent = t("Could not send: {error}", { error: String(error) });
        }
      }
    });
    card.querySelector('[data-fault="continue"]').focus();
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // The async clipboard wants a focused document; the old way does not.
      try {
        const area = document.createElement("textarea");
        area.value = text;
        area.style.cssText = "position:fixed;opacity:0";
        document.body.append(area);
        area.select();
        const done = document.execCommand("copy");
        area.remove();
        return done;
      } catch { return false; }
    }
  }

  // Code on this page that threw and nobody caught.
  function showScriptFault(kind, error, place) {
    const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    showFault({
      key: `script|${message}`,
      title: t("Something went wrong in this window"),
      message: t("A part of this window hit an error and may not have finished what it was doing."),
      detail: `${kind}: ${error instanceof Error ? (error.stack || message) : message}${place ? `\n    at ${place}` : ""}`,
    });
  }

  // Faults the backend holds: a panic in its work, a page it had to reload, a
  // restart after a crash or a hang. It keeps them until a window claims
  // them, so one that happens while no page is listening - before the shell
  // has loaded, or in the page being reloaded - is still shown once one is.
  // A fault aimed at this page is taken at once. One aimed at nobody goes to
  // the window the user is in: the focused page first, then any visible tool,
  // and the shell last, so it is never drawn behind a tool's webview.
  const isShell = () => where() === "index";
  // A fault aimed at no page in particular goes to a full window that can
  // carry a dialog - never to a drag preview, a picker or the narrow sidebar.
  const PAGE = (location.pathname.split("/").pop() || "index.html").replace(/\.html$/, "");
  const takesAnyFault = ["index", "tool", "tool-embedded", "workspace", "terminal"].includes(PAGE);
  const claimPending = async () => {
    const invoke = window.__TAURI__?.core?.invoke;
    if (!invoke) return;
    let pending = [];
    try { pending = await invoke("faults_pending"); } catch { return; }
    for (const fault of pending || []) {
      if (!fault.targeted && !takesAnyFault) continue;
      const delay = fault.targeted || (document.hasFocus() && !document.hidden) ? 0 : isShell() ? 1500 : 600;
      setTimeout(async () => {
        if (!fault.targeted && !isShell() && document.hidden) return;
        let claimed = null;
        try { claimed = await invoke("fault_claim", { id: fault.id }); } catch { return; }
        if (!claimed) return;
        showFault({
          key: `backend|${claimed.id}`,
          title: claimed.title,
          message: claimed.message,
          detail: `${claimed.detail || ""}\n\n${t("At")}: ${claimed.at || ""}`.trim(),
          page: claimed.page || "backend",
        });
      }, delay);
    }
  };
  const listenForFaults = () => {
    const listen = window.__TAURI__?.event?.listen;
    if (!listen) return;
    listen("app:fault", () => { claimPending(); }).catch(() => {});
    claimPending();
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", listenForFaults, { once: true });
  else listenForFaults();

  // Explicit reporting, for code that catches its own errors and would
  // otherwise swallow them — `recoverView` in the torrent window being the
  // case this was written for.
  window.wintErrorLog = {
    report(context, error) { report(context, describe(error)); },
    // For code that caught a fault it cannot recover from by itself: logged,
    // and shown in the fault dialog. `title` and `message` are what the user
    // reads; `error` goes under Details.
    fault(title, message, error) {
      report("fault", `${title}: ${describe(error ?? message)}`);
      return showFault({
        title,
        message,
        detail: error === undefined ? "" : describe(error),
      });
    },
    show: showFault,
    // A note is a step, not a fault: it goes to the log and never to the
    // feedback broker, which is what the `note` kind tells the backend.
    note(text) {
      send({ text: `${where()}  ${String(text).slice(0, MAX_TEXT)}`, kind: "note", page: where(), environment: engine() });
    },
  };
})();
