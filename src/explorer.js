(() => {
const invoke = window.__TAURI__.core.invoke;
const icon = (name) => window.wintShell?.icon(name) || `<span class="ms">${name}</span>`;
const esc = (value) => window.wintShell?.esc(value) || String(value ?? "");
const dirty = () => window.wintShell?.markDirty("explorer");

/** Every extension the type filter knows, grouped the way a person looks for
 *  files: by what they would open it with, not by the byte layout. Anything
 *  unlisted lands in "Other", which stays a real bucket with a real count
 *  rather than a silent remainder. */
const KINDS = [
  { id: "folder", name: "Folders", icon: "folder", ext: "" },
  { id: "image", name: "Images", icon: "image", ext: "png jpg jpeg gif webp svg bmp ico avif heic heif tif tiff psd ai" },
  { id: "video", name: "Video", icon: "movie", ext: "mp4 mkv mov avi webm wmv m4v mpg mpeg flv" },
  { id: "audio", name: "Audio", icon: "music_note", ext: "mp3 wav flac ogg m4a aac wma aiff opus mid" },
  { id: "document", name: "Documents", icon: "description", ext: "pdf doc docx odt rtf txt md markdown epub tex" },
  { id: "sheet", name: "Sheets", icon: "table", ext: "xls xlsx xlsm ods csv tsv" },
  { id: "slides", name: "Slides", icon: "slideshow", ext: "ppt pptx odp key" },
  { id: "code", name: "Code", icon: "code", ext: "js mjs cjs ts tsx jsx vue svelte rs go py rb php java kt swift c h cc cpp hpp cs sql html htm css scss sass less json yaml yml toml xml ini cfg conf env sh bash ps1 psm1 bat cmd lua pl dart gradle" },
  { id: "archive", name: "Archives", icon: "folder_zip", ext: "zip 7z rar tar gz tgz bz2 xz zst cab iso" },
  { id: "program", name: "Programs", icon: "terminal", ext: "exe msi msix appx dll sys com scr lnk" },
  { id: "data", name: "Data", icon: "database", ext: "db sqlite sqlite3 mdb log dat bin pack idx lock" },
  { id: "font", name: "Fonts", icon: "font_download", ext: "ttf otf woff woff2 eot" },
  { id: "other", name: "Other", icon: "draft", ext: "" },
];
const KIND_OF = new Map();
for (const kind of KINDS) {
  for (const ext of kind.ext.split(" ").filter(Boolean)) KIND_OF.set(ext, kind.id);
}
const kindById = (id) => KINDS.find((kind) => kind.id === id) || KINDS[KINDS.length - 1];
const kindOf = (entry) => {
  if (entry.isArchive) return "archive";
  if (entry.isDir) return "folder";
  return KIND_OF.get(entry.ext) || "other";
};

const COLUMNS = [
  { id: "name", label: "Name" },
  // Only while a search is showing: where each match was found.
  { id: "where", label: "Folder" },
  { id: "type", label: "Type" },
  { id: "size", label: "Size" },
  { id: "modified", label: "Modified" },
  { id: "created", label: "Date created" },
];

/** "This PC" is a place, not a path: it is the drive list, and there is no
 *  folder behind it. The empty string carries that everywhere `fx.path` goes;
 *  the markup needs a non-empty stand-in because an empty data attribute
 *  cannot be told apart from a missing one. */
const THIS_PC = "";
const THIS_PC_KEY = "@this-pc";
const asPath = (value) => (value === THIS_PC_KEY ? THIS_PC : value);

const fx = {
  host: null, roots: [], loadingRoots: false, rootsError: "", bookmarks: [],
  /** path -> { entries, error, loading } for every branch the tree has read. */
  tree: new Map(),
  open: new Set(),
  path: "", listing: null, loading: false, error: "",
  /** The delete under way or just finished; see `runDelete`. */
  op: null, opTimer: 0,
  history: [], forward: [],
  filter: "", kinds: new Set(), exts: new Set(),
  sort: "name", desc: false, showHidden: false, typesOpen: false,
  thumbsOn: false, previewPane: false,
  /** The address is a row of clickable crumbs until the bar itself is clicked,
   *  which turns it into the editable path. `addressDraft` is what is typed,
   *  `addressFresh` selects the whole path the first time it appears. */
  addressEdit: false, addressDraft: "", addressFresh: false,
  /** Fixed widths for the tree and the preview. The browse list fills what is
   *  left. Remembered across windows the same way bookmarks are. */
  sideWidth: 268, previewWidth: 320,
  windowWidth: 960, windowHeight: 720,
  columnWidths: { name: 320, where: 260, type: 130, size: 92, modified: 148, created: 148 },
  createdColumn: false,
  /** Focused row plus the complete multi-selection. The focused file, when
   *  there is one, is what the preview pane shows. */
  selected: "", selectedPaths: new Set(), selectionAnchor: "", previewUrl: "", previewText: null, previewLoading: false,
  /** After Back/Up, the child folder you came from - selected and scrolled into
   *  view once the list has painted, so a resized window still lands correctly. */
  pendingFocus: "",
  /** path -> data URL, or "" for a file Windows has no thumbnail for. Kept
   *  across re-sorts and re-filters so turning preview off and on again does
   *  not ask Windows for the same pictures a second time. */
  thumbs: new Map(),
  /** The row being renamed in place: { path, draft, fresh }. */
  rename: null,
  /** Paths cut to the clipboard from this window, drawn faded until pasted. */
  cut: [],
  /** Set when a folder has just been listed: the list takes the keyboard once
   *  it has painted, so Ctrl+A, the arrow keys and Shift+Page Down work on the
   *  folder you just opened without having to click a file first. */
  focusList: false,
  /** path -> how far down that folder was scrolled when it was left. Back, Up
   *  and a crumb all return to a folder the user has already read part of, and
   *  landing at the first file throws away the place they had got to. Kept for
   *  the session only, and only for the folders actually visited. */
  scrollMemory: new Map(),
  /** Set while a remembered offset is on its way onto the scroller, so the
   *  paint takes it from here rather than reading back the folder that is
   *  still on screen. */
  scrollRestore: false,
  /** How far down the list is scrolled. Kept here rather than read back off
   *  the scroller at paint time: a re-read of the folder paints skeletons
   *  first, and a short list clamps the scroller to the top, so by the time
   *  the rows come back there is nothing left to put the view back to. */
  scrollTop: 0,
  /** A search through everything under the folder that is open. While it is
   *  set, the list shows its matches instead of the folder, and the chips,
   *  sorting, selection and preview all work on those. `null` is browsing.
   *  { query, roots, label, token, entries, running, folders, current, summary } */
  search: null,
  /** The search a result was opened from, so Back from that folder comes
   *  back to the matches instead of the bare folder they were found under. */
  searchReturn: null,
};

/** What the list is made of right now: the matches of a search, or the
 *  folder. Everything that looks a row up by path goes through here, so a row
 *  found three folders down acts exactly like one in the folder itself. */
const listed = () => (fx.search ? fx.search.entries : fx.listing?.entries || []);
/** Skeleton rows belong to a folder being read. A search draws its own
 *  progress and keeps its rows on screen whatever the folder underneath does. */
const readingFolder = () => fx.loading && !fx.search;

const SIDE_MIN = 64;
const SIDE_MAX = 1200;
const PREVIEW_MIN = 64;
const PREVIEW_MAX = 1200;
const MAIN_MIN = 96;
const SPLIT_W = 5;
const visibleColumns = () => COLUMNS.filter((column) => (column.id !== "created" || fx.createdColumn) && (column.id !== "where" || fx.search));
const columnTemplate = () => visibleColumns().map((column) => `${fx.columnWidths[column.id]}px`).join(" ");
const columnTableWidth = () => visibleColumns().reduce((width, column) => width + fx.columnWidths[column.id], 0)
  + Math.max(0, visibleColumns().length - 1) * 10 + 48;

/** Which kinds get a picture. Windows will thumbnail far more than this, but a
 *  preview row is for seeing which photo is which - a generic first-page
 *  render of a document says less than the type icon it would replace. */
const PREVIEW_KINDS = new Set(["image"]);
/** Files the preview pane shows as text: every code type, plus the plain-text
 *  ones that sit under Documents and Data next to files that are not text. */
const TEXT_EXTS = new Set([
  ...KINDS.find((kind) => kind.id === "code").ext.split(" "),
  ..."txt md markdown log csv tsv nfo srt vtt rst tex properties reg inf gitignore gitattributes editorconfig npmrc lock".split(" "),
]);
/** Text files that go without an extension. Dotfiles are here too: a leading
 *  dot is a name, so `.gitignore` has none. */
const TEXT_NAMES = /^(\..+|readme|license|licence|changelog|authors|notice|makefile|dockerfile|procfile|gemfile|rakefile)$/i;
const isTextual = (entry) => !entry.isDir && !entry.isArchive && (TEXT_EXTS.has(entry.ext) || (!entry.ext && TEXT_NAMES.test(entry.name)));
const previewable = (entry) => !entry.isDir && (PREVIEW_KINDS.has(kindOf(entry)) || isTextual(entry));
/** Asked for at twice the size it is drawn, so the row thumbnail stays sharp
 *  on a high-DPI screen. Windows serves both out of the same cache. */
const THUMB_PX = 128;
const THUMB_DRAWN = 64;
/** The side pane draws big, so it asks Windows for a big one. Still a
 *  thumbnail rather than the file itself: a 40 megapixel photograph does not
 *  need to cross the bridge to be looked at in a 500 pixel panel. */
const PREVIEW_PX = 1024;
const ROW_PX = 31;
const THUMB_ROW_PX = 84;
const VIRTUAL_AFTER = 1000;
/** How far Page Up and Page Down jump while they are extending a selection.
 *  A page of rows is whatever happens to fit the window - a number nobody can
 *  count on when the point is to grab a known block of files - so the
 *  selecting form of the gesture steps a fixed hundred instead, and pressing
 *  it again takes the next hundred. Plain Page Up and Page Down still move by
 *  what is on screen, the way every list does. */
const BLOCK_ROWS = 100;

/** Where Shift+Page has to land for the block to come out round. The selection
 *  runs from the anchor to the focused row and takes both ends with it, so
 *  stepping a hundred rows would select a hundred and one. The count is what
 *  the gesture promises, so it is the count that is worked out here: the first
 *  press takes a hundred counting the row already selected, the next takes two
 *  hundred, and the same press in the other direction gives a block back,
 *  stopping at the anchor rather than running past it. */
function blockTarget(anchorIndex, at, dir) {
  const offset = at - anchorIndex;
  if (offset && Math.sign(offset) !== dir) {
    const back = offset + dir * BLOCK_ROWS;
    return anchorIndex + (Math.sign(back) === Math.sign(offset) ? back : 0);
  }
  const blocks = Math.floor((Math.abs(offset) + 1) / BLOCK_ROWS) + 1;
  return anchorIndex + dir * (blocks * BLOCK_ROWS - 1);
}
const VIRTUAL_OVERSCAN = 12;

const TRANSFER_KEY = "wint.explorer.popout.v1";
let popoutHandoff = false;
window.addEventListener("storage", (event) => {
  if (event.key === TRANSFER_KEY && event.newValue === null) popoutHandoff = false;
});
function saveTransfer() {
  if (!popoutHandoff) return;
  try { localStorage.setItem(TRANSFER_KEY, JSON.stringify({ savedAt: Date.now(), state: exportState({ listing: true }) })); }
  catch (_) { /* The pop-out can still open at the same folder without it. */ }
}

const bytes = (n) => {
  if (!n) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.min(units.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
  const value = n / 1024 ** i;
  return `${value.toFixed(i && value < 10 ? 1 : 0)} ${units[i]}`;
};
const when = (ms) => {
  if (!ms) return "—";
  const date = new Date(ms);
  const today = new Date();
  const time = date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  if (date.toDateString() === today.toDateString()) return `Today ${time}`;
  const sameYear = date.getFullYear() === today.getFullYear();
  const day = date.toLocaleDateString([], { day: "2-digit", month: "short", ...(sameYear ? {} : { year: "numeric" }) });
  return `${day} ${time}`;
};
const typeLabel = (entry) => {
  if (entry.isArchive) return "Zip archive";
  if (entry.isDir) return "Folder";
  return entry.ext ? `${entry.ext.toUpperCase()} file` : "File";
};

/** `C:\pack.zip\docs` → archive + path inside it. A zip is the longest
 *  `*.zip` prefix; everything after is virtual. */
function splitZipPath(path) {
  const normalized = String(path || "").replace(/\//g, "\\");
  const lower = normalized.toLowerCase();
  let from = 0;
  while (from < lower.length) {
    const idx = lower.indexOf(".zip", from);
    if (idx < 0) return null;
    const end = idx + 4;
    if (end === lower.length || lower[end] === "\\") {
      const archive = normalized.slice(0, end);
      const inner = normalized.slice(end).replace(/^\\+/, "");
      if (inner.split("\\").includes("..")) return null;
      return { archive, inner };
    }
    from = idx + 1;
  }
  return null;
}

function isZipRoot(path) {
  const parts = splitZipPath(path);
  return !!parts && !parts.inner;
}

function isInsideZip(path) {
  const parts = splitZipPath(path);
  return !!parts && !!parts.inner;
}

/** Reveal target for Windows Explorer: the archive file when the path is
 *  virtual, otherwise the path itself. */
function revealPath(path) {
  const parts = splitZipPath(path);
  return parts ? parts.archive : path;
}

/** The path split into the pieces the breadcrumb can navigate to. Every piece
 *  is a real path, so clicking one is the same action as clicking a folder. */
const segments = (path) => {
  const text = String(path || "");
  const parts = text.split(/[\\/]+/).filter(Boolean);
  const crumbs = [];
  let walked = "";
  // A share is the shallowest place a UNC path can open: "\\\\server" on its
  // own is not a folder, so the server and the share are one crumb.
  const unc = /^[\\/]{2}/.test(text);
  if (unc && parts.length >= 2) {
    walked = `\\\\${parts[0]}\\${parts[1]}`;
    crumbs.push({ name: `\\\\${parts[0]}\\${parts[1]}`, path: walked });
    parts.splice(0, 2);
  }
  for (const part of parts) {
    // A drive root already ends in its separator ("D:\\"), so appending
    // another makes "D:\\\\folder". Every Windows API but the shell's own
    // parser accepts that quietly, which means the breadcrumb and the tree
    // navigate somewhere that cannot be dragged out, revealed or turned into
    // a shell item.
    walked = walked
      ? `${walked}${walked.endsWith("\\") ? "" : "\\"}${part}`
      : (/^[A-Za-z]:$/.test(part) ? `${part}\\` : `\\${part}`);
    crumbs.push({ name: part, path: walked });
  }
  return crumbs;
};
const normal = (path) => String(path || "").toLowerCase().replace(/\\+$/, "");
const same = (a, b) => String(a || "").toLowerCase().replace(/\\+$/, "") === String(b || "").toLowerCase().replace(/\\+$/, "");

// ------------------------------------------------------------------- data

async function loadRoots() {
  if (fx.roots.length || fx.loadingRoots) return;
  fx.loadingRoots = true; fx.rootsError = ""; dirty();
  window.wintWork?.beginWork("explorer-roots", "Reading drives and folders");
  try {
    fx.roots = await invoke("explorer_roots");
    if (!fx.roots.length) fx.rootsError = "No drives or user folders were found.";
  } catch (error) { fx.rootsError = String(error); }
  fx.loadingRoots = false;
  window.wintWork?.endWork("explorer-roots");
  dirty();
}

/** Every listing takes its own token, so a slow folder that finishes after the
 *  user has already clicked elsewhere cannot paint its contents over the
 *  folder now on screen. */
let listToken = 0;
let externalChangeTimer = 0;

function watchFolder(path) {
  invoke("explorer_watch", { path: path || "" }).catch(() => {});
}

function sameListing(a, b) {
  if (!a || !b || a.entries.length !== b.entries.length) return false;
  return a.entries.every((entry, index) => {
    const other = b.entries[index];
    return other && same(entry.path, other.path) && entry.bytes === other.bytes
      && entry.modified === other.modified && entry.created === other.created
      && entry.hidden === other.hidden && entry.readonly === other.readonly;
  });
}

/** Collapse repeated separators, keeping the two a UNC path opens with.
 *
 *  Every Windows call this tool makes accepts "D:\\folder" - it reads, lists
 *  and watches exactly like the real path - except the shell parser, which
 *  refuses to turn anything under it into an item. A folder reached that way
 *  therefore looks perfectly normal while nothing in it can be dragged out or
 *  revealed, and the path outlives the session in the saved last folder and in
 *  bookmarks. Navigation is the one gate every path passes through, whoever it
 *  came from - a crumb, the tree, a typed path, another tool - so it is
 *  cleaned here rather than at each producer. Trailing spaces are left alone:
 *  a folder is allowed to end in one. */
const tidyPath = (value) => {
  const text = String(value ?? "").replace(/[/]/g, "\\");
  if (!text) return "";
  const unc = /^\\\\/.test(text);
  const collapsed = text.replace(/\\{2,}/g, "\\");
  return unc ? `\\${collapsed}` : collapsed;
};

async function openFolder(path, { push = true, keepFilter = false, focusPath = null, quiet = false, keepSearch = false } = {}) {
  if (path == null) return;
  path = tidyPath(path);
  // Going anywhere ends a search; going into one of its matches keeps it for Back.
  if (fx.search && !keepSearch) {
    rememberSearch(path);
    stopSearch();
    fx.search = null;
  }
  if (push && fx.path !== path && !same(fx.path, path)) { fx.history.push(fx.path); fx.forward = []; }
  const token = ++listToken;
  const leaving = fx.path;
  fx.path = path; fx.loading = false; fx.error = "";
  // A filter belongs to the folder it was typed in. Carrying "png" into the
  // next folder would show an empty folder that is not empty.
  if (!keepFilter) { fx.filter = ""; fx.kinds.clear(); fx.exts.clear(); fx.typesOpen = false; }
  if (!same(leaving, path)) {
    // Leave a mark in the folder being left, and pick up the one left in the
    // folder being entered - a folder never visited starts at the top.
    if (leaving && leaving !== THIS_PC) {
      if (fx.scrollMemory.size > 200) fx.scrollMemory.clear();
      fx.scrollMemory.set(normal(leaving), fx.scrollTop);
    }
    fx.scrollTop = fx.scrollMemory.get(normal(path)) || 0;
    fx.scrollRestore = true;
    fx.selected = ""; fx.selectedPaths.clear(); fx.selectionAnchor = "";
    fx.previewUrl = ""; fx.previewText = null; previewToken += 1;
  }
  // Back / Up hand a focusPath: the child you came from. After the list paints,
  // that row is selected and scrolled into view - a pixel scroll would be wrong
  // if the window was resized while you were away.
  fx.pendingFocus = focusPath || "";
  // A folder opened by hand is one the user is about to work in. A quiet
  // re-read is not: nothing was asked for, so nothing takes the keyboard.
  if (!quiet) fx.focusList = true;
  // This PC is drawn from the drive list the tool already holds. There is no
  // folder to read, so it must not go through a listing that would blank the
  // pane and start work the status bar would then have to end.
  if (path === THIS_PC) {
    fx.listing = null;
    fx.open.add(THIS_PC);
    dirty();
    saveTransfer();
    rememberLastPath(THIS_PC);
    watchFolder(THIS_PC);
    return;
  }
  if (!quiet) {
    fx.loading = true;
    watchFolder(THIS_PC);
    dirty();
    window.wintWork?.beginWork("explorer-list", `Reading ${path}`);
  }
  let unchanged = false;
  try {
    const listing = await invoke("explorer_list", { path, dirsOnly: false, includeCreated: fx.createdColumn });
    if (token !== listToken) return;
    if (quiet && sameListing(fx.listing, listing)) { unchanged = true; return; }
    fx.listing = listing;
    const present = new Set(listed().map((entry) => entry.path.toLowerCase()));
    fx.selectedPaths = new Set(selection().filter((selected) => present.has(selected.toLowerCase())));
    if (fx.selected && !present.has(fx.selected.toLowerCase())) fx.selected = selection()[0] || "";
    fx.tree.set(listing.path, { entries: listing.entries.filter((entry) => entry.isDir), error: "", loading: false });
    fx.path = listing.path;
    watchFolder(listing.path);
    rememberLastPath(listing.path);
  } catch (error) {
    if (token !== listToken) return;
    if (quiet) { unchanged = true; return; }
    fx.listing = null;
    fx.error = String(error);
  } finally {
    if (token === listToken) {
      if (unchanged) return;
      fx.loading = false;
      if (!quiet) window.wintWork?.endWork("explorer-list");
      revealInTree(fx.path);
      dirty();
      saveTransfer();
      loadThumbs();
    }
  }
}

/** Opens every ancestor of a folder in the tree. The tree and the list are two
 *  views of one place, and they must never disagree about where the user is. */
function revealInTree(path) {
  fx.open.add(THIS_PC);
  for (const crumb of segments(path)) {
    if (same(crumb.path, path)) break;
    if (!fx.open.has(crumb.path)) { fx.open.add(crumb.path); loadBranch(crumb.path); }
  }
  const root = fx.roots.find((entry) => same(entry.path, path));
  if (root && !fx.open.has(root.path)) { fx.open.add(root.path); loadBranch(root.path); }
}

async function loadBranch(path) {
  // A branch is read once. Already loading counts as read: expanding a folder
  // twice while its first read is in flight must not start a second one.
  const known = fx.tree.get(path);
  if (known && !known.error) return;
  fx.tree.set(path, { entries: known?.entries || [], error: "", loading: true });
  dirty();
  try {
    const listing = await invoke("explorer_list", { path, dirsOnly: true, includeCreated: false });
    fx.tree.set(path, { entries: listing.entries, error: "", loading: false });
  } catch (error) {
    fx.tree.set(path, { entries: [], error: String(error), loading: false });
  }
  dirty();
}

function toggleBranch(path) {
  if (fx.open.has(path)) fx.open.delete(path);
  else { fx.open.add(path); loadBranch(path); }
  dirty();
}

function goBack() {
  // A search sits on top of the folder it was made in, so Back is that folder.
  if (fx.search) return closeSearch();
  if (!fx.history.length) return;
  const child = fx.path;
  fx.forward.push(child);
  const back = fx.history.pop();
  if (fx.searchReturn && same(back, fx.searchReturn.root)) return restoreSearch(child);
  openFolder(back, { push: false, focusPath: child });
}

function goForward() {
  if (!fx.forward.length) return;
  fx.history.push(fx.path);
  openFolder(fx.forward.pop(), { push: false });
}

function goUp() {
  if (fx.search) return closeSearch();
  if (fx.path === THIS_PC) return;
  const child = fx.path;
  openFolder(fx.listing?.parent ?? THIS_PC, { focusPath: child });
}

function refresh({ quiet = false } = {}) {
  // A search is asked again by hand; a file changing in the folder it started
  // from says nothing about the thousands of folders below it.
  if (fx.search) return quiet ? undefined : startSearch(fx.search.query);
  if (fx.path === THIS_PC) {
    fx.roots = [];
    loadRoots();
    return;
  }
  fx.tree.delete(fx.path);
  openFolder(fx.path, { push: false, keepFilter: true, quiet });
}

// ----------------------------------------------------------------- search

/** Who this window is to the search registry in Rust: a new search here stops
 *  this window's last one, and never another Files window's. */
const SEARCH_OWNER = mintInstance();
let searchTimer = 0;

/** A search starts where you are: the open folder, or every drive from This
 *  PC. A zip is not walked - its members are not files Windows can find. */
const searchRoots = () => (fx.path === THIS_PC ? fx.roots.map((root) => root.path) : [fx.path]);
const canSearch = () => (fx.path === THIS_PC ? fx.roots.length > 0 : writable(fx.path) && !isZipRoot(fx.path));
const searchPlace = () => (fx.path === THIS_PC ? "This PC" : nameOf(fx.path));
/** The drive list stands in for the folder at This PC - unless a search is
 *  showing its matches there instead. */
const atDrives = () => fx.path === THIS_PC && !fx.search;

function searchDetail(search) {
  const found = search.entries.length + (search.incoming?.length || 0);
  return `${search.folders.toLocaleString()} folder${search.folders === 1 ? "" : "s"} read · ${found.toLocaleString()} found`;
}

function startSearch(query = fx.filter) {
  const text = String(query || "").trim();
  if (!text) return focusSearchBox();
  if (!canSearch()) return note(fx.path === THIS_PC ? "The drives are still being read" : "This place cannot be searched");
  clearTimeout(searchTimer);
  if (fx.search?.running) invoke("explorer_search_cancel", { owner: SEARCH_OWNER }).catch(() => {});
  const token = mintInstance();
  const roots = searchRoots();
  const place = searchPlace();
  fx.search = { query: text, roots, place, token, entries: [], running: true, folders: 0, current: "", summary: null };
  fx.searchReturn = null;
  fx.filter = text;
  fx.typesOpen = false;
  fx.rename = null;
  fx.selected = ""; fx.selectedPaths.clear(); fx.selectionAnchor = "";
  fx.previewUrl = ""; fx.previewText = null; previewToken += 1;
  fx.scrollTop = 0; fx.scrollRestore = true;
  window.wintWork?.beginWork("explorer-search", `Searching ${place} for “${text}”`, "Starting");
  invoke("explorer_search", {
    owner: SEARCH_OWNER, token, roots, query: text,
    showHidden: fx.showHidden, includeCreated: fx.createdColumn,
  }).catch((error) => searchDone({ token, summary: { error: String(error) } }));
  dirty();
}

/** Every keystroke in the box during a search asks again, once typing pauses. */
function searchSoon() {
  clearTimeout(searchTimer);
  if (!fx.filter.trim()) return;
  searchTimer = setTimeout(() => {
    if (fx.search && fx.filter.trim() !== fx.search.query) startSearch(fx.filter);
  }, 400);
}

function searchBatch(payload) {
  const search = fx.search;
  if (!search || payload?.token !== search.token) return;
  search.folders = payload.folders || search.folders;
  if (payload.current) search.current = payload.current;
  if (payload.entries?.length) {
    // Held, not shown yet. A walk over a whole drive sends batches far faster
    // than the screen refreshes, and each one used to replace the list, sort
    // every match found so far and rebuild the tool - several times inside
    // one frame, which is how a search made the window stutter in proportion
    // to how well it was going. Matches gather here and are taken in once
    // per frame by flushSearch().
    search.incoming = search.incoming ? search.incoming.concat(payload.entries) : payload.entries.slice();
    queueSearchFlush();
  } else paintSearchStatus();
  if (search.running) window.wintWork?.updateWork("explorer-search", searchDetail(search));
}

let searchFlushQueued = false;
function queueSearchFlush() {
  if (searchFlushQueued) return;
  searchFlushQueued = true;
  requestAnimationFrame(flushSearch);
}

/** Takes in every match that arrived since the last frame, as one append.
 *  `appendBase` and `appendTail` tell visible() that the new list is the old
 *  one with these on the end, so it can sort only the newcomers and merge
 *  them in rather than sorting the whole list again. Also called directly by
 *  anything that needs the list complete now - the end of the search, or a
 *  rename or delete patching it - since a hidden webview gets no frames. */
function flushSearch() {
  searchFlushQueued = false;
  const search = fx.search;
  if (!search?.incoming?.length) return;
  const tail = search.incoming;
  search.incoming = null;
  const base = search.entries;
  // A new array, not a push: the visible-rows cache is keyed on it.
  search.entries = base.concat(tail);
  search.appendBase = base;
  search.appendTail = tail;
  dirty();
}

function searchDone(payload) {
  const search = fx.search;
  if (!search || payload?.token !== search.token) return;
  flushSearch();
  const summary = payload.summary || {};
  search.summary = { ...summary, cancelled: summary.cancelled || !search.running };
  search.folders = summary.folders ?? search.folders;
  search.current = "";
  if (search.running) {
    search.running = false;
    window.wintWork?.endWork("explorer-search");
    if (summary.error) note(summary.error);
    else note(`Found ${search.entries.length.toLocaleString()} under ${search.place} for “${search.query}”`);
  }
  dirty();
  loadThumbs();
}

function stopSearch() {
  clearTimeout(searchTimer);
  if (!fx.search?.running) return;
  invoke("explorer_search_cancel", { owner: SEARCH_OWNER }).catch(() => {});
  // Stopped as far as the window is concerned; whatever the walk had already
  // found still arrives in its last batch and is kept.
  fx.search.running = false;
  fx.search.summary = { folders: fx.search.folders, cancelled: true };
  window.wintWork?.endWork("explorer-search");
  dirty();
}

/** Back to the folder the search was made in, as it is now. */
function closeSearch() {
  if (!fx.search) return;
  stopSearch();
  fx.search = null;
  fx.searchReturn = null;
  if (fx.sort === "where") { fx.sort = "name"; fx.desc = false; }
  fx.filter = ""; fx.kinds.clear(); fx.exts.clear(); fx.typesOpen = false;
  fx.selected = ""; fx.selectedPaths.clear(); fx.selectionAnchor = "";
  fx.previewUrl = ""; fx.previewText = null; previewToken += 1;
  fx.scrollTop = fx.scrollMemory.get(normal(fx.path)) || 0; fx.scrollRestore = true;
  fx.focusList = true;
  // Files may have moved while the matches were on screen.
  if (fx.path !== THIS_PC) openFolder(fx.path, { push: false, keepFilter: true, quiet: !!fx.listing });
  dirty();
}

/** Leaving the matches for a folder found among them keeps them, so Back
 *  from there lands on the list again rather than on the bare folder. */
function rememberSearch(next) {
  if (!fx.search || same(next, fx.path)) return;
  fx.searchReturn = {
    root: fx.path, search: fx.search,
    kinds: [...fx.kinds], exts: [...fx.exts], scrollTop: fx.scrollTop,
  };
}

function restoreSearch(child) {
  const back = fx.searchReturn;
  fx.searchReturn = null;
  // The folder underneath is read quietly, ready for when the search closes.
  openFolder(back.root, { push: false, keepSearch: true, quiet: true });
  fx.search = back.search;
  fx.filter = back.search.query;
  fx.kinds = new Set(back.kinds); fx.exts = new Set(back.exts);
  fx.scrollTop = back.scrollTop; fx.scrollRestore = true;
  fx.pendingFocus = child;
  fx.focusList = true;
  dirty();
}

/** Rows renamed or deleted from the matches change in place, since nothing
 *  re-reads a search the way a folder is re-read. */
function patchSearch(gone, renamed = new Map()) {
  if (!fx.search) return;
  flushSearch();
  const drop = new Set(gone.map(normal));
  fx.search.entries = fx.search.entries
    .filter((entry) => !drop.has(normal(entry.path)))
    .map((entry) => {
      const next = renamed.get(normal(entry.path));
      if (!next) return entry;
      const name = nameOf(next);
      const dot = name.lastIndexOf(".");
      return { ...entry, path: next, name, ext: entry.isDir || dot <= 0 ? entry.ext : name.slice(dot + 1).toLowerCase() };
    });
}

function focusSearchBox() {
  const box = fx.host?.querySelector(".fx-search input");
  if (!box) return;
  box.focus();
  box.select();
}

/** The folder a match sits in, starting from the folder that was searched -
 *  `Projects\src\lib` rather than the whole path from the drive - so the
 *  Folder column spends its width on the part that differs. From This PC the
 *  searched folder is a drive, and the path is shown whole. */
function whereOf(path) {
  const parent = parentOf(path);
  if (!fx.search || fx.path === THIS_PC) return parent;
  const base = String(fx.search.roots[0] || "").replace(/\\+$/, "");
  if (!base || !parent.toLowerCase().startsWith(base.toLowerCase())) return parent;
  return nameOf(base) + parent.slice(base.length);
}

function searchStatus() {
  const search = fx.search;
  if (!search) return "";
  const found = search.entries.length.toLocaleString();
  const summary = search.summary || {};
  if (search.running) {
    return `<i class="fx-spin">${icon("progress_activity")}</i><span>Searching <b>${esc(search.place)}</b> · ${esc(searchDetail(search))}</span>`;
  }
  if (summary.error) return `${icon("error")}<span>${esc(summary.error)}</span>`;
  const read = `${(summary.folders ?? search.folders).toLocaleString()} folders`;
  if (summary.capped) return `${icon("warning")}<span>Stopped at ${found} matches in ${read} · add a word to narrow it</span>`;
  if (summary.cancelled) return `${icon("stop_circle")}<span>Stopped · ${found} found in ${read}</span>`;
  const took = summary.elapsedMs >= 1000 ? ` · ${(summary.elapsedMs / 1000).toFixed(1)} s` : "";
  const skipped = summary.skipped ? ` · ${summary.skipped.toLocaleString()} could not be read` : "";
  return `${icon("check_circle")}<span>${found} found in ${read} under <b>${esc(search.place)}</b>${took}${skipped}</span>`;
}

/** The count of folders read moves far more often than matches arrive, and
 *  repainting the whole tool for a number is exactly what this app avoids. */
function paintSearchStatus() {
  const slot = fx.host?.querySelector("[data-fx-search-status]");
  if (slot) slot.innerHTML = searchStatus();
  const empty = fx.host?.querySelector("[data-fx-search-empty]");
  if (empty && fx.search) empty.textContent = searchDetail(fx.search);
  const current = fx.host?.querySelector("[data-fx-search-current]");
  if (current && fx.search) current.textContent = fx.search.current;
}

// -------------------------------------------------------------- filtering

/** The counts behind the type chips, taken over everything the folder holds
 *  minus the name filter. Counting them after the chips were applied would
 *  make every unselected chip read "0" the moment one chip is on, which turns
 *  the row from a map of the folder into a map of the selection. */
function facets(entries) {
  const kinds = new Map();
  const exts = new Map();
  for (const entry of entries) {
    const kind = kindOf(entry);
    kinds.set(kind, (kinds.get(kind) || 0) + 1);
    if (!entry.isDir) {
      const ext = entry.ext || "—";
      exts.set(ext, (exts.get(ext) || 0) + 1);
    }
  }
  return { kinds, exts };
}

// A folder of several thousand files is filtered and sorted on every call, and
// every scroll frame asks for the list again. The answer only changes when the
// listing or one of the knobs above it changes, so it is worked out once and
// handed back until then - otherwise a long folder re-sorts itself sixty times
// a second and the scroll stutters.
let visibleCache = null;
let visibleKey = "";

function visibleCacheKey() {
  return [
    fx.filter.trim().toLowerCase(),
    fx.sort,
    fx.desc ? "d" : "a",
    fx.showHidden ? "h" : "",
    [...fx.kinds].sort().join(","),
    [...fx.exts].sort().join(","),
  ].join("|");
}

function visible() {
  const key = visibleCacheKey();
  // Keyed on the array itself: a search replaces it with every batch, so new
  // matches are a different list even though the knobs did not move.
  const source = listed();
  if (visibleCache && visibleCache.source === source && visibleKey === key) return visibleCache.value;
  // A search batch only adds to the end of the list it replaced. When that
  // is all that changed since the cache was made, the newcomers are filtered
  // and sorted on their own and merged into rows that are already in order -
  // a few hundred comparisons for a batch, where sorting the whole list again
  // was tens of thousands on every frame of a big search.
  const search = fx.search;
  const appended = visibleCache && visibleKey === key && search
    && source === search.entries && visibleCache.source === search.appendBase && search.appendTail;
  visibleCache = { source, value: appended ? extendVisible(visibleCache.value, search.appendTail) : computeVisible() };
  visibleKey = key;
  // A different list means the rows on screen are stale whatever the scroll says.
  virtualStart = -1;
  return visibleCache.value;
}

// One collator each, built once. `localeCompare` with options builds a fresh
// one behind the scenes on every call, and a sort calls it n·log n times.
const nameCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
const plainCollator = new Intl.Collator();

function computeVisible() {
  const { all, named, typed } = visibleParts(listed());
  return { named, shown: typed.sort(visibleOrder()), total: all.length };
}

/** The cached rows with `tail` added, as if computeVisible() had seen it all:
 *  filtered the same way, then merged. Ties keep the earlier row first, which
 *  is what a stable sort over the joined list would have done. */
function extendVisible(previous, tail) {
  const { all, named, typed } = visibleParts(tail);
  const order = visibleOrder();
  const fresh = typed.sort(order);
  const old = previous.shown;
  const shown = new Array(old.length + fresh.length);
  let i = 0, j = 0, k = 0;
  while (i < old.length && j < fresh.length) shown[k++] = order(old[i], fresh[j]) <= 0 ? old[i++] : fresh[j++];
  while (i < old.length) shown[k++] = old[i++];
  while (j < fresh.length) shown[k++] = fresh[j++];
  return { named: previous.named.concat(named), shown, total: previous.total + all.length };
}

/** The filters, without the order. `typed` is always a new array, so the
 *  caller may sort it in place. */
function visibleParts(list) {
  const all = list.filter((entry) => fx.showHidden || !entry.hidden);
  // During a search the box holds the query, which Rust has already applied -
  // and a wildcard like "*.pdf" would match nothing as a plain substring.
  const needle = fx.search ? "" : fx.filter.trim().toLowerCase();
  const named = needle ? all.filter((entry) => entry.name.toLowerCase().includes(needle)) : all;
  const typed = named.filter((entry) => {
    if (fx.kinds.size && !fx.kinds.has(kindOf(entry))) return false;
    if (fx.exts.size && (entry.isDir || !fx.exts.has(entry.ext || "—"))) return false;
    return true;
  });
  return { all, named, typed };
}

function visibleOrder() {
  const direction = fx.desc ? -1 : 1;
  const byName = (a, b) => nameCollator.compare(a.name, b.name);
  return (a, b) => {
    // Folders lead every order. Sorting them in among the files by size or
    // date is sorting them by a number a folder does not have.
    if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
    if (fx.sort === "size") return direction * (a.bytes - b.bytes) || byName(a, b);
    if (fx.sort === "modified") return direction * (a.modified - b.modified) || byName(a, b);
    if (fx.sort === "created") return direction * (a.created - b.created) || byName(a, b);
    if (fx.sort === "where" && fx.search) return direction * nameCollator.compare(whereOf(a.path), whereOf(b.path)) || byName(a, b);
    if (fx.sort === "type") return direction * plainCollator.compare(a.ext || "", b.ext || "") || byName(a, b);
    return direction * byName(a, b);
  };
}

async function loadBookmarks() {
  try { fx.bookmarks = await invoke("explorer_bookmarks"); }
  catch (_) { fx.bookmarks = []; }
  dirty();
}

/** Where Files left off. Lives next to the bookmarks file for the same reason:
 *  every window has its own browser storage, so only Rust can hand the folder
 *  back to the next open - or to a second pop-out that starts fresh. */
let lastPathTimer = 0;
function rememberLastPath(path) {
  clearTimeout(lastPathTimer);
  lastPathTimer = setTimeout(() => {
    invoke("explorer_last_path_set", { path: path || THIS_PC }).catch(() => {});
  }, 200);
}

async function restoreLastPath() {
  if (fx.path !== THIS_PC) return;
  let saved = null;
  try { saved = await invoke("explorer_last_path"); }
  catch (_) { return; }
  if (saved == null || same(saved, THIS_PC)) return;
  await openFolder(saved, { push: false });
}

function clampSide(width) {
  return Math.max(SIDE_MIN, Math.min(SIDE_MAX, Math.round(width)));
}
function clampPreview(width) {
  return Math.max(PREVIEW_MIN, Math.min(PREVIEW_MAX, Math.round(width)));
}

function applyLayout() {
  const body = fx.host?.querySelector(".fx-body");
  if (!body) return;
  body.style.setProperty("--fx-side", `${fx.sideWidth}px`);
  body.style.setProperty("--fx-preview", `${fx.previewWidth}px`);
}

function rememberLayout() {
  invoke("explorer_layout_set", {
    layout: {
      sideWidth: fx.sideWidth, previewWidth: fx.previewWidth, columnWidths: fx.columnWidths,
      createdColumn: fx.createdColumn, thumbsOn: fx.thumbsOn, previewPane: fx.previewPane,
      showHidden: fx.showHidden, sort: fx.sort, desc: fx.desc,
      windowWidth: fx.windowWidth, windowHeight: fx.windowHeight,
    },
  }).catch(() => {});
}

async function loadLayout() {
  try {
    const layout = await invoke("explorer_layout");
    if (layout?.sideWidth) fx.sideWidth = clampSide(layout.sideWidth);
    if (layout?.previewWidth) fx.previewWidth = clampPreview(layout.previewWidth);
    if (layout?.columnWidths) fx.columnWidths = { ...fx.columnWidths, ...layout.columnWidths };
    fx.createdColumn = !!layout?.createdColumn;
    fx.thumbsOn = !!layout?.thumbsOn;
    fx.previewPane = !!layout?.previewPane;
    fx.showHidden = !!layout?.showHidden;
    fx.sort = layout?.sort || "name";
    fx.desc = !!layout?.desc;
    fx.windowWidth = Number(layout?.windowWidth) || 960;
    fx.windowHeight = Number(layout?.windowHeight) || 720;
  } catch (_) { /* Defaults already sit on fx. */ }
  applyLayout();
  dirty();
}

/** Bookmarks live in a file the Rust side owns. Browser storage would not do:
 *  the embedded tool, each pop-out and the main window are separate WebView2
 *  environments, so a list kept there would be a different list in each. */
async function setBookmarks(paths) {
  const before = fx.bookmarks;
  fx.bookmarks = paths;
  dirty();
  try { fx.bookmarks = await invoke("explorer_bookmarks_set", { paths }); }
  catch (error) {
    fx.bookmarks = before;
    window.wintWork?.beginWork("explorer-bookmark", "Bookmarks could not be saved", String(error));
    setTimeout(() => window.wintWork?.endWork("explorer-bookmark"), 4000);
  }
  dirty();
}

function toggleBookmark(path) {
  if (!path || path === THIS_PC || isInsideZip(path)) return;
  const has = fx.bookmarks.some((mark) => same(mark, path));
  setBookmarks(has ? fx.bookmarks.filter((mark) => !same(mark, path)) : [...fx.bookmarks, path]);
}

/** Thumbnails arrive one folder at a time and are painted straight into their
 *  row. They deliberately do not go through the normal render: a folder of 200
 *  photographs would otherwise rebuild the whole tool 200 times, and the rule
 *  here is that nothing repaints a region it did not change. */
let thumbToken = 0;

async function loadThumbs() {
  if (!fx.thumbsOn || atDrives()) return;
  const token = ++thumbToken;
  if (fx.thumbs.size > 600) fx.thumbs.clear();
  const painted = new Set([...fx.host?.querySelectorAll(".fx-row[data-fx-item]") || []].map((row) => row.dataset.fxItem));
  const wanted = listed()
    .filter((entry) => !entry.isDir && PREVIEW_KINDS.has(kindOf(entry)) && !fx.thumbs.has(entry.path))
    // What is on screen is useful now. Everything else continues behind it so
    // a later scroll normally finds its pictures waiting in the cache.
    .sort((a, b) => Number(painted.has(b.path)) - Number(painted.has(a.path)));
  if (!wanted.length) return;
  window.wintWork?.beginWork("explorer-thumbs", "Reading previews", `0 / ${wanted.length}`);
  let done = 0;
  // Four at a time: enough to keep the shell busy, few enough that a folder of
  // raw photographs cannot flood the bridge with megabytes of data URLs.
  const workers = Array.from({ length: Math.min(4, wanted.length) }, async () => {
    while (token === thumbToken) {
      const entry = wanted.shift();
      if (!entry) return;
      let url = "";
      try { url = (await invoke("explorer_thumbnail", { path: entry.path, size: THUMB_PX })) || ""; }
      catch (_) { url = ""; }
      if (token !== thumbToken) return;
      fx.thumbs.set(entry.path, url);
      paintThumb(entry.path, url);
      done += 1;
      window.wintWork?.updateWork("explorer-thumbs", `${done} / ${done + wanted.length}`);
    }
  });
  await Promise.all(workers);
  if (token === thumbToken) window.wintWork?.endWork("explorer-thumbs");
}

function paintThumb(path, url) {
  if (!url || !fx.host) return;
  const slot = fx.host.querySelector(`.fx-row[data-fx-item="${CSS.escape(path)}"] .fx-thumb`);
  if (!slot) return;
  slot.style.backgroundImage = `url("${url}")`;
  slot.classList.add("has-image");
  // The type icon was only ever a stand-in for the picture. Leaving it behind
  // would print a folder-ish glyph across the middle of the photograph.
  slot.replaceChildren();
}

/** Delete and Shift+Delete are deliberately separate, matching Explorer:
 *  ordinary Delete goes to the Recycle Bin; Shift+Delete is irreversible.
 *  Both ask in WinT's own modal so the consequence is clear before any native
 *  filesystem work starts. */
async function askDelete(paths, permanent = false) {
  const targets = paths.filter(Boolean);
  if (!targets.length) return;
  // This PC lists drives as rows, and a drive is never something to delete.
  if (targets.some((path) => /^[a-z]:\\?$/i.test(String(path).trim()) || same(path, THIS_PC))) {
    note("A whole drive cannot be deleted here.");
    return;
  }
  if (targets.some((path) => isInsideZip(path))) {
    window.wintWork?.beginWork("explorer-delete", "Files inside a zip cannot be deleted here");
    setTimeout(() => window.wintWork?.endWork("explorer-delete"), 4000);
    return;
  }
  const what = targets.length === 1
    ? segments(targets[0]).slice(-1)[0]?.name || targets[0]
    : `${targets.length} items`;
  const folders = targets.filter((path) => listed().some((entry) => same(entry.path, path) && entry.isDir && !entry.isArchive));
  // The Recycle Bin question also offers the other answer, so the trash
  // button and the menu can delete outright without a second trip through
  // Shift+Delete. `true` is the confirm button, "alternate" the middle one.
  const answer = await window.wintConfirm?.({
    title: permanent ? `Permanently delete ${what}?` : `Delete ${what}?`,
    message: permanent
      ? `${folders.length ? `${what} ${targets.length === 1 ? "is a folder, so everything inside it will be deleted too. " : "includes folders, so everything inside them will be deleted too. "}` : ""}This cannot be undone.`
      : `${folders.length ? `${what} ${targets.length === 1 ? "is a folder, so everything inside it goes too. " : "includes folders, so everything inside them goes too. "}` : ""}The Recycle Bin can give ${targets.length === 1 ? "it" : "them"} back; deleting permanently cannot, but shows each file as it goes.`,
    confirmLabel: permanent ? "Delete permanently" : "Move to Recycle Bin",
    alternateLabel: permanent ? undefined : "Delete permanently",
    cancelLabel: "Cancel",
    icon: permanent ? "delete_forever" : "delete",
    tone: "danger",
  });
  if (answer === true) await runDelete(targets, !permanent);
  else if (answer === "alternate" && !permanent) await runDelete(targets, false);
}

/** The delete under way, or the one that just finished, drawn as a strip
 *  above the list. The work runs in Rust and streams how far it has got: a
 *  permanent delete counts each folder's files first and then reports them
 *  going one by one, with the file under way; the Recycle Bin takes a folder
 *  whole, so there it is item by item. A failure, which used to land nowhere
 *  visible, stays in the strip until it is dismissed. */
async function runDelete(targets, recycle) {
  const op = fx.op?.running ? fx.op : null;
  const pending = new Set((op?.items || []).filter((item) => !item.done).map((item) => normal(item.path)));
  const fresh = targets
    .filter((path) => !pending.has(normal(path)))
    .map((path) => ({ path, name: nameOf(path), recycle, done: false, error: "" }));
  if (!fresh.length) return;
  // A delete asked for while another runs joins its queue rather than racing
  // it; the loop below sends it once the current batch is done.
  if (op) {
    op.items.push(...fresh);
    paintOp();
    dirty();
    return;
  }
  clearTimeout(fx.opTimer);
  const run = fx.op = {
    running: true,
    items: fresh,
    sent: 0,
    batchStart: 0,
    index: 0,
    token: "",
    progress: null,
    stopping: false,
    stopped: false,
    startedAt: Date.now(),
    itemStartedAt: Date.now(),
    resolve: null,
  };
  const key = "explorer-delete";
  window.wintWork?.beginWork(key, "Deleting");
  dirty();
  // The seconds are what show a long Recycle Bin move is still alive. They
  // patch the strip, never the whole tool.
  //
  // The same tick is the watchdog. A batch ends when Rust sends
  // `explorer-delete:done`, and if that event is never sent - the worker
  // died, the listener was not attached yet - the promise below never
  // settled: the strip said "Deleting" forever, the status bar kept its
  // spinner and every later delete queued behind a run that would not end.
  //
  // Only a permanent delete is ever given up on. Rust reports it every
  // ~120 ms, through the counting and through every file, so thirty seconds
  // with no word at all is a lost worker, not a slow one. A move to the
  // Recycle Bin is different: Windows takes each item whole in one silent
  // call, and a node_modules on a slow disk can take minutes. Silence there
  // is never called a failure - past thirty seconds the strip says it is
  // still moving the item, and the wait goes on.
  //
  // Giving up sets `stopping`, so the queue behind it is not started as a
  // second worker beside one that may still be running, and asks Rust to
  // stop. The token is remembered in `lostDeletes`: if its `done` does turn
  // up after all, deleteDone() writes the real results over the guesses.
  const SILENT_MS = 30000;
  let stillSaid = "";
  const tick = setInterval(() => {
    paintOp();
    if (!run.resolve) return;
    const silentFor = Date.now() - (run.heardAt || 0);
    if (silentFor <= SILENT_MS) return;
    const item = run.items[run.index];
    if (item?.recycle) {
      if (stillSaid !== item.path) {
        stillSaid = item.path;
        window.wintWork?.updateWork(key, `Still moving ${item.name} to the Recycle Bin…`);
      }
      return;
    }
    const lost = run.resolve;
    run.resolve = null;
    run.stopping = true;
    run.lostTrack = Math.round(SILENT_MS / 1000);
    lostDeletes.set(run.token, { run, batchStart: run.batchStart });
    invoke("explorer_delete_cancel", { token: run.token }).catch(() => {});
    const batch = run.items.slice(run.batchStart, run.sent);
    lost({
      results: batch.map(() => ({ error: `No word from the delete for ${run.lostTrack} seconds, so WinT stopped waiting. It may still have finished - check the folder.` })),
      stopped: true,
    });
  }, 1000);
  try {
    while (run.sent < run.items.length && !run.stopping) {
      const batch = run.items.slice(run.sent);
      run.batchStart = run.sent;
      run.sent = run.items.length;
      run.index = run.batchStart;
      run.itemStartedAt = Date.now();
      run.progress = null;
      run.heardAt = Date.now();
      run.token = mintInstance();
      const outcome = await new Promise((resolve) => {
        run.resolve = resolve;
        invoke("explorer_delete_start", { token: run.token, items: batch.map(({ path, recycle: bin }) => ({ path, recycle: bin })) })
          .catch((error) => resolve({ results: batch.map((item) => ({ path: item.path, error: String(error) })), stopped: false }));
      });
      run.resolve = null;
      (outcome.results || []).forEach((result, offset) => {
        const item = run.items[run.batchStart + offset];
        if (!item) return;
        item.done = true;
        item.error = result.error || "";
        if (!item.error) forgetDeleted(item.path);
      });
      if (outcome.stopped) run.stopped = true;
      dirty();
    }
  } finally {
    clearInterval(tick);
    for (const item of run.items) {
      if (!item.done) { item.done = true; item.error = item.error || "Stopped before it started."; }
    }
    run.running = false;
    run.finishedAt = Date.now();
    window.wintWork?.endWork(key);
    if (run.lostTrack) note(`Lost track of the delete after ${run.lostTrack} seconds with no word from it - check the folder`);
    announce(run.items.map((item) => parentOf(item.path)));
    dirty();
  }
  // A clean run says so briefly and gets out of the way; one that left
  // something behind stays until it is dismissed, because that is the line
  // the user needs to read.
  if (!run.items.some((item) => item.error)) {
    fx.opTimer = setTimeout(() => { if (fx.op === run) { fx.op = null; dirty(); } }, 5000);
  }
}

function deleteProgress(payload) {
  const run = fx.op;
  if (!run?.running || payload?.token !== run.token) return;
  run.heardAt = Date.now();
  const index = run.batchStart + (payload.item || 0);
  // A new item moves the "Deleting…" tag in the list, which only a repaint
  // can do; everything else in a progress event is the strip's alone.
  if (index !== run.index) { run.index = index; run.itemStartedAt = Date.now(); dirty(); }
  run.progress = payload;
  const item = run.items[run.index];
  if (item) window.wintWork?.updateWork("explorer-delete", opWorkLine(run, item, payload));
  paintOp();
}

/** Batches the watchdog gave up on, by token, in case their `done` arrives
 *  after all. */
const lostDeletes = new Map();

function deleteDone(payload) {
  const lost = lostDeletes.get(payload?.token);
  if (lost) {
    // Late, but the truth: what actually became of each item replaces the
    // "no word" guess the watchdog wrote.
    lostDeletes.delete(payload.token);
    const { run, batchStart } = lost;
    (payload.results || []).forEach((result, offset) => {
      const item = run.items[batchStart + offset];
      if (!item) return;
      item.done = true;
      item.error = result.error || "";
      if (!item.error) forgetDeleted(item.path);
    });
    announce(run.items.map((item) => parentOf(item.path)));
    note("The delete WinT had lost track of has reported back");
    if (fx.op === run) paintOp();
    dirty();
    return;
  }
  const run = fx.op;
  if (!run?.resolve || payload?.token !== run.token) return;
  run.resolve(payload);
}

function stopDelete() {
  const run = fx.op;
  if (!run?.running || run.stopping) return;
  run.stopping = true;
  if (run.token) invoke("explorer_delete_cancel", { token: run.token }).catch(() => {});
  paintOp();
}

/** A bookmark pointing at a folder that has just gone is a dead row, so it
 *  leaves with the folder rather than waiting to fail on the next click. */
function forgetDeleted(path) {
  const orphaned = fx.bookmarks.filter((mark) => same(path, mark));
  if (orphaned.length) setBookmarks(fx.bookmarks.filter((mark) => !orphaned.includes(mark)));
  fx.thumbs.delete(path); fx.tree.delete(path); fx.open.delete(path);
  patchSearch([path]);
  if (fx.listing?.entries) fx.listing.entries = fx.listing.entries.filter((entry) => !same(entry.path, path));
}

/** Paths a running delete has not finished with. */
function deletingNow() {
  const run = fx.op;
  if (!run?.running) return new Map();
  // Everything after the item under way is waiting, whether it was in the
  // first request or added while it ran - the row has to say which, or a
  // second delete looks like it was never taken.
  return new Map(run.items
    .map((item, index) => [item, index])
    .filter(([item]) => !item.done)
    .map(([item, index]) => [normal(item.path), index === run.index ? "now" : "queued"]));
}

const many = (n) => Number(n || 0).toLocaleString();

/** What the status bar says, which has room for one short line. */
function opWorkLine(run, item, p) {
  const of = run.items.length > 1 ? `${run.index + 1} / ${run.items.length} · ` : "";
  if (item.recycle) return `${of}${item.name} to the Recycle Bin`;
  if (p?.phase === "counting") return `${of}Counting ${item.name} · ${many(p.filesTotal)} files`;
  if (p?.filesTotal) return `${of}${item.name} · ${many(p.filesDone)} / ${many(p.filesTotal)} files`;
  return `${of}${item.name}`;
}

/** The file under way, from the item's own folder down, so the column spends
 *  its width on the part that changes. */
function opCurrent(item, current) {
  if (!current) return "";
  const base = String(item.path).replace(/\\+$/, "");
  return current.toLowerCase().startsWith(base.toLowerCase()) ? item.name + current.slice(base.length) : current;
}

function opStatus() {
  const run = fx.op;
  if (!run) return "";
  const total = run.items.length;
  const dismiss = `<button class="fx-chip clear" type="button" data-fx-op-dismiss title="Dismiss">${icon("close")}</button>`;
  if (run.running) {
    const item = run.items[run.index] || run.items[0];
    const p = run.progress && run.batchStart + (run.progress.item || 0) === run.index ? run.progress : null;
    const seconds = Math.floor((Date.now() - run.itemStartedAt) / 1000);
    const elapsed = seconds >= 2 ? ` · ${seconds} s` : "";
    const of = total > 1 ? `<b>${run.index + 1} / ${total}</b> · ` : "";
    let line;
    let share = 0;
    if (item.recycle) {
      // Windows says nothing while it moves an item whole; past half a
      // minute the line says the wait is expected rather than stuck.
      const quiet = run.resolve && Date.now() - (run.heardAt || 0) > 30000;
      line = `${of}${quiet ? "Still moving" : "Moving"} <b>${esc(item.name)}</b> to the Recycle Bin${quiet ? "…" : ""}${elapsed}`;
    } else if (!p || p.phase === "counting") {
      line = `${of}Counting files in <b>${esc(item.name)}</b>${p?.filesTotal ? ` · ${many(p.filesTotal)} so far` : ""}`;
    } else {
      share = p.bytesTotal ? p.bytesDone / p.bytesTotal : p.filesTotal ? p.filesDone / p.filesTotal : 0;
      line = `${of}Deleting <b>${esc(item.name)}</b> · <b>${many(p.filesDone)} / ${many(p.filesTotal)}</b> files${p.bytesTotal ? ` · ${bytes(p.bytesDone)} of ${bytes(p.bytesTotal)}` : ""}`;
    }
    const pct = Math.min(100, Math.round((run.index + share) / total * 100));
    const waiting = run.items.filter((other, index) => !other.done && index > run.index).length;
    if (waiting) line += ` · <b>${many(waiting)} more queued</b>`;
    const current = opCurrent(item, p?.current);
    const stop = run.stopping
      ? `<button class="fx-chip clear" type="button" disabled>${icon("hourglass_top")}Stopping…</button>`
      : `<button class="fx-chip clear" type="button" data-fx-op-stop title="Stop after the file under way">${icon("stop_circle")}Stop</button>`;
    return `<i class="fx-op-fill" style="width:${pct}%"></i><i class="fx-spin">${icon("progress_activity")}</i>
      <span class="fx-op-text"><span>${line}</span>${current ? `<small class="fx-op-current mono" title="${esc(p.current)}"><bdi>${esc(current)}</bdi></small>` : ""}</span>${stop}`;
  }
  const failed = run.items.filter((item) => item.error);
  const ok = run.items.filter((item) => !item.error);
  const binned = ok.filter((item) => item.recycle).length;
  const gone = ok.length - binned;
  const took = (run.finishedAt - run.startedAt) >= 1000 ? ` · ${((run.finishedAt - run.startedAt) / 1000).toFixed(1)} s` : "";
  const what = [
    binned ? `${total === 1 ? `<b>${esc(ok[0].name)}</b>` : many(binned)} moved to the Recycle Bin` : "",
    gone ? `${total === 1 ? `<b>${esc(ok[0].name)}</b>` : many(gone)} deleted` : "",
  ].filter(Boolean).join(", ");
  if (!failed.length) return `${icon("check_circle")}<span>${what}${took}</span>${dismiss}`;
  const lines = failed.map((item) => `<b>${esc(item.name)}</b> — ${esc(item.error)}`).join("<br>");
  const head = run.stopped ? "Stopped. " : "";
  return `${icon(run.stopped ? "stop_circle" : "error")}<span class="fx-op-why">${head}${what ? `${what}. ` : ""}${failed.length === 1 ? "Not deleted:" : `${failed.length} not deleted:`}<br>${lines}</span>${dismiss}`;
}

function paintOp() {
  const slot = fx.host?.querySelector("[data-fx-op]");
  if (slot) slot.innerHTML = opStatus();
}

// ------------------------------------------------- rename, copy, move, drag

/** Somewhere the tool may change: a real folder, not This PC or a zip. */
const writable = (path) => !!path && path !== THIS_PC && !isInsideZip(path);
const nameOf = (path) => segments(path).slice(-1)[0]?.name || path;
const parentOf = (path) => String(path || "").replace(/\\+$/, "").replace(/\\[^\\]*$/, "") || path;

/** A short line in the status bar for an answer that needs no dialog. */
function note(message) {
  window.wintWork?.beginWork("explorer-note", message);
  setTimeout(() => window.wintWork?.endWork("explorer-note"), 4000);
}

/** Tell every Files window which folders just changed, this one included, so
 *  a move from one window to another empties the first and fills the second. */
function announce(dirs) {
  const unique = [...new Set(dirs.filter(Boolean))];
  const event = window.__TAURI__.event;
  if (event?.emit) event.emit("explorer-changed", { dirs: unique }).catch(() => changed(unique));
  else changed(unique);
}

function changed(dirs) {
  for (const dir of dirs) fx.tree.delete(dir);
  if (fx.search) return dirty();
  if (fx.path !== THIS_PC && dirs.some((dir) => same(dir, fx.path))) {
    // Quietly: this folder is already on screen, and something moving in or
    // out of it is no reason to blank the list back to skeletons - the rows
    // that did not change must not move under the pointer that just dropped.
    openFolder(fx.path, { push: false, keepFilter: true, quiet: true, focusPath: fx.pendingFocus || null });
  } else dirty();
}

function startRename(path) {
  if (!writable(path) || !listed().some((entry) => same(entry.path, path))) return;
  const targets = selection().filter(writable);
  const batch = targets.length > 1 && targets.some((item) => same(item, path))
    ? [path, ...targets.filter((item) => !same(item, path))]
    : [path];
  const entry = listed().find((item) => same(item.path, path));
  const original = nameOf(path);
  const dot = entry && !entry.isDir ? original.lastIndexOf(".") : -1;
  fx.rename = { path, paths: batch, draft: batch.length > 1 && dot > 0 ? original.slice(0, dot) : original, fresh: true };
  dirty();
}

async function commitRename() {
  const rename = fx.rename;
  if (!rename) return;
  fx.rename = null;
  const draft = rename.draft.trim();
  if (!draft || (rename.paths.length === 1 && draft === nameOf(rename.path))) return void dirty();
  const batch = rename.paths.length > 1;
  window.wintWork?.beginWork("explorer-rename", batch ? `Renaming ${rename.paths.length} items` : `Renaming ${nameOf(rename.path)}`);
  try {
    const renamedPaths = batch
      ? await invoke("explorer_rename_many", { paths: rename.paths, base: draft })
      : [await invoke("explorer_rename", { path: rename.path, newName: draft })];
    const renamed = renamedPaths[0];
    const marked = fx.bookmarks.findIndex((mark) => same(mark, rename.path));
    if (marked >= 0) setBookmarks(fx.bookmarks.map((mark, index) => (index === marked ? renamed : mark)));
    fx.selectedPaths = new Set(renamedPaths);
    fx.selected = renamed;
    for (const path of rename.paths) fx.thumbs.delete(path);
    patchSearch([], new Map(rename.paths.map((path, index) => [normal(path), renamedPaths[index]]).filter(([, next]) => next)));
    fx.pendingFocus = renamed;
    announce([...new Set(rename.paths.map(parentOf))]);
  } catch (error) {
    note(String(error));
    dirty();
  } finally {
    window.wintWork?.endWork("explorer-rename");
  }
}

async function newFolder() {
  if (!writable(fx.path) || fx.search) return;
  window.wintWork?.beginWork("explorer-new-folder", "Making a new folder");
  try {
    const path = await invoke("explorer_new_folder", { dir: fx.path });
    // It lands in rename, the way a new folder does in Windows Explorer.
    fx.rename = { path, draft: nameOf(path), fresh: true };
    fx.pendingFocus = path;
    announce([fx.path]);
  } catch (error) {
    note(String(error));
  } finally {
    window.wintWork?.endWork("explorer-new-folder");
  }
}

/** Cut and copy go through the Windows clipboard, so a file copied here
 *  pastes in Windows Explorer and the other way round. */
async function toClipboard(paths, cut) {
  const targets = paths.filter(writable);
  if (!targets.length) return;
  try {
    await invoke("explorer_clipboard_set", { paths: targets, cut });
    fx.cut = cut ? targets : [];
    dirty();
    note(`${cut ? "Cut" : "Copied"} ${targets.length === 1 ? nameOf(targets[0]) : `${targets.length} items`}`);
  } catch (error) {
    note(String(error));
  }
}

async function paste(dest = fx.path) {
  if (fx.search && same(dest, fx.path)) return note("Open a folder to paste into it");
  if (!writable(dest)) return;
  // Reading the clipboard is a round trip through the Windows shell, which
  // can take a moment when another program holds the clipboard open. The
  // status bar says so from the click, rather than nothing until the copy
  // line appears.
  let clip = null;
  window.wintWork?.beginWork("explorer-paste", "Reading the clipboard");
  try { clip = await invoke("explorer_clipboard_get"); } catch (error) { return note(String(error)); } finally { window.wintWork?.endWork("explorer-paste"); }
  if (!clip?.paths?.length) return note("There are no files on the clipboard");
  await transfer(clip.paths, dest, !clip.cut);
  if (clip.cut) fx.cut = [];
}

/** Explorer's rule for a plain drop: the same drive moves, another drive copies. */
const sameDrive = (a, b) => String(a).slice(0, 2).toLowerCase() === String(b).slice(0, 2).toLowerCase();

async function transfer(paths, dest, copy) {
  if (!writable(dest) || !paths.length) return;
  const what = paths.length === 1 ? nameOf(paths[0]) : `${paths.length} items`;
  window.wintWork?.beginWork("explorer-transfer", `${copy ? "Copying" : "Moving"} ${what} to ${nameOf(dest)}`);
  try {
    await invoke("explorer_transfer", { paths, dest, copy });
  } catch (error) {
    note(String(error));
  } finally {
    window.wintWork?.endWork("explorer-transfer");
    announce([dest, ...(copy ? [] : paths.map(parentOf))]);
  }
}

/** The folder under a point: a folder row, a tree node or a crumb - otherwise
 *  the folder that is open. */
function dropTarget(x, y) {
  const hit = document.elementFromPoint(x, y);
  if (!hit || !fx.host?.contains(hit)) return null;
  const row = hit.closest('[data-fx-item][data-fx-dir="true"]');
  if (row && !listed().some((entry) => same(entry.path, row.dataset.fxItem) && entry.isArchive)) {
    return { el: row, path: row.dataset.fxItem };
  }
  const node = hit.closest("[data-fx-open]");
  if (node && writable(asPath(node.dataset.fxOpen)) && !isZipRoot(asPath(node.dataset.fxOpen))) {
    return { el: node, path: asPath(node.dataset.fxOpen) };
  }
  return writable(fx.path) && !isZipRoot(fx.path) && !fx.search ? { el: null, path: fx.path } : null;
}

function paintDrop(target) {
  for (const el of fx.host?.querySelectorAll(".fx-drop") || []) el.classList.remove("fx-drop");
  if (target) (target.el || fx.host.querySelector(".fx-rows"))?.classList.add("fx-drop");
}

/** Files dropped from anywhere - another Files window, Windows Explorer, the
 *  desktop - arrive as Tauri drag-drop events with physical coordinates. */
function listenForDrops() {
  const webview = window.__TAURI__.webview?.getCurrentWebview?.();
  if (!webview?.onDragDropEvent) return;
  webview.onDragDropEvent(({ payload }) => {
    if (!fx.host?.isConnected || !fx.host.offsetParent) return;
    const scale = window.devicePixelRatio || 1;
    const at = payload.position ? dropTarget(payload.position.x / scale, payload.position.y / scale) : null;
    if (payload.type === "enter" || payload.type === "over") return paintDrop(at);
    paintDrop(null);
    if (payload.type !== "drop" || !at || !payload.paths?.length) return;
    transfer(payload.paths, at.path, !payload.paths.every((path) => sameDrive(path, at.path)));
  }).catch(() => {});
}

/** Dragging a row hands it to Windows as a real file drag once the pointer
 *  has moved a few pixels with the button held. */
let dragFrom = null;
let dragJustEnded = 0;
function watchDrag(event) {
  const row = event.target.closest("[data-fx-item]");
  if (event.button !== 0 || !row || event.target.closest(".fx-rename, button") || !writable(row.dataset.fxItem)) return;
  dragFrom = { x: event.clientX, y: event.clientY, path: row.dataset.fxItem };
}
async function maybeDrag(event) {
  if (!dragFrom) return;
  if (!(event.buttons & 1)) { dragFrom = null; return; }
  if (Math.hypot(event.clientX - dragFrom.x, event.clientY - dragFrom.y) < 6) return;
  const { path } = dragFrom;
  const paths = selection().some((item) => same(item, path)) ? selection() : [path];
  dragFrom = null;
  // A drag hands the pointer to Windows, which draws its own cursor and tells
  // this window nothing until it is over. The line says the gesture was taken,
  // so a drag that never starts is visibly different from one nobody accepted.
  note(paths.length === 1 ? `Dragging ${nameOf(paths[0])}` : `Dragging ${paths.length} items`);
  try {
    // Explorer often moves without saying so, so the folder is always re-read.
    const effect = await invoke("explorer_drag_out", { paths });
    announce(paths.map(parentOf));
    if (effect === "none") note("Nothing accepted the drop.");
  } catch (error) {
    note(String(error));
  } finally {
    dragJustEnded = Date.now();
  }
}

/** Rubber-band selection. Pressing on blank space - or on a row that is not
 *  part of the current selection - and dragging paints a rectangle over the
 *  list; every row it touches is selected while the pointer moves. Pressing on
 *  a row never starts one - that gesture belongs to dragging the files out -
 *  so blank space is what tells the two apart, without a modifier.
 *
 *  The list is virtualised, so which rows the rectangle covers is worked out
 *  from the row height and the scroll offset, never from the DOM - rows far
 *  outside the viewport have no element to measure. */
let marquee = null;
let marqueeFrame = 0;

function rowBodyTop(rows) {
  const body = rows.querySelector(".fx-row-body");
  if (!body) return 0;
  return body.getBoundingClientRect().top - rows.getBoundingClientRect().top + rows.scrollTop;
}

function watchMarquee(event) {
  if (event.button !== 0 || !fx.host || atDrives() || fx.rename) return;
  if (event.target.closest("button, input, .fx-rename, .fx-row.head")) return;
  const rows = fx.host.querySelector(".fx-rows");
  // Anywhere in the scroller counts, including the blank space under the
  // last row - on a tall window that gap is the easiest place to start.
  if (!rows || !rows.contains(event.target)) return;
  // Pressing on a row always means "drag these out", whether or not it was
  // selected first - that is the only way a file leaves this window, and a
  // rectangle that started on a row would take the gesture away from it. The
  // rectangle belongs to blank space: between the rows and under the last one.
  if (event.target.closest("[data-fx-item]")) return;
  const rect = rows.getBoundingClientRect();
  marquee = {
    rows,
    rect,
    base: event.ctrlKey || event.shiftKey ? new Set(fx.selectedPaths) : new Set(),
    x: event.clientX - rect.left + rows.scrollLeft,
    y: event.clientY - rect.top + rows.scrollTop,
    clientX: event.clientX,
    clientY: event.clientY,
    pointerId: event.pointerId,
    live: false,
    box: null,
  };
  // Whichever gesture the pointer turns into, it cannot be both. Blank space
  // never arms a file drag, so this only makes that certain.
  dragFrom = null;
}

function maybeMarquee(event) {
  if (!marquee) return;
  if (!(event.buttons & 1)) { endMarquee(); return; }
  marquee.clientX = event.clientX;
  marquee.clientY = event.clientY;
  if (!marquee.live) {
    const { rows, rect } = marquee;
    const fromX = rect.left + marquee.x - rows.scrollLeft;
    const fromY = rect.top + marquee.y - rows.scrollTop;
    if (Math.hypot(event.clientX - fromX, event.clientY - fromY) < 6) return;
    marquee.live = true;
    // A rectangle and a file drag can never both be running.
    dragFrom = null;
    marquee.box = document.createElement("div");
    marquee.box.className = "fx-marquee";
    rows.appendChild(marquee.box);
    document.body.classList.add("fx-marqueeing");
    try { rows.setPointerCapture(marquee.pointerId); } catch (_) { /* no capture, no harm */ }
  }
  event.preventDefault();
  paintMarquee();
  autoScrollMarquee();
}

function paintMarquee() {
  if (!marquee?.live) return;
  const { rows, rect } = marquee;
  const x = Math.max(0, Math.min(rows.scrollWidth, marquee.clientX - rect.left + rows.scrollLeft));
  const y = Math.max(0, Math.min(rows.scrollHeight, marquee.clientY - rect.top + rows.scrollTop));
  const left = Math.min(marquee.x, x);
  const top = Math.min(marquee.y, y);
  const height = Math.abs(y - marquee.y);
  marquee.box.style.transform = `translate(${left}px,${top}px)`;
  marquee.box.style.width = `${Math.abs(x - marquee.x)}px`;
  marquee.box.style.height = `${height}px`;

  const shown = visible().shown;
  const rowHeight = fx.thumbsOn ? THUMB_ROW_PX : ROW_PX;
  const bodyTop = rowBodyTop(rows);
  const first = Math.floor((top - bodyTop) / rowHeight);
  const last = Math.floor((top + height - bodyTop) / rowHeight);
  const picked = new Set(marquee.base);
  for (let index = Math.max(0, first); index <= Math.min(shown.length - 1, last); index += 1) {
    picked.add(shown[index].path);
  }
  fx.selectedPaths = picked;
  fx.selected = [...picked].slice(-1)[0] || "";
  fx.selectionAnchor = fx.selected;
  paintSelection();
}

/** Dragging past the top or bottom edge keeps the list moving, so a rectangle
 *  can reach rows that were never on screen when it started. */
function autoScrollMarquee() {
  cancelAnimationFrame(marqueeFrame);
  if (!marquee?.live) return;
  const { rows, rect } = marquee;
  const above = rect.top + 24 - marquee.clientY;
  const below = marquee.clientY - (rect.bottom - 24);
  const step = above > 0 ? -Math.min(24, above) : below > 0 ? Math.min(24, below) : 0;
  if (!step) return;
  marqueeFrame = requestAnimationFrame(() => {
    if (!marquee?.live) return;
    rows.scrollTop = Math.max(0, Math.min(rows.scrollHeight - rows.clientHeight, rows.scrollTop + step));
    paintVirtualRows(rows);
    paintMarquee();
    autoScrollMarquee();
  });
}

function endMarquee() {
  cancelAnimationFrame(marqueeFrame);
  if (!marquee) return;
  const { live, box, rows, pointerId } = marquee;
  marquee = null;
  // The capture is released even when the rectangle never went live: a pointer
  // still captured by the scroller retargets every later press to it, and a
  // press that cannot name its row can never start a file drag.
  try { rows.releasePointerCapture(pointerId); } catch (_) { /* already gone */ }
  if (!live) return;
  box?.remove();
  document.body.classList.remove("fx-marqueeing");
  // The release that ends a rectangle is not a click on the row underneath.
  dragJustEnded = Date.now();
  if (fx.previewPane) {
    fx.previewUrl = ""; fx.previewText = null;
    fx.previewLoading = false;
    paintPreview();
    loadPreview();
  }
}

/** Rows use the same selection model as Windows Explorer: one click selects,
 *  while double-click or Enter activates the selected item. */
function selection() { return [...fx.selectedPaths]; }

function select(path, { add = false, range = false } = {}) {
  const shown = visible().shown;
  // Shift extends from the anchor, and the anchor is wherever the selection
  // last started. Keyboard selection in a folder nobody has clicked in yet has
  // no anchor at all, so the current row stands in for one - otherwise the
  // first Shift+Page Down would pick a single row instead of a block.
  const anchor = fx.selectionAnchor || fx.selected;
  if (range && anchor) {
    const from = shown.findIndex((entry) => same(entry.path, anchor));
    const to = shown.findIndex((entry) => same(entry.path, path));
    if (from >= 0 && to >= 0) {
      if (!add) fx.selectedPaths.clear();
      for (const entry of shown.slice(Math.min(from, to), Math.max(from, to) + 1)) fx.selectedPaths.add(entry.path);
    }
  } else if (add) {
    const existing = selection().find((item) => same(item, path));
    if (existing) fx.selectedPaths.delete(existing);
    else fx.selectedPaths.add(path);
    fx.selectionAnchor = path;
  } else {
    fx.selectedPaths = new Set([path]);
    fx.selectionAnchor = path;
  }
  fx.selected = selection().find((item) => same(item, path)) || selection().slice(-1)[0] || "";
  fx.previewUrl = ""; fx.previewText = null;
  // Selection and preview update in place. A full render would rebuild the
  // list and jump the scroll back to the top - painful in a long zip.
  paintSelection();
  if (fx.previewPane) {
    const entry = listed().find((item) => same(item.path, path));
    fx.previewLoading = !!(entry && previewable(entry));
    paintPreview();
    loadPreview();
  }
}

function focusRowAt(index, { range = false, keep = false } = {}) {
  const shown = visible().shown;
  if (!shown.length) return;
  const target = shown[Math.max(0, Math.min(shown.length - 1, index))];
  select(target.path, { add: keep, range });
  const rows = fx.host?.querySelector(".fx-rows");
  if (!rows) return;
  const rowHeight = fx.thumbsOn ? THUMB_ROW_PX : ROW_PX;
  const top = shown.indexOf(target) * rowHeight;
  if (top < rows.scrollTop) rows.scrollTop = top;
  else if (top + rowHeight > rows.scrollTop + rows.clientHeight) rows.scrollTop = top + rowHeight - rows.clientHeight;
  // A jump of a hundred rows in a long folder lands outside the rows the
  // virtual window is holding, and focusing a row that is not there yet drops
  // the keyboard back to the page - the next key press would go nowhere. So
  // the window is repainted for the new scroll position first, and only then
  // is the row focused.
  paintVirtualRows(rows, { now: true });
  requestAnimationFrame(() => fx.host?.querySelector(`[data-fx-item="${CSS.escape(target.path)}"]`)?.focus());
}

let previewToken = 0;

async function loadPreview() {
  const path = fx.selected;
  if (!fx.previewPane || !path) return;
  const entry = listed().find((item) => same(item.path, path));
  if (!entry || !previewable(entry)) return;
  const token = ++previewToken;
  fx.previewLoading = true;
  paintPreview();
  if (isTextual(entry)) {
    window.wintWork?.beginWork("explorer-preview", `Reading ${entry.name}`);
    let text = null;
    try { text = await invoke("explorer_text_preview", { path }); }
    catch (error) { text = { error: String(error) }; }
    finally { if (token === previewToken) window.wintWork?.endWork("explorer-preview"); }
    if (token !== previewToken) return;
    fx.previewText = text;
    fx.previewLoading = false;
    paintPreview();
    return;
  }
  // Making a preview reads the whole file and rescales it, which on a big
  // picture or a slow drive is long enough to look like nothing happened.
  window.wintWork?.beginWork("explorer-preview", `Making a preview of ${entry.name}`);
  let url = "";
  try { url = (await invoke("explorer_thumbnail", { path, size: PREVIEW_PX })) || ""; }
  catch (_) { url = ""; }
  finally { if (token === previewToken) window.wintWork?.endWork("explorer-preview"); }
  if (token !== previewToken) return;
  fx.previewUrl = url;
  fx.previewLoading = false;
  paintPreview();
}

function paintSelection() {
  if (!fx.host) return;
  const picks = new Set(selection().map(normal));
  for (const row of fx.host.querySelectorAll(".fx-row[data-fx-item]")) {
    const picked = picks.has(normal(row.dataset.fxItem));
    row.classList.toggle("picked", picked);
    row.setAttribute("aria-selected", String(picked));
    row.tabIndex = same(row.dataset.fxItem, fx.selected) ? 0 : -1;
  }
  const summary = fx.host.querySelector("[data-fx-summary]");
  if (summary && !atDrives() && !readingFolder()) {
    summary.textContent = summaryText();
  }
}

function summaryText() {
  const { shown, total } = visible();
  const noun = fx.search ? (shown.length === 1 ? "match" : "matches") : (shown.length === 1 ? "item" : "items");
  return `${shown.length.toLocaleString()}${shown.length === total ? "" : ` of ${total.toLocaleString()}`} ${noun}${selection().length ? ` · ${selection().length} selected` : ""}`;
}

/** Select a row by path and scroll it into view. Used when Back/Up returns to
 *  a folder: the child you had opened is the anchor, not a pixel offset. */
function applyPendingFocus() {
  if (!fx.pendingFocus || !fx.host || readingFolder()) return;
  const path = fx.pendingFocus;
  const shown = visible().shown;
  // By index, not by element: in a long folder the row is very likely one of
  // the thousands the virtual window is not holding, and looking for it in the
  // DOM would simply not find it.
  const index = shown.findIndex((entry) => same(entry.path, path));
  fx.pendingFocus = "";
  if (index < 0) return;
  fx.selected = path;
  fx.selectedPaths = new Set([path]);
  fx.selectionAnchor = path;
  const rows = fx.host.querySelector(".fx-rows");
  const rowHeight = fx.thumbsOn ? THUMB_ROW_PX : ROW_PX;
  const top = index * rowHeight;
  // The remembered offset has usually put the folder back where it was, and
  // the child is on screen already - then nothing moves. Only when it is not
  // does the list go and find it, and then it lands in the middle rather than
  // just inside the edge, so what was around it comes back with it.
  if (rows && (top < rows.scrollTop || top + rowHeight > rows.scrollTop + rows.clientHeight)) {
    rows.scrollTop = Math.max(0, top - Math.max(0, Math.floor((rows.clientHeight - rowHeight) / 2)));
    fx.scrollTop = rows.scrollTop;
    paintVirtualRows(rows, { now: true });
  }
  paintSelection();
}

function paintPreview() {
  if (!fx.host || !fx.previewPane) return;
  const pane = fx.host.querySelector(".fx-preview");
  if (!pane) {
    dirty();
    return;
  }
  pane.outerHTML = renderPreviewPane();
}

function togglePreviewPane() {
  fx.previewPane = !fx.previewPane;
  rememberLayout();
  dirty();
  if (fx.previewPane) loadPreview();
  else { previewToken += 1; fx.previewUrl = ""; fx.previewText = null; }
}

function renderPreviewPane() {
  const entry = listed().find((item) => same(item.path, fx.selected));
  if (!entry) {
    return `<aside class="fx-preview" aria-label="Preview"><div class="fx-preview-empty">${icon("imagesmode")}<p>Pick a picture or a text file in the list to see it here.</p></div></aside>`;
  }
  const showable = previewable(entry);
  const text = fx.previewText;
  const body = !showable
    ? `<div class="fx-preview-empty">${icon(kindById(kindOf(entry)).icon)}<p>There is no preview for this kind of file.</p></div>`
    : text?.error
      ? `<div class="fx-preview-empty">${icon("error")}<p>${esc(text.error)}</p></div>`
    : text?.binary
      ? `<div class="fx-preview-empty">${icon("data_object")}<p>This file is not plain text, so there is nothing readable to show.</p></div>`
    : text
      ? `<pre class="fx-preview-text">${esc(text.text) || `<span class="fx-preview-note">This file is empty.</span>`}${text.truncated ? `<span class="fx-preview-note">Only the start is shown - the whole file is ${bytes(entry.bytes)}.</span>` : ""}</pre>`
    : fx.previewUrl
      ? `<img class="fx-preview-image" src="${fx.previewUrl}" alt="${esc(entry.name)}">`
      : fx.previewLoading
        ? `<div class="fx-preview-making"><div class="fx-preview-frame"></div><p>${icon("progress_activity")}${isTextual(entry) ? "Reading" : "Making a preview of"} <b>${esc(entry.name)}</b>…</p></div>`
        : `<div class="fx-preview-empty">${icon("broken_image")}<p>Could not make a preview of this file.</p></div>`;
  return `<aside class="fx-preview" aria-label="Preview">
    <div class="fx-preview-stage${showable && text && !text.error && !text.binary ? " text" : ""}">${body}</div>
    <footer class="fx-preview-meta">
      <strong title="${esc(entry.name)}">${esc(entry.name)}</strong>
      <span>${esc(typeLabel(entry))} · ${bytes(entry.bytes)}</span>
      <span>${esc(when(entry.modified))}</span>
    </footer>
  </aside>`;
}

function toggleThumbs() {
  fx.thumbsOn = !fx.thumbsOn;
  rememberLayout();
  dirty();
  if (fx.thumbsOn) loadThumbs();
  else {
    // Stop whatever is still in flight: its rows are gone from the page, and
    // its results would only pile up unseen.
    thumbToken += 1;
    window.wintWork?.endWork("explorer-thumbs");
  }
}

function toggleKind(id) {
  if (fx.kinds.has(id)) fx.kinds.delete(id); else fx.kinds.add(id);
  dirty();
}

function toggleExt(ext) {
  if (fx.exts.has(ext)) fx.exts.delete(ext); else fx.exts.add(ext);
  dirty();
}

function clearFilters() {
  fx.kinds.clear();
  fx.exts.clear();
  // During a search the box is the query, not a filter on top of it.
  if (!fx.search) fx.filter = "";
  dirty();
}

function sortBy(column) {
  if (fx.sort === column) fx.desc = !fx.desc;
  else { fx.sort = column; fx.desc = column === "size" || column === "modified"; }
  rememberLayout();
  dirty();
}

// ----------------------------------------------------------------- render

function branchRows(path, depth) {
  if (!fx.open.has(path)) return "";
  const branch = fx.tree.get(path);
  if (!branch || (branch.loading && !branch.entries.length)) {
    // A branch still being read draws named skeletons rather than nothing, so
    // it is obvious the arrow worked and the folders are on their way.
    return `<div class="fx-note" style="--depth:${depth}">${icon("progress_activity")}Reading folders…</div>`;
  }
  if (branch.error) return `<div class="fx-note bad" style="--depth:${depth}">${icon("lock")}${esc(branch.error)}</div>`;
  const rows = branch.entries.filter((entry) => fx.showHidden || !entry.hidden);
  if (!rows.length) return `<div class="fx-note" style="--depth:${depth}">No folders in here</div>`;
  return rows.map((entry) => nodeRow(entry, depth)).join("");
}

function nodeRow(entry, depth) {
  const open = fx.open.has(entry.path);
  const here = same(fx.path, entry.path);
  const glyph = entry.isArchive
    ? "folder_zip"
    : open || here ? "folder_open" : "folder";
  return `<div class="fx-node${here ? " on" : ""}${entry.hidden ? " dim" : ""}" style="--depth:${depth}">
    <button class="fx-twist${entry.hasChildren ? "" : " leaf"}" type="button" data-fx-twist="${esc(entry.path)}" aria-expanded="${open}" aria-label="${open ? "Collapse" : "Expand"} ${esc(entry.name)}" tabindex="-1">${entry.hasChildren ? icon(open ? "expand_more" : "chevron_right") : ""}</button>
    <button class="fx-node-btn" type="button" data-fx-open="${esc(entry.path)}" title="${esc(entry.path)}">${icon(glyph)}<span>${esc(entry.name)}</span></button>
  </div>${branchRows(entry.path, depth + 1)}`;
}

function driveRow(root) {
  const open = fx.open.has(root.path);
  const here = same(fx.path, root.path);
  const used = root.totalBytes ? ((root.totalBytes - root.freeBytes) / root.totalBytes) * 100 : 0;
  return `<div class="fx-node${here ? " on" : ""}" style="--depth:1">
    <button class="fx-twist" type="button" data-fx-twist="${esc(root.path)}" aria-expanded="${open}" aria-label="${open ? "Collapse" : "Expand"} ${esc(root.label)}" tabindex="-1">${icon(open ? "expand_more" : "chevron_right")}</button>
    <button class="fx-node-btn" type="button" data-fx-open="${esc(root.path)}" title="${esc(root.path)}">${icon(root.icon)}<span>${esc(root.label)}</span>${root.totalBytes ? `<i class="fx-gauge" title="${bytes(root.freeBytes)} free of ${bytes(root.totalBytes)}"><em style="width:${used.toFixed(1)}%"></em></i>` : ""}</button>
  </div>${branchRows(root.path, 2)}`;
}

function renderTree() {
  if (fx.loadingRoots && !fx.roots.length) return `<div class="fx-note" style="--depth:0">${icon("progress_activity")}Reading drives…</div>`;
  const open = fx.open.has(THIS_PC);
  const here = fx.path === THIS_PC;
  const drives = fx.loadingRoots && !fx.roots.length
    ? `<div class="fx-note" style="--depth:1">${icon("progress_activity")}Reading drives…</div>`
    : fx.roots.length
      ? fx.roots.map(driveRow).join("")
      : `<div class="fx-note bad" style="--depth:1">${esc(fx.rootsError || "No drives were found.")}</div>`;
  return `<div class="fx-node${here ? " on" : ""}" style="--depth:0">
      <button class="fx-twist" type="button" data-fx-twist="${THIS_PC_KEY}" aria-expanded="${open}" aria-label="${open ? "Collapse" : "Expand"} This PC" tabindex="-1">${icon(open ? "expand_more" : "chevron_right")}</button>
      <button class="fx-node-btn" type="button" data-fx-open="${THIS_PC_KEY}" title="Every drive on this machine">${icon("computer")}<span>This PC</span></button>
    </div>${open ? drives : ""}`;
}

/** Bookmarks sit in their own section under the tree rather than among the
 *  drives: they are shortcuts to somewhere already in the tree, and mixing the
 *  two would put the same folder on screen twice with no way to tell which
 *  one you are looking at. */
function renderBookmarks() {
  const rows = fx.bookmarks.map((path) => {
    const here = same(fx.path, path);
    const name = segments(path).slice(-1)[0]?.name || path;
    return `<div class="fx-node${here ? " on" : ""}" style="--depth:0">
      <button class="fx-node-btn" type="button" data-fx-open="${esc(path)}" data-fx-bookmarked="1" title="${esc(path)}">${icon("folder_special")}<span>${esc(name)}</span></button>
      <button class="fx-unpin" type="button" data-fx-unbookmark="${esc(path)}" title="Remove ${esc(name)} from bookmarks" aria-label="Remove ${esc(name)} from bookmarks">${icon("close")}</button>
    </div>`;
  }).join("");
  const canAdd = fx.path !== THIS_PC && fx.path && !isInsideZip(fx.path) && !fx.bookmarks.some((path) => same(path, fx.path));
  return `<div class="fx-marks">
    <div class="fx-tree-label">Bookmarks<button class="fx-mark-add" type="button" data-fx-bookmark title="Bookmark this folder" ${canAdd ? "" : "disabled"}>${icon("add")}</button></div>
    ${rows || `<p class="fx-marks-none">Open a folder and press + to keep it here.</p>`}
  </div>`;
}

function renderChips(counts) {
  const chips = KINDS.filter((kind) => counts.kinds.get(kind.id)).map((kind) => {
    const on = fx.kinds.has(kind.id);
    return `<button class="fx-chip${on ? " on" : ""}" type="button" data-fx-kind="${kind.id}" aria-pressed="${on}">${icon(kind.icon)}${kind.name}<b>${counts.kinds.get(kind.id)}</b></button>`;
  }).join("");
  if (chips || fx.search) return chips;
  // While the folder is still being read there is nothing to count yet, and
  // saying "empty" would be a lie that corrects itself a moment later.
  if (readingFolder()) return `<span class="fx-chip-none">${icon("progress_activity")}Reading this folder…</span>`;
  return `<span class="fx-chip-none">Nothing to filter — this folder is empty.</span>`;
}

function renderTypes(counts) {
  const rows = [...counts.exts.entries()]
    .sort((a, b) => b[1] - a[1] || plainCollator.compare(a[0], b[0]))
    .map(([ext, count]) => {
      const on = fx.exts.has(ext);
      const kind = kindById(KIND_OF.get(ext) || "other");
      return `<button class="fx-type${on ? " on" : ""}" type="button" data-fx-ext="${esc(ext)}" aria-pressed="${on}">
        <span class="fx-tick">${on ? icon("check") : ""}</span>${icon(kind.icon)}<strong>${ext === "—" ? "No extension" : `.${esc(ext)}`}</strong><b>${count}</b></button>`;
    }).join("");
  return `<div class="fx-types" role="group" aria-label="Filter by file extension">
    <header>Every extension ${fx.search ? "among the matches" : "in this folder"}<button class="fx-type-clear" type="button" data-fx-clear-ext ${fx.exts.size ? "" : "disabled"}>Clear</button></header>
    <div class="fx-type-list">${rows || `<p class="fx-type-empty">${readingFolder() ? "Reading this folder…" : "This folder holds no files, only folders."}</p>`}</div>
  </div>`;
}

function driveRows() {
  if (fx.loadingRoots && !fx.roots.length) {
    return Array.from({ length: 3 }, (_, index) => `<div class="fx-row skeleton" style="--i:${index}"><span class="fx-cell name"><i></i></span><span class="fx-cell type"><i></i></span><span class="fx-cell size"><i></i></span><span class="fx-cell modified"><i></i></span>${fx.createdColumn ? '<span class="fx-cell created"><i></i></span>' : ""}</div>`).join("");
  }
  if (!fx.roots.length) {
    return `<div class="fx-empty">${icon("hard_drive")}<strong>${esc(fx.rootsError || "No drives were found.")}</strong><button class="btn" type="button" data-fx-refresh>${icon("refresh")}Look again</button></div>`;
  }
  return fx.roots.map((root) => {
    const used = root.totalBytes ? ((root.totalBytes - root.freeBytes) / root.totalBytes) * 100 : 0;
    // A drive is worth showing as a bar: "743 GB" says nothing on its own,
    // while a bar three quarters full is the reason you opened this at all.
    return `<div class="fx-row dir drive" tabindex="0" role="row" data-fx-item="${esc(root.path)}" data-fx-dir="true" title="${esc(root.path)}">
      <span class="fx-cell name">${icon("hard_drive")}<strong>${esc(root.label)}</strong><i class="fx-gauge wide${used > 90 ? " full" : ""}"><em style="width:${used.toFixed(1)}%"></em></i></span>
      <span class="fx-cell type">Local disk</span>
      <span class="fx-cell size">${bytes(root.totalBytes)}</span>
      <span class="fx-cell modified">${bytes(root.freeBytes)} free</span>
      ${fx.createdColumn ? '<span class="fx-cell created"></span>' : ""}
    </div>`;
  }).join("");
}

/** A search with nothing to show yet says what it is doing, or - once it is
 *  done - that the name really is not there, and what else to try. */
function searchEmpty() {
  const search = fx.search;
  if (search.running) {
    const ghosts = Array.from({ length: 4 }, (_, index) => `<div class="fx-row skeleton" style="--i:${index}"><span class="fx-cell name"><i></i></span><span class="fx-cell where"><i></i></span><span class="fx-cell type"><i></i></span><span class="fx-cell size"><i></i></span><span class="fx-cell modified"><i></i></span>${fx.createdColumn ? '<span class="fx-cell created"><i></i></span>' : ""}</div>`).join("");
    return `${ghosts}<div class="fx-empty compact">${icon("manage_search")}<strong>Looking for “${esc(search.query)}” in every folder under ${esc(search.place)}</strong><p data-fx-search-empty>${esc(searchDetail(search))}</p></div>`;
  }
  if (search.entries.length) {
    return `<div class="fx-empty">${icon("filter_alt_off")}<strong>None of the ${search.entries.length.toLocaleString()} matches is of that type</strong><button class="btn" type="button" data-fx-clear>${icon("close")}Clear the type filter</button></div>`;
  }
  if (search.summary?.error) {
    return `<div class="fx-empty">${icon("error")}<strong>${esc(search.summary.error)}</strong><button class="btn" type="button" data-fx-close-search>${icon("arrow_back")}Back to the folder</button></div>`;
  }
  const hint = fx.showHidden ? "" : " Hidden and system folders were skipped - show hidden items to search them too.";
  return `<div class="fx-empty">${icon("search_off")}<strong>Nothing under ${esc(search.place)} is called “${esc(search.query)}”</strong><p>Every word you type must be in the name; * and ? match any text and any one letter.${hint}</p><button class="btn" type="button" data-fx-close-search>${icon("arrow_back")}Back to the folder</button></div>`;
}

/** The box filters the open folder as you type; Enter or the button beside it
 *  turns the same words into a search of every folder below. */
function renderSearch() {
  const search = fx.search;
  const tip = "Type to filter this folder. Enter searches every folder below it. Every word must be in the name; * and ? are wildcards. Ctrl+F";
  const placeholder = fx.path === THIS_PC ? "Search every drive" : "Filter · Enter searches below";
  const button = !search
    ? `<button class="fx-chip find" type="button" data-fx-find ${canSearch() ? "" : "disabled"} title="Find this name in every folder under ${esc(searchPlace())} (Enter)">${icon("manage_search")}${fx.path === THIS_PC ? "Search drives" : "Search subfolders"}</button>`
    : search.running
      ? `<button class="fx-chip find" type="button" data-fx-stop-search title="Stop searching and keep what was found">${icon("stop_circle")}Stop</button>`
      : `<button class="fx-chip find" type="button" data-fx-find title="Search ${esc(search.place)} again">${icon("refresh")}Again</button>`;
  return `<label class="fx-search${search ? " searching" : ""}" title="${tip}">${icon("search")}<input type="text" placeholder="${placeholder}" aria-label="Filter or search by name"></label>${button}`;
}

function renderRows(shown, scrollTop = 0, viewport = 700) {
  if (atDrives()) return driveRows();
  if (readingFolder()) {
    return Array.from({ length: 10 }, (_, index) => `<div class="fx-row skeleton" style="--i:${index}"><span class="fx-cell name"><i></i></span><span class="fx-cell type"><i></i></span><span class="fx-cell size"><i></i></span><span class="fx-cell modified"><i></i></span>${fx.createdColumn ? '<span class="fx-cell created"><i></i></span>' : ""}</div>`).join("");
  }
  if (fx.search && !shown.length) return searchEmpty();
  if (fx.error && !fx.search) {
    return `<div class="fx-empty">${icon("lock")}<strong>${esc(fx.error)}</strong><p>Pick another folder on the left, or hand this one to Windows Explorer.</p><button class="btn" type="button" data-fx-reveal="${esc(revealPath(fx.path))}">${icon("folder_open")}Open in Windows Explorer</button></div>`;
  }
  if (!fx.path && !fx.search) {
    return `<div class="fx-empty">${icon("folder_open")}<strong>Pick a folder on the left</strong><p>Files shows one folder at a time, with a filter that already knows every type it holds.</p></div>`;
  }
  if (!shown.length) {
    const filtered = fx.filter || fx.kinds.size || fx.exts.size;
    return `<div class="fx-empty">${icon(filtered ? "filter_alt_off" : "folder_open")}<strong>${filtered ? "Nothing here matches the filter" : "This folder is empty"}</strong>${filtered ? `<button class="btn" type="button" data-fx-clear>${icon("close")}Clear the filter</button>` : ""}</div>`;
  }
  const rowHeight = fx.thumbsOn ? THUMB_ROW_PX : ROW_PX;
  const virtual = shown.length > VIRTUAL_AFTER;
  const count = virtual ? Math.ceil(viewport / rowHeight) + VIRTUAL_OVERSCAN * 2 : shown.length;
  const start = virtual
    ? Math.min(Math.max(0, Math.floor(scrollTop / rowHeight) - VIRTUAL_OVERSCAN), Math.max(0, shown.length - count))
    : 0;
  const end = Math.min(shown.length, start + count);
  // Both of these are the same for every row in the slice, and both used to be
  // rebuilt inside the loop - a whole-list scan per row, per frame.
  const picks = new Set(selection().map(normal));
  const cuts = new Set(fx.cut.map(normal));
  const deleting = deletingNow();
  const rows = shown.slice(start, end).map((entry, offset) => {
    const kind = kindOf(entry);
    const thumb = fx.thumbs.get(entry.path);
    const slot = fx.thumbsOn && !entry.isDir && PREVIEW_KINDS.has(kind)
      ? `<span class="fx-thumb${thumb ? " has-image" : ""}"${thumb ? ` style="background-image:url('${thumb}')"` : ""}>${thumb ? "" : icon(kindById(kind).icon)}</span>`
      : icon(entry.isArchive ? "folder_zip" : entry.isDir ? "folder" : kindById(kind).icon);
    const canDelete = !isInsideZip(entry.path);
    const doom = deleting.get(normal(entry.path));
    const renaming = same(fx.rename?.path, entry.path);
    const name = renaming
      ? `<input class="fx-rename" type="text" spellcheck="false" aria-label="New name for ${esc(entry.name)}">`
      : `<strong>${esc(entry.name)}</strong>${doom ? `<em class="fx-doom">${doom === "now" ? "Deleting…" : "Queued"}</em>` : ""}`;
    // The end of the path is the part that tells two matches apart, so a
    // folder too long for its column loses its start, not its end.
    const where = fx.search ? whereOf(entry.path) : null;
    const whereCell = where == null ? ""
      : `<span class="fx-cell where" title="${esc(parentOf(entry.path))}"><bdi>${esc(where)}</bdi></span>`;
    const picked = picks.has(normal(entry.path));
    return `<div class="fx-row${entry.isDir ? " dir" : ""}${doom ? ` deleting ${doom}` : ""}${entry.hidden || cuts.has(normal(entry.path)) ? " dim" : ""}${picked ? " picked" : ""}${canDelete ? " has-del" : ""}" tabindex="${same(fx.selected, entry.path) ? "0" : "-1"}" role="row" aria-selected="${picked}" data-fx-index="${start + offset}" data-fx-item="${esc(entry.path)}" data-fx-dir="${entry.isDir}" title="${esc(entry.path)}">
    <span class="fx-cell name">${slot}${name}</span>
    ${whereCell}
    <span class="fx-cell type">${esc(typeLabel(entry))}</span>
    <span class="fx-cell size">${entry.isDir && !entry.isArchive ? "" : bytes(entry.bytes)}</span>
    <span class="fx-cell modified">${esc(when(entry.modified))}</span>
    ${fx.createdColumn ? `<span class="fx-cell created">${esc(when(entry.created))}</span>` : ""}
    ${canDelete ? `<button class="fx-row-del" type="button" data-fx-delete="${esc(entry.path)}" title="Delete ${esc(entry.name)}" aria-label="Delete ${esc(entry.name)}">${icon("delete")}</button>` : ""}
  </div>`;
  }).join("");
  if (!virtual) return rows;
  return `<div class="fx-virtual-space" style="height:${start * rowHeight}px"></div>${rows}<div class="fx-virtual-space" style="height:${(shown.length - end) * rowHeight}px"></div>`;
}

/** True while a paint replaces the DOM, so the rename box being swapped out
 *  is not mistaken for the user clicking away from it. */
let painting = false;
let virtualFrame = 0;
/** The first row the virtual window last painted. A scroll of a few pixels
 *  usually lands on the same row, and rebuilding the same forty rows is the
 *  one thing a scroll cannot afford to do. */
let virtualStart = -1;
/** Pictures are fetched from Rust, so a scroll must not restart that queue on
 *  every frame - it is kicked once the scroll comes to rest. */
let thumbTimer = 0;

function virtualStartFor(shown, scrollTop) {
  const rowHeight = fx.thumbsOn ? THUMB_ROW_PX : ROW_PX;
  const count = Math.ceil((fx.host?.querySelector(".fx-rows")?.clientHeight || 700) / rowHeight) + VIRTUAL_OVERSCAN * 2;
  return Math.min(Math.max(0, Math.floor(scrollTop / rowHeight) - VIRTUAL_OVERSCAN), Math.max(0, shown.length - count));
}

function paintVirtualRows(rows, { now = false } = {}) {
  if (!rows || atDrives() || readingFolder() || fx.rename) return;
  const shown = visible().shown;
  if (shown.length <= VIRTUAL_AFTER) return;
  cancelAnimationFrame(virtualFrame);
  const paint = () => {
    const body = rows.querySelector(".fx-row-body");
    if (!body) return;
    const start = virtualStartFor(shown, rows.scrollTop);
    if (start === virtualStart) return;
    virtualStart = start;
    // Rewriting the rows throws away the element the keyboard was on. If that
    // was one of ours, the focus goes back to the selected row once it is
    // redrawn, so a held Shift+Page Down keeps arriving here.
    const hadFocus = body.contains(document.activeElement);
    body.innerHTML = renderRows(shown, rows.scrollTop, rows.clientHeight);
    if (hadFocus) {
      const again = fx.selected && body.querySelector(`[data-fx-item="${CSS.escape(fx.selected)}"]`);
      (again || rows).focus({ preventScroll: true });
    }
    if (fx.thumbsOn) {
      clearTimeout(thumbTimer);
      thumbTimer = setTimeout(loadThumbs, 120);
    }
  };
  if (now) paint();
  else virtualFrame = requestAnimationFrame(paint);
}

/** Turn the crumbs into the editable path, with the whole path selected so
 *  typing replaces it - the same move as Ctrl+L. */
function editAddress() {
  if (fx.addressEdit) return;
  fx.addressEdit = true;
  fx.addressDraft = fx.path;
  fx.addressFresh = true;
  dirty();
}

function leaveAddress() {
  if (!fx.addressEdit) return;
  fx.addressEdit = false;
  fx.addressDraft = "";
  dirty();
}

/** The address bar. Two shapes, one box: a row of crumbs you can click to jump
 *  to any folder on the way here, and - once the bar itself is clicked, or
 *  Ctrl+L is pressed - the plain path, ready to be edited or pasted over. */
function renderAddress() {
  if (fx.addressEdit) {
    return `<label class="fx-address editing" title="Type or paste a folder path">${icon("folder")}<input type="text" value="${esc(fx.addressDraft)}" placeholder="This PC" aria-label="Folder path" spellcheck="false"></label>`;
  }
  const crumbs = segments(fx.path);
  const parts = [`<button class="fx-crumb${crumbs.length ? "" : " current"}" type="button" data-fx-crumb="${THIS_PC_KEY}" title="This PC">This PC</button>`];
  crumbs.forEach((crumb, index) => {
    const last = index === crumbs.length - 1;
    parts.push(`<i class="fx-crumb-sep" aria-hidden="true">${icon("chevron_right")}</i>`);
    parts.push(`<button class="fx-crumb${last ? " current" : ""}" type="button" data-fx-crumb="${esc(crumb.path)}" title="${esc(crumb.path)}">${esc(crumb.name)}</button>`);
  });
  return `<div class="fx-address crumbs" data-fx-address title="Click to type the path">${icon("folder")}<span class="fx-crumbs">${parts.join("")}</span></div>`;
}

function render() {
  if (!fx.host) return;
  const live = fx.host.querySelector(".fx-search input");
  const typing = live === document.activeElement;
  const caret = typing ? live.selectionStart ?? fx.filter.length : 0;
  const liveAddress = fx.host.querySelector(".fx-address input");
  const addressCaret = liveAddress === document.activeElement ? liveAddress.selectionStart : null;
  const liveRename = fx.host.querySelector(".fx-rename");
  const renameSel = liveRename === document.activeElement ? [liveRename.selectionStart, liveRename.selectionEnd] : null;
  painting = true;
  // Keep the list and tree where the user left them across a rebuild.
  const oldRows = fx.host.querySelector(".fx-rows");
  // While a remembered offset is being put back, the scroller still holds the
  // folder being left, so reading it would overwrite the place we are going to.
  const rowsScroll = fx.scrollRestore || readingFolder() || !oldRows ? fx.scrollTop : (fx.scrollTop = oldRows.scrollTop);
  const rowsViewport = oldRows?.clientHeight || 700;
  const treeScroll = fx.host.querySelector(".fx-tree")?.scrollTop ?? 0;
  const marksScroll = fx.host.querySelector(".fx-marks")?.scrollTop ?? 0;
  const { named, shown, total } = visible();
  const counts = facets(named);
  // The rows below are written fresh, so the virtual window starts over.
  virtualStart = -1;
  const filtering = (fx.filter && !fx.search) || fx.kinds.size || fx.exts.size;
  fx.host.innerHTML = `<header class="tool-head"><button class="btn back tool-back" type="button" data-open-tool="overview">${icon("arrow_back")}Back</button><span class="tool-plate">${icon("folder_open")}</span><span class="tool-title"><strong>Files</strong><small>browse a folder and filter it by type in one click</small></span><button class="tool-popout" type="button" data-popout-tool="explorer"></button><button class="tool-pin" type="button" data-pin-tool="explorer"></button><button class="tool-close" type="button" data-open-tool="overview">${icon("close")}</button></header>
  <div class="fx-body${fx.previewPane ? " with-preview" : ""}">
    <aside class="fx-side">
      <div class="fx-tree" aria-label="Folders">${renderTree()}</div>
      ${renderBookmarks()}
    </aside>
    <div class="fx-split" data-fx-split="side" role="separator" aria-orientation="vertical" aria-label="Resize the folder tree" title="Drag to resize the folder tree"></div>
    <section class="fx-main">
      <div class="fx-bar">
        <button class="fx-nav" type="button" data-fx-back title="${fx.search ? "Back to the folder" : "Back"}" aria-label="Back" ${fx.history.length || fx.search ? "" : "disabled"}>${icon("arrow_back")}</button>
        <button class="fx-nav" type="button" data-fx-forward title="Forward" aria-label="Forward" ${fx.forward.length ? "" : "disabled"}>${icon("arrow_forward")}</button>
        <button class="fx-nav" type="button" data-fx-up title="Up one folder" aria-label="Up one folder" ${atDrives() ? "disabled" : ""}>${icon("arrow_upward")}</button>
        <button class="fx-nav" type="button" data-fx-refresh title="${fx.search ? "Search again" : fx.path === THIS_PC ? "Read the drives again" : "Read this folder again"}" aria-label="Refresh">${icon("refresh")}</button>
        <button class="fx-nav" type="button" data-fx-new-window title="Open this folder in a new window" aria-label="New window">${icon("tab_duplicate")}</button>
        ${renderAddress()}
        <button class="fx-nav${fx.thumbsOn ? " on" : ""}" type="button" data-fx-thumbs aria-pressed="${fx.thumbsOn}" title="${fx.thumbsOn ? "Back to plain rows" : "Show a picture on every image row"}" aria-label="Thumbnails">${icon("photo_library")}</button>
        <button class="fx-nav${fx.previewPane ? " on" : ""}" type="button" data-fx-preview aria-pressed="${fx.previewPane}" title="${fx.previewPane ? "Close the preview panel" : "Open a preview panel beside the list"}" aria-label="Preview panel">${icon("preview")}</button>
        <button class="fx-nav${fx.showHidden ? " on" : ""}" type="button" data-fx-hidden aria-pressed="${fx.showHidden}" title="${fx.showHidden ? "Hide hidden and system items" : "Show hidden and system items"}" aria-label="Hidden items">${icon(fx.showHidden ? "visibility" : "visibility_off")}</button>
      </div>
      ${fx.op ? `<div class="fx-op-bar${fx.op.running ? " running" : fx.op.items.some((item) => item.error) ? " bad" : " good"}" role="status" aria-live="polite" data-fx-op>${opStatus()}</div>` : ""}
      ${atDrives() ? `<div class="fx-chips">${renderSearch()}</div>` : `${fx.search ? `<div class="fx-search-bar"><span class="fx-search-status" data-fx-search-status>${searchStatus()}</span><button class="fx-chip clear" type="button" data-fx-close-search title="Back to the folder (Esc)">${icon("close")}Close search</button></div>` : ""}<div class="fx-chips">${renderChips(counts)}
        ${renderSearch()}
        <button class="fx-chip more${fx.typesOpen ? " on" : ""}${fx.exts.size ? " picked" : ""}" type="button" data-fx-types aria-expanded="${fx.typesOpen}">${icon("filter_alt")}${fx.exts.size ? `${fx.exts.size} extension${fx.exts.size === 1 ? "" : "s"}` : "By extension"}${icon(fx.typesOpen ? "expand_less" : "expand_more")}</button>
        ${filtering ? `<button class="fx-chip clear" type="button" data-fx-clear>${icon("close")}Clear</button>` : ""}
      </div>`}
      ${fx.typesOpen && !atDrives() ? renderTypes(counts) : ""}
      <div class="fx-list${fx.thumbsOn ? " preview" : ""}" style="--fx-columns:${columnTemplate()};--fx-table-width:${columnTableWidth()}px">
        <div class="fx-rows" role="grid" aria-multiselectable="true" tabindex="0">
          <div class="fx-row head${atDrives() ? " static" : ""}" role="row">${visibleColumns().map((column) => `<button class="fx-cell ${column.id} sort${fx.sort === column.id ? " on" : ""}" type="button" data-fx-sort="${column.id}">${column.label}${fx.sort === column.id ? icon(fx.desc ? "arrow_downward" : "arrow_upward") : ""}<i class="fx-col-grip" data-fx-column-resize="${column.id}" aria-hidden="true"></i></button>`).join("")}</div>
          <div class="fx-row-body" role="rowgroup">${renderRows(shown, rowsScroll, rowsViewport)}</div>
        </div>
      </div>
      <footer class="fx-foot">
        <span data-fx-summary>${atDrives()
          ? `${fx.roots.length} drive${fx.roots.length === 1 ? "" : "s"}`
          : readingFolder() ? `${icon("progress_activity")}Reading this folder…`
          : esc(summaryText())}</span>
        ${fx.search ? `<span class="fx-foot-current mono" data-fx-search-current title="The folder being read">${esc(fx.search.current)}</span>` : fx.listing?.skipped ? `<span title="Windows would not report these">${icon("warning")}${fx.listing.skipped} could not be read</span>` : ""}
        <span class="fx-foot-hint">${icon("mouse")}${fx.search ? "Double-click to open · Back returns to the folder" : isInsideZip(fx.path) ? "Inside a zip · read-only" : "Double-click to open · drag a box to select · right-click for more"}</span>
      </footer>
    </section>
    ${fx.previewPane ? `<div class="fx-split" data-fx-split="preview" role="separator" aria-orientation="vertical" aria-label="Resize the preview" title="Drag to resize the preview"></div>${renderPreviewPane()}` : ""}
  </div>`;
  applyLayout();
  const pin = fx.host.querySelector('.tool-pin[data-pin-tool="explorer"]');
  const pop = fx.host.querySelector('.tool-popout[data-popout-tool="explorer"]');
  if (pin) {
    const on = !!window.wintShell?.isToolPinned?.("explorer");
    pin.classList.toggle("on", on);
    pin.setAttribute("aria-pressed", String(on));
    pin.innerHTML = `${icon("push_pin")}${on ? "Pinned" : "Pin to dock"}`;
  }
  if (pop) {
    // Files may have several windows open at once. Pop out always means a new
    // one - never "show the one you already have".
    pop.classList.remove("on");
    pop.innerHTML = `${icon("open_in_new")}Pop out`;
    pop.title = "Open Files in a new window";
  }
  // The whole toolbar is rebuilt on every paint, so the name filter's value,
  // focus and caret have to be put back or typing into it would lose a letter
  // and jump to the end on every keystroke.
  const search = fx.host.querySelector(".fx-search input");
  if (search) {
    search.value = fx.filter;
    if (typing) { search.focus(); search.setSelectionRange(caret, caret); }
  }
  // The path box is rebuilt with the rest of the toolbar, so its focus and
  // caret have to be put back or every keystroke would jump to the end.
  const address = fx.host.querySelector(".fx-address input");
  if (address) {
    address.value = fx.addressDraft;
    address.focus();
    if (fx.addressFresh) { address.select(); fx.addressFresh = false; }
    else address.setSelectionRange(addressCaret ?? fx.addressDraft.length, addressCaret ?? fx.addressDraft.length);
  }
  // A path longer than the bar shows its tail - the folder you are in.
  const crumbs = fx.host.querySelector(".fx-crumbs");
  if (crumbs) crumbs.scrollLeft = crumbs.scrollWidth;
  const renameBox = fx.host.querySelector(".fx-rename");
  if (renameBox && fx.rename) {
    renameBox.value = fx.rename.draft;
    renameBox.focus();
    if (fx.rename.fresh) {
      // Like Explorer: the name is selected, the extension is left alone.
      const dot = fx.rename.draft.lastIndexOf(".");
      const isDir = listed().some((entry) => same(entry.path, fx.rename.path) && entry.isDir);
      renameBox.setSelectionRange(0, dot > 0 && !isDir ? dot : fx.rename.draft.length);
      fx.rename.fresh = false;
    } else if (renameSel) renameBox.setSelectionRange(renameSel[0], renameSel[1]);
  }
  painting = false;
  const rows = fx.host.querySelector(".fx-rows");
  if (rows) rows.scrollTop = rowsScroll;
  const tree = fx.host.querySelector(".fx-tree");
  if (tree) tree.scrollTop = treeScroll;
  const marks = fx.host.querySelector(".fx-marks");
  if (marks) marks.scrollTop = marksScroll;
  if (!readingFolder()) fx.scrollRestore = false;
  applyPendingFocus();
  giveListFocus();
}

/** Put the keyboard on the list after a folder has been opened, so the keys
 *  that work on a folder work on it straight away. It never takes the focus
 *  off anything the user is using: a box being typed in, a row already
 *  focused, or another tool's window entirely - only the page itself having
 *  nothing focused, or the focus sitting on something Files has just
 *  rewritten, counts as free. */
function giveListFocus() {
  if (!fx.focusList || !fx.host || readingFolder()) return;
  const rows = fx.host.querySelector(".fx-rows");
  if (!rows) return;
  fx.focusList = false;
  const active = document.activeElement;
  if (active && active !== document.body) {
    // Someone else has the keyboard - another tool, or a box being typed in.
    if (!fx.host.contains(active)) return;
    if (active.closest("input, textarea, .fx-tree, .fx-marks")) return;
  }
  rows.focus({ preventScroll: true });
}

// ----------------------------------------------------------------- wiring

function activate(path, isDir) {
  const entry = listed().find((item) => same(item.path, path));
  if (isDir || entry?.isArchive) {
    openFolder(path);
    return;
  }
  // Files inside a zip are unpacked to a temp path first - Windows cannot
  // open a member of an archive by path alone.
  const open = async () => {
    let real = path;
    if (isInsideZip(path)) {
      window.wintWork?.beginWork("explorer-open", `Unpacking ${segments(path).slice(-1)[0]?.name || path}`);
      try { real = await invoke("explorer_materialize", { path }); }
      catch (error) {
        fx.error = String(error);
        dirty();
        return;
      } finally {
        window.wintWork?.endWork("explorer-open");
      }
    }
    invoke("open_in", { path: real, target: "default" }).catch(() => {});
  };
  void open();
}

function mintInstance() {
  if (globalThis.crypto?.randomUUID) {
    return globalThis.crypto.randomUUID().replace(/-/g, "").slice(0, 12);
  }
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

/** Open another Files window at this folder. Keeps the current window where
 *  it is - Pop out moves; this duplicates. */
async function openInNewWindow(folderPath) {
  const path = folderPath == null ? fx.path : folderPath;
  if (window.wintShell?.openExplorerWindow && !window.wintExternalToolChrome) {
    return window.wintShell.openExplorerWindow(path);
  }
  const instance = mintInstance();
  const seed = {
    ...(exportState() || {}),
    path: path || "",
    listing: null,
    error: "",
    history: [],
    forward: [],
    filter: "",
    kinds: [],
    exts: [],
    typesOpen: false,
  };
  const key = `explorer-window:${instance}`;
  window.wintWork?.beginWork(key, "Opening Files in a new window");
  try {
    await invoke("tool_bridge_state_put", { id: `explorer:${instance}`, state: seed });
    await invoke("tool_popout", {
      id: "explorer",
      title: "Files",
      theme: document.documentElement.dataset.theme === "light" ? "light" : "dark",
      x: null,
      y: null,
      instance,
    });
    await window.__TAURI__.event.emit("tool:spawned", { id: "explorer", instance }).catch(() => {});
  } catch (error) {
    window.wintWork?.beginWork("explorer-window-fail", "Could not open another Files window", String(error));
    setTimeout(() => window.wintWork?.endWork("explorer-window-fail"), 4000);
  } finally {
    window.wintWork?.endWork(key);
  }
}

function closeContext() { document.querySelector(".fx-context")?.remove(); }

function openColumnMenu(event) {
  event.preventDefault();
  closeContext();
  const menu = document.createElement("div");
  menu.className = "fx-context fx-column-menu";
  menu.style.left = `${event.clientX}px`;
  menu.style.top = `${event.clientY}px`;
  menu.innerHTML = `<button type="button" data-fx-created>${icon(fx.createdColumn ? "check_box" : "check_box_outline_blank")}Date created</button>`;
  menu.addEventListener("click", () => {
    fx.createdColumn = !fx.createdColumn;
    if (!fx.createdColumn && fx.sort === "created") { fx.sort = "name"; fx.desc = false; }
    rememberLayout();
    menu.remove();
    if (fx.search) startSearch(fx.search.query);
    else if (fx.path === THIS_PC) dirty();
    else openFolder(fx.path, { push: false, keepFilter: true });
  });
  document.body.appendChild(menu);
  const box = menu.getBoundingClientRect();
  if (box.bottom > innerHeight) menu.style.top = `${Math.max(4, innerHeight - box.height - 4)}px`;
  if (box.right > innerWidth) menu.style.left = `${Math.max(4, innerWidth - box.width - 4)}px`;
  setTimeout(() => document.addEventListener("click", closeContext, { once: true }), 0);
}

function mount(host) {
  fx.host = host;
  host.addEventListener("click", (event) => {
    if (event.target.closest("[data-fx-column-resize]")) return;
    if (event.target.closest(".fx-rename")) return;
    const pop = event.target.closest("[data-popout-tool]");
    const pin = event.target.closest("[data-pin-tool]");
    const go = event.target.closest("[data-open-tool]");
    if (pop) return window.wintShell?.popOutTool?.(pop.dataset.popoutTool);
    if (pin) return window.wintShell?.toggleToolPin?.(pin.dataset.pinTool);
    if (go) return window.wintShell?.openTool?.(go.dataset.openTool);
    const crumb = event.target.closest("[data-fx-crumb]");
    if (crumb) {
      const path = asPath(crumb.dataset.fxCrumb);
      if (same(path, fx.path)) return fx.search ? closeSearch() : undefined;
      return void openFolder(path);
    }
    if (event.target.closest("[data-fx-address]")) return editAddress();
    const twist = event.target.closest("[data-fx-twist]");
    if (twist) return toggleBranch(asPath(twist.dataset.fxTwist));
    const unmark = event.target.closest("[data-fx-unbookmark]");
    if (unmark) return toggleBookmark(unmark.dataset.fxUnbookmark);
    if (event.target.closest("[data-fx-bookmark]")) return toggleBookmark(fx.path);
    const open = event.target.closest("[data-fx-open]");
    if (open) return void openFolder(asPath(open.dataset.fxOpen));
    const kind = event.target.closest("[data-fx-kind]");
    if (kind) return toggleKind(kind.dataset.fxKind);
    const ext = event.target.closest("[data-fx-ext]");
    if (ext) return toggleExt(ext.dataset.fxExt);
    const sort = event.target.closest("[data-fx-sort]");
    if (sort) return sortBy(sort.dataset.fxSort);
    const reveal = event.target.closest("[data-fx-reveal]");
    if (reveal) return void invoke("open_in", { path: reveal.dataset.fxReveal, target: "explorer" }).catch(() => {});
    if (event.target.closest("[data-fx-find]")) return startSearch(fx.filter);
    if (event.target.closest("[data-fx-stop-search]")) return stopSearch();
    if (event.target.closest("[data-fx-close-search]")) return closeSearch();
    if (event.target.closest("[data-fx-op-dismiss]")) { clearTimeout(fx.opTimer); fx.op = null; return dirty(); }
    if (event.target.closest("[data-fx-op-stop]")) return stopDelete();
    if (event.target.closest("[data-fx-back]")) return goBack();
    if (event.target.closest("[data-fx-forward]")) return goForward();
    if (event.target.closest("[data-fx-up]")) return goUp();
    if (event.target.closest("[data-fx-refresh]")) return refresh();
    if (event.target.closest("[data-fx-new-window]")) return void openInNewWindow(fx.path);
    if (event.target.closest("[data-fx-clear-ext]")) { fx.exts.clear(); return dirty(); }
    if (event.target.closest("[data-fx-clear]")) return clearFilters();
    if (event.target.closest("[data-fx-types]")) { fx.typesOpen = !fx.typesOpen; return dirty(); }
    if (event.target.closest("[data-fx-hidden]")) {
      fx.showHidden = !fx.showHidden;
      rememberLayout();
      // Hidden folders are not walked unless they are shown, so the matches
      // depend on this switch and have to be looked for again.
      if (fx.search) return startSearch(fx.search.query);
      return dirty();
    }
    if (event.target.closest("[data-fx-thumbs]")) return toggleThumbs();
    if (event.target.closest("[data-fx-preview]")) return togglePreviewPane();
    const del = event.target.closest("[data-fx-delete]");
    if (del) {
      event.preventDefault();
      return askDelete([del.dataset.fxDelete]);
    }
    // A click only changes selection. Opening is the deliberate double-click
    // or Enter action for folders, zip archives, and files alike.
    const row = event.target.closest("[data-fx-item]");
    // The release that ends a drag is not a click on the row it started on.
    if (row && Date.now() - dragJustEnded > 400) {
      if (event.ctrlKey || event.shiftKey) select(row.dataset.fxItem, { add: event.ctrlKey, range: event.shiftKey });
      else select(row.dataset.fxItem);
      row.focus();
    } else if (!row && Date.now() - dragJustEnded > 400 && event.target.closest(".fx-rows") && !event.target.closest(".fx-row.head, button, input")) {
      fx.selected = "";
      fx.selectedPaths.clear();
      fx.selectionAnchor = "";
      fx.previewUrl = ""; fx.previewText = null;
      paintSelection();
      paintPreview();
      event.target.closest(".fx-rows")?.focus();
    }
  });
  host.addEventListener("dblclick", (event) => {
    const column = event.target.closest("[data-fx-column-resize]")?.dataset.fxColumnResize;
    if (column) {
      event.preventDefault(); event.stopPropagation();
      fx.columnWidths[column] = { name: 320, where: 260, type: 130, size: 92, modified: 148, created: 148 }[column];
      rememberLayout(); dirty();
      return;
    }
    if (event.target.closest("[data-fx-delete], .fx-rename")) return;
    const row = event.target.closest("[data-fx-item]");
    if (row) activate(row.dataset.fxItem, row.dataset.fxDir === "true");
  });
  host.addEventListener("keydown", (event) => {
    if (event.target.closest(".fx-rename")) {
      if (event.key === "Enter") { event.preventDefault(); commitRename(); }
      else if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); fx.rename = null; dirty(); }
      return;
    }
    if (event.target.closest(".fx-address")) {
      if (event.key === "Enter") {
        event.preventDefault();
        const path = event.target.value.trim();
        fx.addressEdit = false;
        fx.addressDraft = "";
        openFolder(path || THIS_PC);
        dirty();
      } else if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        leaveAddress();
      }
      return;
    }
    const row = event.target.closest("[data-fx-item]");
    const typingText = !!event.target.closest("input, textarea");
    const key = event.key.toLowerCase();
    const current = row?.dataset.fxItem || fx.selected;
    const targets = selection().length && selection().some((path) => same(path, current)) ? selection() : (current ? [current] : []);
    if (event.key === "F2" && current) {
      event.preventDefault();
      return startRename(current);
    }
    if (event.ctrlKey && !event.altKey && !event.shiftKey && key === "f") {
      event.preventDefault();
      return focusSearchBox();
    }
    if (event.target.closest(".fx-search")) {
      if (event.key === "Enter") {
        event.preventDefault();
        return startSearch(event.target.value);
      }
      if (event.key === "Escape" && fx.search) {
        event.preventDefault();
        event.stopPropagation();
        return closeSearch();
      }
    }
    if (event.ctrlKey && !event.altKey && key === "l") {
      event.preventDefault();
      editAddress();
      return;
    }
    if (event.ctrlKey && !event.altKey && !typingText) {
      if ((key === "c" || key === "x") && current && !event.shiftKey) {
        event.preventDefault();
        return void toClipboard(targets, key === "x");
      }
      if (key === "v" && !event.shiftKey) {
        event.preventDefault();
        return void paste();
      }
      if (key === "a" && !event.shiftKey) {
        event.preventDefault();
        const shown = visible().shown;
        fx.selectedPaths = new Set(shown.map((entry) => entry.path));
        if (!shown.some((entry) => same(entry.path, fx.selected))) fx.selected = shown[0]?.path || "";
        fx.selectionAnchor = fx.selected;
        paintSelection();
        paintPreview();
        return;
      }
      if (key === "n" && event.shiftKey) {
        event.preventDefault();
        return void newFolder();
      }
    }
    if (row && event.key === "Enter") {
      event.preventDefault();
      activate(row.dataset.fxItem, row.dataset.fxDir === "true");
      return;
    }
    if (row && event.key === " ") {
      event.preventDefault();
      select(row.dataset.fxItem, { add: event.ctrlKey, range: event.shiftKey });
      return;
    }
    // The list itself is focusable, so these keys also work straight after
    // clicking the empty space under the rows - there the walk starts from
    // whatever is selected, or from the end the key is heading away from.
    // The list itself is focusable, and a repaint of the virtual window can
    // take the focused row out from under the keyboard mid-gesture - holding
    // Shift+Page Down does exactly that. As long as the press did not come
    // from a text box, a selected row is enough to keep walking the list.
    const grid = row
      || (event.target.classList?.contains("fx-rows") ? event.target : null)
      || (!typingText && fx.selected && !atDrives() ? fx.host.querySelector(".fx-rows") : null);
    if (grid && ["ArrowDown", "ArrowUp", "Home", "End", "PageDown", "PageUp"].includes(event.key)) {
      event.preventDefault();
      const shown = visible().shown;
      const found = shown.findIndex((entry) => same(entry.path, current));
      const down = event.key === "ArrowDown" || event.key === "PageDown";
      const at = found >= 0 ? found : (down ? -1 : shown.length);
      const page = Math.max(1, Math.floor((fx.host.querySelector(".fx-rows")?.clientHeight || 300) / (fx.thumbsOn ? THUMB_ROW_PX : ROW_PX)));
      const anchorIndex = event.shiftKey
        ? shown.findIndex((entry) => same(entry.path, fx.selectionAnchor || fx.selected))
        : -1;
      const paged = (dir) => (anchorIndex >= 0 ? blockTarget(anchorIndex, at, dir) : at + dir * (event.shiftKey ? BLOCK_ROWS : page));
      const next = event.key === "Home" ? 0
        : event.key === "End" ? shown.length - 1
        : event.key === "PageDown" ? (event.shiftKey ? paged(1) : at + page)
        : event.key === "PageUp" ? (event.shiftKey ? paged(-1) : at - page)
        : event.key === "ArrowDown" ? at + 1 : at - 1;
      focusRowAt(next, { range: event.shiftKey, keep: event.ctrlKey });
      return;
    }
    // Not only from a focused row: a click or a repaint often leaves the
    // keyboard on the list itself, and Delete then did nothing at all - no
    // question, no strip - which looked exactly like a delete that failed.
    // Whatever is selected in the list is what goes, unless the key came
    // from a text box or the folder tree, which are about something else.
    const inList = row
      || event.target.classList?.contains("fx-rows")
      || (!typingText && !event.target.closest(".fx-tree, .fx-marks") && selection().length > 0);
    if (event.key === "Delete" && inList && targets.length && !atDrives()) {
      event.preventDefault();
      askDelete(targets, event.shiftKey);
      return;
    }
    if (event.key === "Escape" && event.target.closest(".fx-search") && fx.filter) {
      fx.filter = "";
      dirty();
    }
  });
  host.addEventListener("input", (event) => {
    if (event.target.closest(".fx-rename")) { if (fx.rename) fx.rename.draft = event.target.value; return; }
    if (event.target.closest(".fx-address")) { fx.addressDraft = event.target.value; return; }
    if (!event.target.closest(".fx-search")) return;
    fx.filter = event.target.value;
    if (fx.search) return searchSoon();
    dirty();
  });
  host.addEventListener("scroll", (event) => {
    if (!event.target.classList?.contains("fx-rows")) return;
    // A paint of its own, or the clamp a shorter list forces, is not the user
    // scrolling - remembering either would throw away where they were.
    if (!painting && !readingFolder()) fx.scrollTop = event.target.scrollTop;
    paintVirtualRows(event.target);
  }, true);
  // Clicking away from the rename box keeps the new name, as in Explorer.
  host.addEventListener("focusout", (event) => {
    if (!painting && event.target.closest(".fx-rename")) commitRename();
    // Clicking away from the path box puts the crumbs back; what was typed is
    // dropped, exactly as Escape does.
    if (!painting && event.target.closest(".fx-address")) leaveAddress();
  });
  // How many rows the list draws is measured against the scroller at paint
  // time, so a viewport that changes size after a paint stops short of its own
  // bottom. A window the user resized taller did it, and so does a webview
  // built ahead of the click at one size and then shown at another.
  window.addEventListener("resize", () => {
    const rows = fx.host?.querySelector(".fx-rows");
    if (rows) paintVirtualRows(rows);
  });
  host.addEventListener("pointerdown", watchDrag);
  host.addEventListener("pointerdown", watchMarquee);
  host.addEventListener("pointermove", maybeDrag);
  host.addEventListener("pointermove", maybeMarquee);
  host.addEventListener("pointerup", () => { dragFrom = null; endMarquee(); });
  host.addEventListener("pointercancel", () => { dragFrom = null; endMarquee(); });
  // Drag the splitters. Widths are applied as CSS variables so the list can
  // reflow without a full re-render fighting the pointer.
  host.addEventListener("pointerdown", (event) => {
    const column = event.target.closest("[data-fx-column-resize]")?.dataset.fxColumnResize;
    if (column && event.button === 0) {
      event.preventDefault(); event.stopPropagation();
      const startX = event.clientX;
      const startWidth = fx.host.querySelector(`.fx-row.head .fx-cell.${column}`)?.getBoundingClientRect().width || fx.columnWidths[column];
      const onMove = (move) => {
        fx.columnWidths[column] = Math.max(64, Math.min(800, Math.round(startWidth + move.clientX - startX)));
        const list = fx.host.querySelector(".fx-list");
        list?.style.setProperty("--fx-columns", columnTemplate());
        list?.style.setProperty("--fx-table-width", `${columnTableWidth()}px`);
      };
      const onUp = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onUp);
        rememberLayout();
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onUp);
      return;
    }
    const grip = event.target.closest("[data-fx-split]");
    if (!grip || event.button !== 0) return;
    const body = host.querySelector(".fx-body");
    if (!body) return;
    event.preventDefault();
    const which = grip.dataset.fxSplit;
    const startX = event.clientX;
    const startSide = fx.sideWidth;
    const startPreview = fx.previewWidth;
    const rect = body.getBoundingClientRect();
    grip.classList.add("active");
    body.classList.add("resizing");
    const previousCursor = document.body.style.cursor;
    const previousSelect = document.body.style.userSelect;
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    const onMove = (move) => {
      const previewExtra = fx.previewPane ? fx.previewWidth + SPLIT_W : 0;
      if (which === "side") {
        const max = Math.max(SIDE_MIN, Math.floor(rect.width - previewExtra - SPLIT_W - MAIN_MIN));
        fx.sideWidth = clampSide(Math.min(max, startSide + (move.clientX - startX)));
      } else {
        const max = Math.max(PREVIEW_MIN, Math.floor(rect.width - fx.sideWidth - SPLIT_W - (fx.previewPane ? SPLIT_W : 0) - MAIN_MIN));
        fx.previewWidth = clampPreview(Math.min(max, startPreview - (move.clientX - startX)));
      }
      applyLayout();
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      grip.classList.remove("active");
      body.classList.remove("resizing");
      document.body.style.cursor = previousCursor;
      document.body.style.userSelect = previousSelect;
      rememberLayout();
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  });
  // The mouse's fourth and fifth buttons are Back and Forward everywhere else
  // in Windows, and in a file browser they mean the previous folder. The
  // webview would otherwise try to walk its own page history, which in a
  // one-page tool does nothing at all - so every phase is swallowed and only
  // the release acts, the way a click works.
  for (const type of ["mousedown", "mouseup", "auxclick"]) {
    host.addEventListener(type, (event) => {
      if (event.button !== 3 && event.button !== 4) return;
      // With no folder to go back to, leave Back unclaimed so the shell
      // returns to wherever Files was opened from.
      if (event.button === 3 && !fx.history.length && !fx.search) return;
      event.preventDefault();
      if (type !== "mouseup") return;
      if (event.button === 3) goBack();
      else goForward();
    });
  }
  host.addEventListener("contextmenu", (event) => {
    if (event.target.closest(".fx-row.head")) return openColumnMenu(event);
    const target = event.target.closest("[data-fx-item], [data-fx-open]");
    const blank = !target && !!event.target.closest(".fx-rows") && writable(fx.path) && !isZipRoot(fx.path) && !fx.search;
    if (!target && !blank) return;
    event.preventDefault();
    const path = target ? asPath(target.dataset.fxItem || target.dataset.fxOpen) : fx.path;
    if (path === THIS_PC) return;
    const isDir = !target || target.dataset.fxDir !== "false";
    const nested = isInsideZip(path);
    const inList = !!target?.dataset.fxItem && writable(path);
    if (inList && !selection().some((item) => same(item, path))) select(path);
    const contextPaths = inList ? selection() : [path];
    const marked = fx.bookmarks.some((mark) => same(mark, path));
    closeContext();
    const menu = document.createElement("div");
    menu.className = "fx-context";
    menu.style.left = `${event.clientX}px`;
    menu.style.top = `${event.clientY}px`;
    const item = (action, glyph, label, key = "", danger = false) =>
      `<button type="button"${danger ? ' class="danger"' : ""} data-do="${action}">${icon(glyph)}${label}${key ? `<kbd>${key}</kbd>` : ""}</button>`;
    // Inside a zip the archive is read-only: no delete, no shell, no bookmark.
    // Reveal always points at a real path Windows can show.
    menu.innerHTML = blank
      ? [
          item("new-folder", "create_new_folder", "New folder", "Ctrl+Shift+N"),
          item("paste", "content_paste", "Paste", "Ctrl+V"),
          "<hr>",
          item("terminal", "terminal", "Open a shell here"),
          item("reveal", "frame_inspect", "Show in Windows Explorer"),
          item("refresh", "refresh", "Refresh"),
        ].join("")
      : [
          item("open", isDir ? "folder_open" : "open_in_new", isDir ? "Open folder" : "Open file"),
          isDir ? item("new-window", "tab_duplicate", "Open in new window") : "",
          inList ? "<hr>" + item("cut", "content_cut", "Cut", "Ctrl+X") + item("copy-item", "content_copy", "Copy", "Ctrl+C") : "",
          isDir && writable(path) && !isZipRoot(path) ? item("paste", "content_paste", "Paste into folder") : "",
          inList ? item("rename", "edit", "Rename", "F2") : "",
          "<hr>",
          item("copy", "link", "Copy path"),
          item("reveal", "frame_inspect", nested ? "Show archive in Windows Explorer" : "Show in Windows Explorer"),
          nested ? "" : item("terminal", "terminal", "Open a shell here"),
          isDir && !nested ? item("bookmark", marked ? "bookmark_remove" : "bookmark_add", marked ? "Remove from bookmarks" : "Add to bookmarks") : "",
          writable(path) && !isZipRoot(path) ? "<hr>" + item("delete", "delete", "Move to Recycle Bin…", inList ? "Del" : "", true) + item("delete-forever", "delete_forever", "Delete permanently…", inList ? "Shift+Del" : "", true) : "",
        ].join("");
    menu.addEventListener("click", (click) => {
      const action = click.target.closest("[data-do]")?.dataset.do;
      if (!action) return;
      menu.remove();
      if (action === "open") activate(path, isDir);
      else if (action === "new-window") void openInNewWindow(path);
      else if (action === "reveal") invoke("open_in", { path: revealPath(path), target: blank ? "explorer" : "reveal" }).catch(() => {});
      else if (action === "terminal") {
        const shellAt = isZipRoot(path)
          ? path.replace(/\\[^\\]+$/i, "") || path
          : (isDir ? path : parentOf(path));
        invoke("open_in", { path: isInsideZip(shellAt) ? revealPath(shellAt) : shellAt, target: "terminal" }).catch(() => {});
      }
      else if (action === "copy") navigator.clipboard?.writeText(path).catch(() => {});
      else if (action === "cut" || action === "copy-item") void toClipboard(contextPaths, action === "cut");
      else if (action === "paste") void paste(path);
      else if (action === "rename") startRename(path);
      else if (action === "new-folder") void newFolder();
      else if (action === "refresh") refresh();
      else if (action === "bookmark") toggleBookmark(path);
      else if (action === "delete") askDelete(contextPaths);
      else if (action === "delete-forever") askDelete(contextPaths, true);
    });
    document.body.appendChild(menu);
    // Keep the menu on screen near the bottom and right edges.
    const box = menu.getBoundingClientRect();
    if (box.bottom > innerHeight) menu.style.top = `${Math.max(4, innerHeight - box.height - 4)}px`;
    if (box.right > innerWidth) menu.style.left = `${Math.max(4, innerWidth - box.width - 4)}px`;
    setTimeout(() => document.addEventListener("click", closeContext, { once: true }), 0);
  });
  listenForDrops();
  window.__TAURI__.event?.listen?.("explorer-changed", ({ payload }) => changed(payload?.dirs || []))?.catch?.(() => {});
  window.__TAURI__.event?.listen?.("explorer-external-change", ({ payload }) => {
    if (!same(payload, fx.path)) return;
    clearTimeout(externalChangeTimer);
    externalChangeTimer = setTimeout(() => refresh({ quiet: true }), 750);
  })?.catch?.(() => {});
  window.__TAURI__.event?.listen?.("explorer-search:batch", ({ payload }) => searchBatch(payload))?.catch?.(() => {});
  window.__TAURI__.event?.listen?.("explorer-search:done", ({ payload }) => searchDone(payload))?.catch?.(() => {});
  window.__TAURI__.event?.listen?.("explorer-delete:progress", ({ payload }) => deleteProgress(payload))?.catch?.(() => {});
  window.__TAURI__.event?.listen?.("explorer-delete:done", ({ payload }) => deleteDone(payload))?.catch?.(() => {});
  window.addEventListener("beforeunload", () => {
    watchFolder(THIS_PC);
    invoke("explorer_search_cancel", { owner: SEARCH_OWNER }).catch(() => {});
  }, { once: true });
  render();
}

/** Returns as soon as the window can be shown, not when the data has arrived.
 *
 *  Nothing here is awaited. The shell uncovers the tool the moment `opened`
 *  resolves, so awaiting the drives, the saved layout and a full folder listing
 *  - three round trips to Rust, the slowest of them a directory Windows may
 *  take a second to stat - meant the first open of Files sat behind the loading
 *  screen for as long as all three took. Every one of them has a skeleton to
 *  draw in its place, so they fill in on screen instead of before it. */
async function opened() {
  fx.open.add(THIS_PC);
  // `loadRoots` raises its own loading flag synchronously, so the first frame
  // is already named skeletons rather than an empty This PC.
  loadRoots();
  loadBookmarks();
  loadLayout();
  // A folder listed before the tool was handed to another window is stale by
  // definition - files move while a window is closed - so re-read it.
  if (fx.path !== THIS_PC && !fx.loading) openFolder(fx.path, { push: false, keepFilter: true });
  // A fresh window (no handoff) opens on This PC; put it back where Files was
  // last, if that folder is still there.
  else if (fx.path === THIS_PC) restoreLastPath();
  dirty();
}

function preparePopout() {
  popoutHandoff = true;
  saveTransfer();
}

/** What Files carries to its next webview. The shell asks for this after
 *  every change and serialises it to compare with the last copy, so the
 *  folder listing - every entry of a folder that can hold tens of thousands -
 *  is left out of that: the next open re-reads the folder anyway (see
 *  `opened`), and stringifying it on every keystroke in the filter box was
 *  pure cost. The one hand-off that still wants it is a pop-out, which asks
 *  for `{ listing: true }` so its first frame is the folder, not skeletons. */
function exportState(options) {
  const withListing = options?.listing === true;
  return {
    roots: fx.roots, bookmarks: fx.bookmarks, path: fx.path, listing: withListing ? fx.listing : null, error: fx.error,
    open: [...fx.open], history: fx.history, forward: fx.forward,
    filter: fx.filter, kinds: [...fx.kinds], exts: [...fx.exts],
    sort: fx.sort, desc: fx.desc, showHidden: fx.showHidden, typesOpen: fx.typesOpen,
    thumbsOn: fx.thumbsOn, previewPane: fx.previewPane,
    sideWidth: fx.sideWidth, previewWidth: fx.previewWidth,
    scrollTop: fx.scrollTop, scrollMemory: [...fx.scrollMemory],
  };
}

function rememberWindowSize(width, height) {
  if (!window.wintExternalToolChrome) return;
  fx.windowWidth = Math.max(480, Math.round(Number(width) || fx.windowWidth));
  fx.windowHeight = Math.max(320, Math.round(Number(height) || fx.windowHeight));
  rememberLayout();
}

/** `loading` is deliberately not carried across: it describes a listing running
 *  in a webview that is gone, whose result can never arrive, and restoring it
 *  true would show skeletons nothing will ever replace. `opened` re-reads the
 *  folder instead. */
function importState(state) {
  if (!state) return;
  fx.roots = state.roots || [];
  fx.bookmarks = state.bookmarks || [];
  fx.path = state.path || THIS_PC;
  fx.listing = state.listing || null;
  fx.error = state.error || "";
  // A window handed on mid-folder opens where the last one was looking.
  fx.scrollTop = Number(state.scrollTop) || 0;
  fx.scrollMemory = new Map(Array.isArray(state.scrollMemory) ? state.scrollMemory : []);
  fx.open = new Set(state.open || []);
  fx.history = state.history || [];
  fx.forward = state.forward || [];
  fx.filter = state.filter || "";
  fx.kinds = new Set(state.kinds || []);
  fx.exts = new Set(state.exts || []);
  fx.sort = state.sort || "name";
  fx.desc = !!state.desc;
  fx.showHidden = !!state.showHidden;
  fx.typesOpen = !!state.typesOpen;
  fx.thumbsOn = !!state.thumbsOn;
  fx.previewPane = !!state.previewPane;
  if (state.sideWidth) fx.sideWidth = clampSide(state.sideWidth);
  if (state.previewWidth) fx.previewWidth = clampPreview(state.previewWidth);
  fx.loading = false;
  if (fx.listing) fx.tree.set(fx.path, { entries: fx.listing.entries.filter((entry) => entry.isDir), error: "", loading: false });
  if (fx.host) render();
}

try {
  const transfer = JSON.parse(localStorage.getItem(TRANSFER_KEY) || "null");
  if (transfer && Date.now() - transfer.savedAt < 30000) {
    importState(transfer.state);
    localStorage.removeItem(TRANSFER_KEY);
  }
} catch (_) { /* An empty explorer is a safe start when storage is unavailable. */ }

window.wintExplorer = { mount, render, opened, preparePopout, exportState, importState, openInNewWindow, rememberWindowSize };
})();
