// Commands, importing, project files, keyboard, and start-up.

// ======================= Importing =======================
async function importDialog(kind) {
  const files = await api.importDialog(kind);
  if (files.length) await importFiles(files);
}

// Imports files into the current collection. Returns the media ids (in order).
async function importFiles(paths) {
  paths = await Promise.all(paths);       // the web version hands over promises for dropped files
  const ids = [], bad = [], added = [];
  const col = currentCollection();
  if (fxCollection()) S.collection = col.id;
  for (let i = 0; i < paths.length; i++) {
    const p = paths[i];
    setStatus(`Importing ${i + 1} of ${paths.length}: ${p.split(/[\\/]/).pop()}`);
    const existing = Object.values(S.project.media).find((m) => m.path.toLowerCase() === p.toLowerCase());
    if (existing) { ids.push(existing.id); if (!col.items.includes(existing.id)) added.push(existing.id); continue; }
    if (!(await api.kind(p))) { bad.push(`${p.split(/[\\/]/).pop()} — this type of file isn't supported`); continue; }
    try {
      const info = await api.probe(p);
      const id = uid("m");
      S.project.media[id] = { id, ...info, thumb: null, proxy: null };
      ids.push(id); added.push(id);
    } catch (e) {
      bad.push(`${p.split(/[\\/]/).pop()} — ${cleanErr(e).split("\n")[0]}`);
    }
  }
  if (added.length) change("Import", () => { added.forEach((id) => { if (!col.items.includes(id)) col.items.push(id); }); });
  setStatus();
  for (const id of added) prepareMedia(S.project.media[id]);
  if (bad.length) msgBox(`Xianten's Movie Creator couldn't import ${bad.length === 1 ? "this file" : "these files"}:`, { type: "warning", detail: bad.join("\n") });
  colSel.clear(); added.forEach((id) => colSel.add(id));
  renderCollections();
  return ids;
}

function cleanErr(e) { return String(e && e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ""); }

// Thumbnail, and a preview copy if the built-in player can't open the file.
async function prepareMedia(m) {
  if (!m || m._missing) return;
  if (!m.thumb || !(await api.exists(m.thumb))) {
    try { m.thumb = await api.thumb(m); } catch { m.thumb = null; }
    renderCollections(); renderBoard();
  }
  if (m.proxy && !(await api.exists(m.proxy))) m.proxy = null;
  if (!m.playable && !m.proxy) requestProxy(m);
}

async function requestProxy(m, force) {
  if (m.proxy || m._proxyPct !== undefined) return;
  if (force) m.playable = false;
  m._proxyPct = 0;
  renderCollections();
  try {
    m.proxy = await api.proxy(m.id, { path: m.path, type: m.type, duration: m.duration });
  } catch (e) {
    msgBox(`Xianten's Movie Creator can't preview "${m.name}".`, { type: "warning", detail: cleanErr(e) });
  }
  delete m._proxyPct;
  renderCollections(); Player.render(); Player.update();
}

// ======================= Adding and moving clips =======================
function newVideoItem(mediaId) {
  const m = S.project.media[mediaId];
  return { id: uid("v"), kind: "media", mediaId, in: 0, out: m.type === "image" ? settings().pictureDur : m.duration };
}
function addToVideo(ids, idx) {
  const items = ids.filter((id) => S.project.media[id] && S.project.media[id].type !== "audio").map(newVideoItem);
  if (!items.length) return;
  idx = idx == null ? S.project.video.length : clamp(idx, 0, S.project.video.length);
  change(items.length > 1 ? "Add Clips" : "Add Clip", () => { S.project.video.splice(idx, 0, ...items); });
  S.sel = { track: "video", id: items[0].id };
  Player.showTimeline(startOf(items[0].id));
  refresh();
}
function addMusic(ids, time) {
  let t = time ?? S.project.music.reduce((e, mu) => Math.max(e, mu.start + mu.out - mu.in), 0);
  const items = [];
  for (const id of ids) {
    const m = S.project.media[id]; if (!m || m.type !== "audio") continue;
    items.push({ id: uid("a"), mediaId: id, start: t, in: 0, out: m.duration, volume: 1 });
    t += m.duration;
  }
  if (!items.length) return;
  change("Add Music", () => { S.project.music.push(...items); });
  S.sel = { track: "music", id: items[0].id };
  refresh();
}
function moveVideoItem(id, idx) {
  const v = S.project.video, from = v.findIndex((x) => x.id === id);
  if (from < 0) return;
  if (idx === from || idx === from + 1) return;
  change("Move", () => { const [it] = v.splice(from, 1); v.splice(idx > from ? idx - 1 : idx, 0, it); });
  S.sel = { track: "video", id };
  Player.showTimeline(startOf(id));
  refresh();
}

// ======================= Split / Combine / Trim =======================
function playheadTime() { return Player.mode === "timeline" ? Player.t : null; }

function splitTarget() {
  const t = playheadTime(); if (t === null) return null;
  const sel = selectedItem();
  if (sel && S.sel.track === "music") {
    const off = t - sel.start, len = sel.out - sel.in;
    return off > MIN_LEN && off < len - MIN_LEN ? { track: "music", it: sel, off } : null;
  }
  if (sel && S.sel.track === "overlays") {
    const off = t - sel.start;
    return off > MIN_LEN && off < sel.dur - MIN_LEN ? { track: "overlays", it: sel, off } : null;
  }
  const x = itemAt(t);
  if (!x) return null;
  const off = t - x.start;
  return off > MIN_LEN && off < x.len - MIN_LEN ? { track: "video", it: x.it, off: off * itemSpeed(x.it) } : null;
}

function doSplit() {
  const s = splitTarget();
  if (!s) { setStatus("Move the playhead inside a clip to split it."); return; }
  const { track, it, off } = s;
  const b = { ...JSON.parse(JSON.stringify(it)), id: uid(track === "video" ? "v" : track === "music" ? "a" : "o") };
  delete b.trans;
  change("Split", () => {
    if (track === "overlays") { b.start = it.start + off; b.dur = it.dur - off; it.dur = off; S.project.overlays.push(b); return; }
    if (track === "music") { b.start = it.start + off; b.in = it.in + off; it.out = it.in + off; S.project.music.push(b); return; }
    if (it.kind === "title") { b.dur = it.dur - off; it.dur = off; }
    else if (mediaOf(it).type === "image") { b.out = it.out - off; it.out = off; }
    else { b.in = it.in + off; it.out = it.in + off; }
    S.project.video.splice(S.project.video.indexOf(it) + 1, 0, b);
  });
  S.sel = { track, id: b.id };
  refresh();
}

function combineTarget() {
  const it = selectedItem(); if (!it) return null;
  if (S.sel.track === "video") {
    const v = S.project.video, i = v.indexOf(it), n = v[i + 1];
    if (n && it.kind === "media" && n.kind === "media" && n.mediaId === it.mediaId && mediaOf(it).type === "video" && Math.abs(n.in - it.out) < 0.02) return { track: "video", it, n };
  }
  if (S.sel.track === "music") {
    const n = S.project.music.find((x) => x !== it && x.mediaId === it.mediaId && Math.abs(x.in - it.out) < 0.02 && Math.abs(x.start - (it.start + it.out - it.in)) < 0.02);
    if (n) return { track: "music", it, n };
  }
  return null;
}
function doCombine() {
  const c = combineTarget(); if (!c) return;
  change("Combine", () => {
    c.it.out = c.n.out;
    S.project[c.track] = S.project[c.track].filter((x) => x !== c.n);
  });
}

function trimAt(which) {
  const it = selectedItem(); if (!it) return;
  const t = playheadTime(); if (t === null) return;
  const track = S.sel.track;
  const start = track === "video" ? startOf(it.id) : it.start;
  const len = track === "video" ? itemLen(it) : track === "music" ? it.out - it.in : it.dur;
  const sp = track === "video" ? itemSpeed(it) : 1;
  const off0 = t - start, off = off0 * sp;
  if (off0 <= 0 || off0 >= len) { setStatus("Move the playhead inside the selected clip first."); return; }
  change(which === "start" ? "Set Start Trim Point" : "Set End Trim Point", () => {
    if (which === "start") {
      if (track === "overlays") { it.start += off; it.dur -= off; }
      else if (track === "music") { it.in += off; it.start += off; }
      else if (it.kind === "title") it.dur -= off;
      else if (mediaOf(it).type === "image") it.out -= off;
      else it.in += off;
    } else {
      if (track === "overlays") it.dur = off;
      else if (it.kind === "title") it.dur = off;
      else if (track === "video" && mediaOf(it).type === "image") it.out = off;
      else it.out = it.in + off;
    }
  });
  if (track === "video") Player.showTimeline(startOf(it.id));
}
function clearTrim() {
  const it = selectedItem(); if (!it) return;
  const m = S.sel.track === "video" ? mediaOf(it) : S.sel.track === "music" ? S.project.media[it.mediaId] : null;
  if (!m) return;
  change("Clear Trim Points", () => {
    if (m.type === "image") it.out = settings().pictureDur;
    else { if (S.sel.track === "music") it.start = Math.max(0, it.start - it.in); it.in = 0; it.out = m.duration; }
  });
}

// ======================= Clip > Audio =======================
// The selected clip whose sound can be changed: a music clip, or a video clip that has sound.
function audioTarget() {
  const it = selectedItem(); if (!it) return null;
  if (S.sel.track === "music") return { track: "music", it };
  if (S.sel.track === "video") { const m = mediaOf(it); if (m && m.type === "video" && m.hasAudio) return { track: "video", it }; }
  return null;
}
function toggleAudio(key, label) {
  const a = audioTarget(); if (!a) return;
  change(label, () => { if (a.it[key]) delete a.it[key]; else a.it[key] = true; });
  setStatus(`${label} ${a.it[key] ? "on" : "off"} for ${a.track === "music" ? (S.project.media[a.it.mediaId] || {}).name : itemName(a.it)}`);
}

// ======================= Nudge =======================
// Moves the selected timeline clip a little. A video clip nudged left overlaps the clip
// before it (a Fade fills the overlap, like dragging); nudged right it overlaps less.
function nudgeTarget() {
  if (S.view !== "timeline") return null;
  const it = selectedItem(); if (!it) return null;
  if (S.sel.track === "video") return S.project.video.indexOf(it) > 0 ? { track: "video", it } : null;
  return { track: S.sel.track, it };
}
function nudgeStep() { return clamp(Math.round(4 / S.zoom * FX.FPS) / FX.FPS, 1 / FX.FPS, 1); }
function nudge(dir) {
  const n = nudgeTarget(); if (!n) return;
  const step = nudgeStep(), it = n.it;
  if (n.track !== "video") {
    if (dir < 0 && it.start <= 0) return;
    change(dir < 0 ? "Nudge Left" : "Nudge Right", () => { it.start = Math.max(0, it.start + dir * step); });
    return;
  }
  const x = layout().find((y) => y.it.id === it.id);
  const cur = x ? x.tin : 0, nd = cur - dir * step;
  if (dir > 0 && cur <= 0) { setStatus("The clip already starts right after the one before it."); return; }
  change(dir < 0 ? "Nudge Left" : "Nudge Right", () => {
    if (nd < 1 / FX.FPS) delete it.trans;
    else it.trans = { id: it.trans ? it.trans.id : "fade", dur: nd };
  });
  const y = layout().find((z) => z.it.id === it.id);
  if (it.trans && y && Math.abs(y.tin - cur) < 1e-6) setStatus("The overlap can't be longer than half of either clip.");
}

// ======================= Delete / Clipboard =======================
function doDelete() {
  if (!S.sel) return;
  if (S.sel.track === "collection") {
    const ids = colSel.size ? [...colSel] : [S.sel.id];
    const col = currentCollection();
    change(ids.length > 1 ? "Delete Clips" : "Delete Clip", () => {
      col.items = col.items.filter((x) => !ids.includes(x));
      // Forget the file completely if nothing else uses it.
      for (const id of ids) {
        const used = S.project.collections.some((c) => c.items.includes(id)) || S.project.video.some((v) => v.mediaId === id) || S.project.music.some((m) => m.mediaId === id);
        if (!used) delete S.project.media[id];
      }
    });
    colSel.clear(); S.sel = null;
    refresh(); return;
  }
  if (S.sel.track === "trans") {
    const it = findItem("video", S.sel.id);
    if (it && it.trans) change("Delete Transition", () => { delete it.trans; });
    S.sel = null; refresh(); return;
  }
  if (S.sel.track === "fx") return;
  const { track, id } = S.sel;
  const list = S.project[track];
  const i = list.findIndex((x) => x.id === id);
  if (i < 0) return;
  change("Delete", () => { list.splice(i, 1); });
  const next = list[i] || list[i - 1];
  S.sel = next ? { track, id: next.id } : null;
  refresh();
}
function doCopy(cut) {
  if (!S.sel) return;
  if (S.sel.track === "fx") return;
  if (S.sel.track === "trans") { if (cut) doDelete(); return; }
  if (S.sel.track === "collection") S.clipboard = { track: "collection", ids: colSel.size ? [...colSel] : [S.sel.id], cut };
  else { const it = selectedItem(); if (!it) return; S.clipboard = { track: S.sel.track, item: JSON.parse(JSON.stringify(it)) }; }
  if (cut) doDelete();
}
function doPaste() {
  const c = S.clipboard; if (!c) return;
  if (c.track === "collection") {
    const col = currentCollection();
    change("Paste", () => { c.ids.forEach((id) => { if (S.project.media[id] && !col.items.includes(id)) col.items.push(id); }); });
    return;
  }
  const it = { ...JSON.parse(JSON.stringify(c.item)), id: uid("p") };
  if (it.mediaId && !S.project.media[it.mediaId]) return;
  if (c.track === "video") {
    const sel = selectedItem();
    const idx = sel && S.sel.track === "video" ? S.project.video.indexOf(sel) + 1 : S.project.video.length;
    change("Paste", () => { S.project.video.splice(idx, 0, it); });
  } else {
    it.start = playheadTime() ?? 0;
    change("Paste", () => { S.project[c.track].push(it); });
  }
  S.sel = { track: c.track, id: it.id };
  refresh();
}

// ======================= Project files =======================
function projectJson() {
  const media = {};
  for (const [k, m] of Object.entries(S.project.media)) { const { _proxyPct, _missing, ...keep } = m; media[k] = keep; }
  return JSON.stringify({ app: "Xianten's Movie Creator", ...S.project, media }, null, 1);
}

async function saveProject(saveAs) {
  try {
    const p = await api.saveProject(projectJson(), S.path, saveAs);
    if (!p) return false;
    S.path = p; S.dirty = false; updateTitle();
    setStatus("Project saved: " + p);
    return true;
  } catch (e) { await msgBox("Xianten's Movie Creator couldn't save the project.", { type: "error", detail: cleanErr(e) }); return false; }
}

// Ask to save before throwing away changes. Returns false if the user cancels.
async function confirmDiscard() {
  if (!S.dirty) return true;
  const name = S.path ? S.path.split(/[\\/]/).pop() : "Untitled";
  const r = await msgBox(`Do you want to save changes to ${name}?`, { type: "warning", buttons: ["Yes", "No", "Cancel"], cancelId: 2 });
  if (r === 2) return false;
  if (r === 0) return await saveProject(false);
  return true;
}

function resetTo(project, path) {
  Player.pause();
  closeTitles();
  S.project = project; S.path = path; S.dirty = false;
  S.undo = []; S.redo = []; S.sel = null; colSel.clear();
  S.collection = project.collections[0]?.id;
  Player.mode = "timeline"; Player.clipId = null; Player.t = 0;
  updateTitle(); refresh();
}

async function newProjectCmd() {
  if (!(await confirmDiscard())) return;
  resetTo(newProject(), null);
}

async function openProject(filePath) {
  if (!(await confirmDiscard())) return;
  let r;
  try { r = await api.openProject(filePath); } catch (e) { return msgBox("Xianten's Movie Creator couldn't open that file.", { type: "error", detail: cleanErr(e) }); }
  if (!r) return;
  let p;
  try { p = JSON.parse(r.json); if (![APP_NAME, "Reelmaker"].includes(p.app) || !Array.isArray(p.video)) throw new Error("This isn't a " + APP_NAME + " project."); }
  catch (e) { return msgBox("Xianten's Movie Creator couldn't open that file.", { type: "error", detail: e.message }); }
  delete p.app;
  p.overlays = p.overlays || []; p.music = p.music || []; p.collections = p.collections || [{ id: "c1", name: "My Clips", items: Object.keys(p.media) }];
  if (!p.collections.length) p.collections.push({ id: "c1", name: "My Clips", items: [] });
  // Files that moved: let the user find them.
  for (const m of Object.values(p.media)) {
    if (await api.exists(m.path)) continue;
    const ans = await msgBox(`Xianten's Movie Creator can't find "${m.path}".`, { type: "warning", buttons: ["Browse...", "Skip"], detail: "If the file was moved or renamed, click Browse to find it." });
    const found = ans === 0 ? await api.locate(m.name) : null;
    if (found) { m.path = found; m.thumb = null; m.proxy = null; } else m._missing = true;
  }
  resetTo(p, r.path);
  for (const m of Object.values(p.media)) prepareMedia(m);
  setStatus("Opened " + r.path);
}

// ======================= Commands =======================
const CMDS = {
  newProject: newProjectCmd,
  openProject: () => openProject(),
  saveProject: () => saveProject(false),
  saveProjectAs: () => saveProject(true),
  saveMovie: () => saveMovieWizard("best"),
  saveMovieEmail: () => saveMovieWizard("email"),
  importAny: () => importDialog("any"),
  exit: () => api.win.close(),
  undo: doUndo, redo: doRedo,
  cut: () => doCopy(true), copy: () => doCopy(false), paste: doPaste, delete: doDelete,
  clearBoard: async () => {
    if (await msgBox(`Remove everything from the ${S.view}? Your collections are not changed.`, { type: "question", buttons: ["Yes", "No"] }) !== 0) return;
    change("Clear " + (S.view === "timeline" ? "Timeline" : "Storyboard"), () => { S.project.video = []; S.project.music = []; S.project.overlays = []; });
    S.sel = null; Player.showTimeline(0);
  },
  rename: () => { if (S.sel && S.sel.track === "collection") renameClip(S.sel.id); },
  showStoryboard: () => setView("storyboard"),
  showTimeline: () => setView("timeline"),
  toggleView: () => setView(S.view === "storyboard" ? "timeline" : "storyboard"),
  showTasks: () => setLeftMode(leftMode === "tasks" ? "hidden" : "tasks"),
  showCollections: () => setLeftMode(leftMode === "collections" ? "hidden" : "collections"),
  collectionsUp: () => setLeftMode("collections"),
  zoomIn: () => { if (S.view === "timeline") zoomStep(1); },
  zoomOut: () => { if (S.view === "timeline") zoomStep(-1); },
  zoomFit: () => { if (S.view === "timeline") zoomFit(); },
  fullScreen: () => { if (document.fullscreenElement) document.exitFullscreen(); else $("screen").requestFullscreen(); },
  titles: startTitles,
  audioLevels, options: optionsDialog, about: aboutDialog,
  tips: () => { setLeftMode("tasks"); page = "tips"; renderLeft(); },
  viewEffects: () => { S.collection = "fx:effects"; colSel.clear(); renderCollections(); },
  viewTransitions: () => { S.collection = "fx:transitions"; colSel.clear(); renderCollections(); },
  videoEffects: () => { const id = S.sel && S.sel.track === "video" ? S.sel.id : S.lastVideoSel; if (id && findItem("video", id)) videoEffectsDialog(id); },
  addToBoard: () => {
    if (S.sel && S.sel.track === "fx") return addFxToSelected(S.sel.type, S.sel.id);
    const ids = colSel.size ? currentCollection().items.filter((x) => colSel.has(x)) : S.sel && S.sel.track === "collection" ? [S.sel.id] : [];
    const audio = ids.filter((id) => S.project.media[id]?.type === "audio");
    addToVideo(ids, null);
    if (audio.length) { setView("timeline"); addMusic(audio, null); }
  },
  trimStart: () => trimAt("start"), trimEnd: () => trimAt("end"), clearTrim,
  split: doSplit, combine: doCombine,
  audioMute: () => toggleAudio("mute", "Mute"), audioFadeIn: () => toggleAudio("fadeIn", "Fade In"), audioFadeOut: () => toggleAudio("fadeOut", "Fade Out"),
  audioVolume: () => { const a = audioTarget(); if (a) clipVolume(a.track, a.it.id); },
  nudgeLeft: () => nudge(-1), nudgeRight: () => nudge(1),
  playTimeline: () => { if (Player.mode !== "timeline") Player.showTimeline(Player.t = 0); Player.toggle(); },
  playPause: () => Player.toggle(),
  playClip: () => {
    if (S.sel && S.sel.track === "collection") { if (Player.mode === "clip" && Player.clipId === S.sel.id) Player.toggle(); else { Player.loadClip(S.sel.id); Player.play(); } }
    else if (S.sel && S.sel.track === "video") { Player.showTimeline(startOf(S.sel.id)); Player.play(); }
  },
  stop: () => Player.stop(),
  rewind: () => Player.showTimeline(0),
  back: () => Player.back(), forward: () => Player.forward(),
  prevFrame: () => Player.step(-1), nextFrame: () => Player.step(1),
  takePicture: () => Player.takePicture(),
};

function run(name) {
  const f = CMDS[name];
  if (!f) return;
  closeMenus();
  Promise.resolve(f()).catch((e) => { console.error(e); msgBox("Something went wrong.", { type: "error", detail: cleanErr(e) }); });
}

function updateToolbar() {
  $("tbUndo").classList.toggle("disabled", !S.undo.length);
  $("tbRedo").classList.toggle("disabled", !S.redo.length);
  $("tbUndo").title = S.undo.length ? `Undo ${S.undo[S.undo.length - 1].label} (Ctrl+Z)` : "Undo (Ctrl+Z)";
  $("tbRedo").title = S.redo.length ? `Redo ${S.redo[S.redo.length - 1].label} (Ctrl+Y)` : "Redo (Ctrl+Y)";
}

// ======================= Keyboard =======================
const KEYS = {
  "ctrl+n": "newProject", "ctrl+o": "openProject", "ctrl+s": "saveProject", "f12": "saveProjectAs", "ctrl+p": "saveMovie", "ctrl+i": "importAny",
  "ctrl+z": "undo", "ctrl+y": "redo", "ctrl+x": "cut", "ctrl+c": "copy", "ctrl+v": "paste", "delete": "delete", "ctrl+delete": "clearBoard", "f2": "rename",
  "ctrl+t": "toggleView", "pagedown": "zoomIn", "pageup": "zoomOut", "f9": "zoomFit", "alt+enter": "fullScreen",
  "ctrl+d": "addToBoard", "ctrl+shift+i": "trimStart", "ctrl+shift+o": "trimEnd", "ctrl+shift+delete": "clearTrim", "ctrl+l": "split", "ctrl+m": "combine", "ctrl+u": "audioVolume", "ctrl+shift+b": "nudgeLeft", "ctrl+shift+n": "nudgeRight",
  "ctrl+w": "playTimeline", "ctrl+k": "stop", "ctrl+q": "rewind", "ctrl+alt+arrowleft": "back", "ctrl+alt+arrowright": "forward",
  "alt+arrowleft": "prevFrame", "alt+arrowright": "nextFrame", " ": "playPause", "f1": "tips",
};
function initKeys() {
  addEventListener("keydown", (e) => {
    if (e.target.matches("input, textarea, select")) return;
    if (document.querySelector("#modalLayer .dlg")) { if (e.key === "Escape") document.querySelector("#modalLayer .dlg .titlebar .x")?.click(); return; }
    const k = (e.ctrlKey ? "ctrl+" : "") + (e.altKey ? "alt+" : "") + (e.shiftKey ? "shift+" : "") + e.key.toLowerCase();
    if (k === "escape") { closeMenus(); return; }
    if (k === "ctrl+a" && S.sel && S.sel.track === "collection") { e.preventDefault(); currentCollection().items.forEach((x) => colSel.add(x)); renderCollections(); return; }
    // Plain arrow keys move the selection along the storyboard.
    if ((k === "arrowleft" || k === "arrowright") && S.sel && S.sel.track === "video") {
      const v = S.project.video, i = v.findIndex((x) => x.id === S.sel.id), n = v[i + (k === "arrowright" ? 1 : -1)];
      if (n) { e.preventDefault(); selectItem("video", n.id); }
      return;
    }
    const cmd = KEYS[k];
    if (cmd) { e.preventDefault(); run(cmd); }
  });
}

// ======================= Resizable panes =======================
function initSplitters() {
  const drag = (id, apply) => $(id).addEventListener("mousedown", (e) => {
    e.preventDefault();
    const mv = (ev) => apply(ev);
    const up = () => { removeEventListener("mousemove", mv); removeEventListener("mouseup", up); Player.fitStage(); if (S.view === "storyboard") renderStoryboard(); };
    addEventListener("mousemove", mv); addEventListener("mouseup", up);
  });
  const sizes = JSON.parse(localStorage.getItem("paneSizes") || "{}");
  const save = () => localStorage.setItem("paneSizes", JSON.stringify(sizes));
  const apply = () => {
    if (sizes.left) $("leftPane").style.width = sizes.left + "px";
    if (sizes.mon) $("monitor").style.width = sizes.mon + "px";
    if (sizes.low) $("lower").style.height = sizes.low + "px";
  };
  apply();
  drag("leftSplit", (e) => { sizes.left = clamp(e.clientX - $("leftPane").getBoundingClientRect().left, 160, 420); apply(); save(); });
  drag("rightSplit", (e) => { sizes.mon = clamp($("monitor").getBoundingClientRect().right - e.clientX, 220, innerWidth * 0.6); apply(); save(); Player.fitStage(); });
  drag("hSplit", (e) => { sizes.low = clamp($("lower").getBoundingClientRect().bottom - e.clientY, 120, innerHeight - 260); apply(); save(); });
}

// ======================= Start-up =======================
function init() {
  buildMenubar();
  $("btnMin").onclick = () => api.win.min();
  $("btnMax").onclick = () => api.win.max();
  $("btnClose").onclick = () => api.win.close();
  $("titlebar").addEventListener("dblclick", (e) => { if (!e.target.closest(".wbtns")) api.win.max(); });
  api.win.onState((max) => document.body.classList.toggle("maximized", max));
  document.querySelectorAll("[data-cmd]").forEach((b) => b.addEventListener("click", () => { if (!b.classList.contains("disabled")) run(b.dataset.cmd); }));
  $("paneClose").onclick = () => { if (page !== "tasks") closeTitles(); setLeftMode("hidden"); };
  // Dropping files anywhere else must not open them in the window.
  addEventListener("dragover", (e) => e.preventDefault());
  addEventListener("drop", (e) => e.preventDefault());
  api.onExportProgress((p) => exportProgressFn && exportProgressFn(p));
  api.onProxyProgress((id, p) => {
    const m = S.project.media[id]; if (!m) return;
    m._proxyPct = p;
    const b = document.querySelector(`#clips .clip[data-id="${id}"] .busy`);
    if (b) b.textContent = `Preparing… ${Math.round(p * 100)}%`;
  });
  api.onCloseRequest(async () => { if (await confirmDiscard()) api.closeOk(); });
  api.onOpenPath((p) => openProject(p));
  Player.init();
  initStoryboardDrop();
  initTimeline();
  initCollectionPane();
  initSplitters();
  initKeys();
  S.view = localStorage.getItem("view") === "timeline" ? "timeline" : "storyboard";
  const sv = setView; window.setView = (v) => { sv(v); localStorage.setItem("view", S.view); };
  setLeftMode("tasks");
  updateTitle();
  refresh();
}
init();
