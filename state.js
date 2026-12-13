// The project, the selection, and Undo/Redo.
const PICTURE_DEFAULT = 5;     // seconds a picture shows when added (Tools > Options)
const TITLE_DEFAULT = 3.5;     // seconds a title shows
const MIN_LEN = 0.25;          // shortest clip after trimming

const DEFAULT_STYLE = { font: "Arial", color: "#ffffff", bg: "#1b3a8a", size: 9, anim: "fade", pos: "center" };

function newProject() {
  return { version: 1, collections: [{ id: "c1", name: "My Clips", items: [] }], media: {}, video: [], overlays: [], music: [], audioBalance: 0.5 };
}

const S = {
  project: newProject(),
  path: null,
  dirty: false,
  collection: "c1",          // current collection id
  sel: null,                 // { track: "video"|"overlays"|"music"|"collection", id }
  view: "storyboard",
  zoom: 10,                  // timeline pixels per second
  expanded: true,            // Video track shows Transition + Audio rows
  undo: [], redo: [],
  clipboard: null,
  nextId: 1,
};

const uid = (p = "i") => p + (S.nextId++) + "_" + Math.random().toString(36).slice(2, 6);

function settings() {
  return {
    pictureDur: parseFloat(localStorage.getItem("pictureDur")) || PICTURE_DEFAULT,
    titleDur: parseFloat(localStorage.getItem("titleDur")) || TITLE_DEFAULT,
  };
}

// ---- Timing ----
// itemDur = length of the source part used; itemLen = how long it shows (speed effects change it).
// Clips overlap under a transition, so the movie is shorter than the clips added up (fx.js layout).
function itemDur(it) { return it.kind === "title" ? it.dur : it.out - it.in; }
const isVideoItem = (it) => { const m = mediaOf(it); return !!(m && m.type === "video"); };
function itemSpeed(it) { return isVideoItem(it) ? FX.speedOf(it.effects) : 1; }
function itemLen(it) { return FX.clipFrames(it, isVideoItem) / FX.FPS; }
let _layoutKey = null, _layout = null;
function layout() {
  const key = JSON.stringify(S.project.video.map((it) => [it.id, it.kind, it.in, it.out, it.dur, it.effects, it.trans, isVideoItem(it)]));
  if (key !== _layoutKey) {
    const L = FX.layout(S.project.video, isVideoItem);
    _layout = { list: S.project.video.map((it, i) => ({ it, i, start: L.items[i].start, end: L.items[i].start + L.items[i].len, len: L.items[i].len, tin: L.items[i].tin, tout: L.items[i].tout })), length: L.length };
    _layoutKey = key;
  } else _layout.list.forEach((x, i) => { x.it = S.project.video[i]; });
  return _layout.list;
}
function movieLength() { layout(); return _layout.length; }
// The clip showing at time t (under a transition: the clip that is going away).
function itemAt(t) {
  const L = layout();
  if (!L.length) return null;
  for (const x of L) if (t >= x.start && t < x.end) return x;
  return t >= L[L.length - 1].end ? null : L[0];
}
// What the monitor shows at time t: one clip, or two clips and how far the transition has got.
function framesAt(t) {
  const L = layout();
  if (!L.length) return null;
  let b = null;
  for (const x of L) if (x.start <= t + 1e-6) b = x;
  if (!b) b = L[0];
  if (t >= b.end) return null;
  if (b.i > 0 && b.tin > 0 && t < b.start + b.tin) return { a: L[b.i - 1], b, p: (t - b.start) / b.tin, trans: b.it.trans.id };
  return { a: null, b, p: 0 };
}
function transitionDur() { return parseFloat(localStorage.getItem("transDur")) || FX.DEFAULT_TRANSITION_DUR; }
function startOf(id) { const x = layout().find((x) => x.it.id === id); return x ? x.start : 0; }
function mediaOf(it) { return it && it.kind === "media" ? S.project.media[it.mediaId] : null; }
function effectNames(it) { return (it.effects || []).map((id) => FX.EFFECT[id] ? FX.EFFECT[id].name : id); }
function itemName(it) {
  if (it.kind === "title") return it.text.split("\n").find((l) => l.trim()) || "Title";
  const m = mediaOf(it); return m ? m.name : "Missing";
}
function findItem(track, id) { return (S.project[track] || []).find((x) => x.id === id); }
function selectedItem() { return S.sel && ["video", "music", "overlays"].includes(S.sel.track) ? findItem(S.sel.track, S.sel.id) : null; }
// The two built-in collections.
const FX_COLLECTIONS = [{ id: "fx:effects", name: "Video Effects", type: "effect" }, { id: "fx:transitions", name: "Video Transitions", type: "transition" }];
const fxCollection = () => FX_COLLECTIONS.find((c) => c.id === S.collection) || null;
function currentCollection() { return S.project.collections.find((c) => c.id === S.collection) || S.project.collections[0]; }

// ---- Undo / Redo ----
// Every edit goes through change(label, fn) so it can be undone.
function snapshot() {
  const p = S.project;
  const names = Object.fromEntries(Object.entries(p.media).map(([k, m]) => [k, m.name]));
  return JSON.stringify({ collections: p.collections, video: p.video, overlays: p.overlays, music: p.music, audioBalance: p.audioBalance, names });
}
function restore(snap) {
  const { names, ...rest } = JSON.parse(snap);
  Object.assign(S.project, rest);
  for (const [k, n] of Object.entries(names || {})) if (S.project.media[k]) S.project.media[k].name = n;
}

function change(label, fn) {
  const before = snapshot();
  const r = fn();
  if (r === false) return false;
  S.undo.push({ label, snap: before });
  if (S.undo.length > 100) S.undo.shift();
  S.redo = [];
  markDirty();
  refresh();
  return true;
}
function doUndo() {
  const u = S.undo.pop(); if (!u) return;
  S.redo.push({ label: u.label, snap: snapshot() });
  restore(u.snap); fixSelection(); markDirty(); refresh();
  setStatus("Undid " + u.label);
}
function doRedo() {
  const r = S.redo.pop(); if (!r) return;
  S.undo.push({ label: r.label, snap: snapshot() });
  restore(r.snap); fixSelection(); markDirty(); refresh();
  setStatus("Redid " + r.label);
}
function fixSelection() {
  if (!S.sel) return;
  if (S.sel.track === "collection") { if (!S.project.media[S.sel.id]) S.sel = null; }
  else if (S.sel.track === "trans") { const it = findItem("video", S.sel.id); if (!it || !it.trans) S.sel = null; }
  else if (S.sel.track === "fx") { /* built-in, always there */ }
  else if (!findItem(S.sel.track, S.sel.id)) S.sel = null;
  if (!S.project.collections.find((c) => c.id === S.collection) && !fxCollection()) S.collection = S.project.collections[0]?.id;
}

function markDirty() { S.dirty = true; updateTitle(); }
function updateTitle() {
  const name = S.path ? S.path.split(/[\\/]/).pop().replace(/\.rmproj$/i, "") : "Untitled";
  const t = `${name}${S.dirty ? " *" : ""} - ${APP_NAME}`;
  $("titleText").textContent = t; document.title = t;
}

// Everything that draws the project re-draws from here.
function refresh() {
  renderCollections();
  renderBoard();
  Player.onProjectChanged();
  updateToolbar();
}
