// Storyboard and Timeline (bottom of the window).
const ZOOMS = [1, 2, 3, 5, 7, 10, 15, 22, 32, 48, 70, 100, 150, 220];
const DRAG_MEDIA = "application/x-reel-media";
const DRAG_ITEM = "application/x-reel-item";
const DRAG_FX = "application/x-reel-fx";
let dragFx = null;          // { type: "effect"|"transition", id } while one is being dragged
let dragItemId = null;      // the storyboard/timeline clip being dragged (if any)
let dragGrab = 0;           // where on the timeline clip the mouse grabbed it (pixels from its left edge)

function renderBoard() {
  document.body.classList.toggle("storyboard", S.view === "storyboard");
  document.body.classList.toggle("timeline", S.view === "timeline");
  $("showBtn").textContent = S.view === "storyboard" ? "▦ Show Timeline" : "▤ Show Storyboard";
  if (S.view === "storyboard") renderStoryboard(); else renderTimeline();
  if (!fxCollection()) $("colHint").textContent = `Drag a clip and drop it on the ${S.view} below.`;
}

function thumbFor(it, cls) {
  if (it.kind === "title") {
    const d = el("div", "cardthumb " + (cls || ""));
    d.style.background = it.bg || "#000"; d.style.color = it.color || "#fff"; d.style.fontFamily = it.font || "Arial";
    d.textContent = it.text;
    return d;
  }
  const m = mediaOf(it);
  const img = el("img", cls || "");
  if (m && m.thumb) img.src = fileUrl(m.thumb);
  img.draggable = false;
  return img;
}

function selectItem(track, id, seekTo = true) {
  S.sel = { track, id };
  if (track === "video") S.lastVideoSel = id;
  if (seekTo && track === "video") Player.showTimeline(startOf(id));
  else if (Player.mode === "clip") Player.showTimeline();
  renderBoard(); renderCollections(); updateToolbar();
}

function itemMenu(e, track, id) {
  selectItem(track, id, track === "video");
  const it = findItem(track, id);
  const items = [
    ["Cut", "cut", "Ctrl+X"], ["Copy", "copy", "Ctrl+C"], ["Paste", "paste", "Ctrl+V", () => !!S.clipboard], ["Delete", "delete", "Del"],
    "-",
  ];
  if (track === "video" || track === "music") items.push(["Split", "split", "Ctrl+L", () => !!splitTarget()], ["Combine", "combine", "Ctrl+M", () => !!combineTarget()], "-");
  items.push(["Set Start Trim Point", "trimStart", "Ctrl+Shift+I"], ["Set End Trim Point", "trimEnd", "Ctrl+Shift+O"], ["Clear Trim Points", "clearTrim", "Ctrl+Shift+Del"]);
  if (it && (it.kind === "title" || track === "overlays")) items.push("-", ["Edit Title...", () => editTitle(track, id)]);
  if (audioTarget()) items.push("-", ["Mute", "audioMute", "", null, () => !!it.mute], ["Fade In", "audioFadeIn", "", null, () => !!it.fadeIn], ["Fade Out", "audioFadeOut", "", null, () => !!it.fadeOut], ["Volume...", "audioVolume", "Ctrl+U"]);
  if (track === "video") items.push("-", ["Video Effects...", () => videoEffectsDialog(id)]);
  contextMenu(e, items);
}

// ======================= Storyboard =======================
function renderStoryboard() {
  const sb = $("storyboard");
  const scroll = sb.scrollLeft;
  sb.innerHTML = "";
  S.project.video.forEach((it, i) => {
    const picked = S.sel && ((S.sel.track === "video" && S.sel.id === it.id) || (S.sel.track === "fx" && S.lastVideoSel === it.id));
    const cell = el("div", "sbcell" + (picked ? " sel" : ""));
    cell.dataset.id = it.id;
    cell.draggable = true;
    const fr = el("div", "frame");
    fr.appendChild(thumbFor(it));
    const nfx = (it.effects || []).length;
    const star = fr.appendChild(el("div", "fx" + (nfx ? " on" : "") + (nfx > 1 ? " multi" : ""), "★"));
    star.title = it.effects && it.effects.length ? "Video effects:\n" + effectNames(it).join("\n") : "Drag a video effect here";
    star.addEventListener("dblclick", (e) => { e.stopPropagation(); videoEffectsDialog(it.id); });
    star.addEventListener("contextmenu", (e) => {
      e.stopPropagation(); selectItem("video", it.id, false);
      contextMenu(e, [["Cut", () => cutEffects(it.id), "", () => nfx > 0], ["Video Effects...", () => videoEffectsDialog(it.id)]]);
    });
    cell.appendChild(fr);
    cell.appendChild(el("div", "n", esc(itemName(it))));
    cell.title = `${itemName(it)}\nDuration: ${fmtTime(itemLen(it))}`;
    cell.addEventListener("mousedown", (e) => { if (e.button === 0) selectItem("video", it.id); });
    cell.addEventListener("dblclick", () => (it.kind === "title" ? editTitle("video", it.id) : (Player.showTimeline(startOf(it.id)), Player.play())));
    cell.addEventListener("contextmenu", (e) => itemMenu(e, "video", it.id));
    cell.addEventListener("dragstart", (e) => { dragItemId = it.id; e.dataTransfer.setData(DRAG_ITEM, it.id); e.dataTransfer.effectAllowed = "move"; });
    cell.addEventListener("dragend", () => { dragItemId = null; clearInsert(); });
    sb.appendChild(cell);
    sb.appendChild(transitionBox(S.project.video[i + 1]));
  });
  // Empty cells fill the rest, like the classic storyboard.
  const empties = Math.max(2, Math.ceil(sb.clientWidth / 172) - S.project.video.length + 1);
  for (let i = 0; i < empties; i++) {
    const cell = el("div", "sbcell emptycell");
    const fr = el("div", "frame");
    if (i === 0 && !S.project.video.length) { fr.innerHTML = `<div class="cardthumb" style="color:#666;white-space:normal">Drag media to the storyboard to begin making a movie.</div>`; }
    cell.appendChild(fr); cell.appendChild(el("div", "n", "&nbsp;"));
    sb.appendChild(cell);
    if (i < empties - 1) { const tr = el("div", "sbtr"); tr.appendChild(el("div", "box")); sb.appendChild(tr); }
  }
  sb.scrollLeft = scroll;
}

// The box between two storyboard clips. Its transition belongs to the clip after it.
function transitionBox(after) {
  const tr = el("div", "sbtr"), box = el("div", "box");
  tr.appendChild(box);
  if (!after) { tr.title = "Drag a video transition here"; return tr; }
  tr.dataset.id = after.id;
  const t = after.trans && FX.TRANSITION[after.trans.id];
  if (t) {
    const im = el("img"); im.src = FxView.transitionThumb(t.id); im.draggable = false; box.appendChild(im);
    tr.title = `${t.name}\nDuration: ${fmtTime(after.trans.dur || transitionDur())}`;
  } else tr.title = "Drag a video transition here";
  if (S.sel && S.sel.track === "trans" && S.sel.id === after.id) tr.classList.add("sel");
  tr.addEventListener("mousedown", (e) => {
    e.stopPropagation();
    if (!t) return;
    selectTransition(after.id);
  });
  tr.addEventListener("contextmenu", (e) => { if (!t) return; selectTransition(after.id); contextMenu(e, [["Cut", "cut", "Ctrl+X"], ["Delete", "delete", "Del"], "-", ["Duration...", () => transitionDuration(after.id)]]); });
  return tr;
}
function selectTransition(id) {
  S.sel = { track: "trans", id };
  const x = layout().find((x) => x.it.id === id);
  Player.showTimeline(x ? Math.max(0, x.start - 0.5) : undefined);
  renderBoard(); updateToolbar();
}

// Video effects and transitions dropped on a clip / between clips.
function addEffect(id, effectId) {
  const it = findItem("video", id); if (!it) return;
  if ((it.effects || []).length >= MAX_EFFECTS) { msgBox(`A clip can have up to ${MAX_EFFECTS} video effects.`, { type: "info" }); return; }
  change("Add Video Effect", () => { it.effects = [...(it.effects || []), effectId]; });
  selectItem("video", id);
}
const MAX_EFFECTS = 6;
function cutEffects(id) {
  const it = findItem("video", id); if (!it || !(it.effects || []).length) return;
  change("Cut Video Effects", () => { delete it.effects; });
}
function setTransition(id, transId) {
  const v = S.project.video, i = v.findIndex((x) => x.id === id);
  if (i < 1) { setStatus("A transition goes between two clips."); return; }
  const it = v[i];
  change("Add Video Transition", () => { it.trans = { id: transId, dur: it.trans ? it.trans.dur : transitionDur() }; });
  selectTransition(id);
}
function fxDrop(e) {
  const f = dragFx || JSON.parse(e.dataTransfer.getData(DRAG_FX) || "null");
  if (!f) return null;
  return f;
}
function storyboardIndexAt(x) {
  const cells = [...$("storyboard").querySelectorAll(".sbcell:not(.emptycell)")];
  for (let i = 0; i < cells.length; i++) {
    const r = cells[i].getBoundingClientRect();
    if (x < r.left + r.width / 2) return i;
  }
  return cells.length;
}
function showInsertStoryboard(idx) {
  clearInsert();
  const sb = $("storyboard");
  const cells = [...sb.querySelectorAll(".sbcell")];
  const mark = el("div", "insert");
  const ref = cells[idx];
  if (ref) sb.insertBefore(mark, ref); else sb.appendChild(mark);
}
function clearInsert() {
  document.querySelectorAll(".insert, .insertline").forEach((e) => e.remove());
  document.querySelectorAll(".lane.drop").forEach((e) => e.classList.remove("drop"));
  document.querySelectorAll(".fxdrop").forEach((e) => e.classList.remove("fxdrop"));
}

function initStoryboardDrop() {
  const sb = $("storyboard");
  sb.addEventListener("dragover", (e) => {
    if (e.dataTransfer.types.includes(DRAG_FX)) {
      clearInsert();
      const tgt = sbFxTarget(e);
      if (tgt) { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; tgt.el.classList.add("fxdrop"); }
      return;
    }
    if (!acceptsDrag(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = e.dataTransfer.types.includes(DRAG_ITEM) ? "move" : "copy";
    showInsertStoryboard(storyboardIndexAt(e.clientX));
  });
  sb.addEventListener("dragleave", (e) => { if (!sb.contains(e.relatedTarget)) clearInsert(); });
  sb.addEventListener("drop", (e) => {
    e.preventDefault();
    if (e.dataTransfer.types.includes(DRAG_FX)) {
      const tgt = sbFxTarget(e), f = fxDrop(e); clearInsert();
      if (tgt && f) { if (f.type === "effect") addEffect(tgt.id, f.id); else setTransition(tgt.id, f.id); }
      return;
    }
    const idx = storyboardIndexAt(e.clientX);
    clearInsert();
    handleBoardDrop(e, idx, null);
  });
  sb.addEventListener("mousedown", (e) => { if (e.target === sb) { S.sel = null; renderBoard(); updateToolbar(); } });
  addEventListener("resize", () => { if (S.view === "storyboard") renderStoryboard(); });
  // Drop a clip, effect or transition on the monitor to play it.
  const scr = $("screen");
  scr.addEventListener("dragover", (e) => {
    const t = e.dataTransfer.types;
    if (t.includes(DRAG_FX) || t.includes(DRAG_MEDIA) || t.includes(DRAG_ITEM)) { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; }
  });
  scr.addEventListener("drop", (e) => {
    const dt = e.dataTransfer;
    e.preventDefault(); clearInsert();
    if (dt.types.includes(DRAG_FX)) { const f = fxDrop(e); if (f) { Player.loadFx(f.type, f.id); Player.play(); } }
    else if (dt.types.includes(DRAG_MEDIA)) { const ids = JSON.parse(dt.getData(DRAG_MEDIA)); if (ids[0]) { Player.loadClip(ids[0]); Player.play(); } }
    else if (dt.types.includes(DRAG_ITEM)) { Player.showTimeline(startOf(dt.getData(DRAG_ITEM))); Player.play(); }
  });
}

// Effects go on a clip; transitions go in the box before a clip (or on the clip itself).
function sbFxTarget(e) {
  const type = dragFx ? dragFx.type : null;
  const cell = e.target.closest(".sbcell:not(.emptycell)"), box = e.target.closest(".sbtr");
  if (type === "transition") {
    if (box && box.dataset.id) return { id: box.dataset.id, el: box };
    if (cell && S.project.video.findIndex((x) => x.id === cell.dataset.id) > 0) {
      const b = cell.previousElementSibling; return { id: cell.dataset.id, el: b && b.classList.contains("sbtr") ? b : cell };
    }
    return null;
  }
  return cell ? { id: cell.dataset.id, el: cell } : null;
}

function acceptsDrag(e) {
  const t = e.dataTransfer.types;
  return t.includes(DRAG_MEDIA) || t.includes(DRAG_ITEM) || t.includes("Files");
}

// Shared by both views. idx = position in the video track; time = where on the music/overlay track.
async function handleBoardDrop(e, idx, lane, time) {
  const dt = e.dataTransfer;
  if (dt.types.includes(DRAG_ITEM)) {
    const id = dt.getData(DRAG_ITEM);
    moveVideoItem(id, idx);
    return;
  }
  let ids = [];
  if (dt.types.includes(DRAG_MEDIA)) ids = JSON.parse(dt.getData(DRAG_MEDIA));
  else if (dt.files.length) ids = await importFiles([...dt.files].map((f) => api.pathForFile(f)));
  if (!ids.length) return;
  const audio = ids.filter((id) => S.project.media[id] && S.project.media[id].type === "audio");
  const visual = ids.filter((id) => S.project.media[id] && S.project.media[id].type !== "audio");
  if (visual.length) addToVideo(visual, idx);
  if (audio.length) {
    if (S.view === "storyboard") {
      await msgBox("Audio and music clips can only be added in the timeline view. Movie Creator will switch to the timeline so you can see your music.", { type: "info" });
      setView("timeline");
    }
    addMusic(audio, lane === "music" ? time : null);
  }
}

// ======================= Timeline =======================
const TRACKS = () => [
  { key: "video", label: "Video", h: "h-video", pm: true },
  ...(S.expanded ? [{ key: "transition", label: "Transition", h: "h-sub", sub: true }, { key: "audio", label: "Audio", h: "h-sub", sub: true }] : []),
  { key: "music", label: "Audio/Music", h: "h-sub" },
  { key: "overlays", label: "Title Overlay", h: "h-sub" },
];

function timelineSeconds() {
  let end = movieLength();
  for (const mu of S.project.music) end = Math.max(end, mu.start + mu.out - mu.in);
  for (const o of S.project.overlays) end = Math.max(end, o.start + o.dur);
  const visible = ($("lanesWrap").clientWidth || 800) / S.zoom;
  return Math.max(end + 30 / Math.max(1, S.zoom / 10), visible);
}

function renderTimeline() {
  const labels = $("trackLabels"), lanes = $("lanes");
  labels.innerHTML = ""; lanes.innerHTML = "";
  const total = timelineSeconds();
  const W = Math.ceil(total * S.zoom) + 40;
  lanes.style.width = W + "px";
  const L = layout();
  for (const tr of TRACKS()) {
    const lab = el("div", "lab " + tr.h + (tr.sub ? " sub" : ""));
    if (tr.pm) {
      const pm = el("div", "pm", S.expanded ? "−" : "+");
      pm.title = S.expanded ? "Hide the Transition and Audio tracks" : "Show the Transition and Audio tracks";
      pm.addEventListener("mousedown", (e) => { e.stopPropagation(); S.expanded = !S.expanded; renderTimeline(); });
      lab.appendChild(pm);
    }
    lab.appendChild(el("span", "", tr.label));
    labels.appendChild(lab);
    const lane = el("div", "lane " + tr.h);
    lane.dataset.track = tr.key;
    lanes.appendChild(lane);

    if (tr.key === "video") L.forEach((x) => lane.appendChild(timelineItem("video", x.it, x.start, x.len)));
    if (tr.key === "transition") L.forEach((x) => { if (x.tin > 0) lane.appendChild(transitionItem(x)); });
    if (tr.key === "audio") L.forEach((x) => {
      const m = mediaOf(x.it);
      if (m && m.type === "video" && m.hasAudio) {
        const b = el("div", "it au"); b.style.left = x.start * S.zoom + "px"; b.style.width = Math.max(2, x.len * S.zoom) + "px";
        b.appendChild(el("div", "nm", esc(m.name) + soundMarks(x.it))); lane.appendChild(b);
      }
    });
    if (tr.key === "music") S.project.music.forEach((mu) => lane.appendChild(timelineItem("music", mu, mu.start, mu.out - mu.in)));
    if (tr.key === "overlays") S.project.overlays.forEach((o) => lane.appendChild(timelineItem("overlays", o, o.start, o.dur)));
  }
  const ph = el("div", "playhead"); ph.id = "playhead"; lanes.appendChild(ph);
  renderRuler(total);
  drawPlayhead();
}

// A transition on the Transition track: drag its left edge to make it longer or shorter.
function transitionItem(x) {
  const t = FX.TRANSITION[x.it.trans.id];
  const sel = S.sel && S.sel.track === "trans" && S.sel.id === x.it.id;
  const b = el("div", "it trn" + (sel ? " sel" : ""));
  b.style.left = x.start * S.zoom + "px";
  b.style.width = Math.max(4, x.tin * S.zoom) + "px";
  b.appendChild(el("div", "nm", esc(t ? t.name : "")));
  b.title = `${t ? t.name : ""}\nDuration: ${fmtTime(x.tin)}`;
  const hl = el("div", "h l"); hl.title = "Drag to change how long the transition lasts"; b.appendChild(hl);
  hl.addEventListener("mousedown", (e) => {
    e.preventDefault(); e.stopPropagation();
    if (e.button !== 0) return;
    selectTransition(x.it.id);
    const it = findItem("video", x.it.id), d0 = x.tin, x0 = e.clientX, ed = dragEdit("Transition Duration");
    const mv = (ev) => { it.trans.dur = clamp(d0 - (ev.clientX - x0) / S.zoom, 0.25, 60); renderTimeline(); Player.render(); };
    const up = () => { removeEventListener("mousemove", mv); removeEventListener("mouseup", up); const L = layout().find((y) => y.it.id === it.id); if (L) it.trans.dur = L.tin; ed.done(); };
    addEventListener("mousemove", mv); addEventListener("mouseup", up);
  });
  b.addEventListener("mousedown", (e) => { if (e.button === 0 && !e.target.classList.contains("h")) selectTransition(x.it.id); });
  b.addEventListener("contextmenu", (e) => { selectTransition(x.it.id); contextMenu(e, [["Cut", "cut", "Ctrl+X"], ["Delete", "delete", "Del"], "-", ["Duration...", () => transitionDuration(x.it.id)]]); });
  return b;
}

// Little marks on an audio clip: muted, fades.
function soundMarks(it) {
  const m = [];
  if (it.mute) m.push("🔇 Muted");
  else { if (it.fadeIn) m.push("◢ Fade In"); if (it.fadeOut) m.push("◣ Fade Out"); if ((it.volume ?? 1) !== 1) m.push(Math.round(it.volume * 100) + "%"); }
  return m.length ? ` <span class="snd">${m.join(" · ")}</span>` : "";
}

function timelineItem(track, it, start, dur) {
  const sel = S.sel && S.sel.track === track && S.sel.id === it.id;
  const cls = track === "video" ? "vid" : track === "music" ? "music" : "ovl";
  const b = el("div", `it ${cls}${sel ? " sel" : ""}`);
  b.style.left = start * S.zoom + "px";
  b.style.width = Math.max(4, dur * S.zoom) + "px";
  const name = track === "video" ? itemName(it) : track === "music" ? (S.project.media[it.mediaId] || {}).name || "Missing" : it.text.split("\n")[0];
  if (track === "video") b.appendChild(thumbFor(it, "th"));
  if (track === "video" && it.effects && it.effects.length) { const s = el("div", "fxstar", "★"); s.title = effectNames(it).join("\n"); b.appendChild(s); }
  b.appendChild(el("div", "nm", esc(name) + (track === "music" ? soundMarks(it) : "")));
  b.title = `${name}\nStart: ${fmtTime(start)}  Duration: ${fmtTime(dur)}`;
  const hl = el("div", "h l"), hr = el("div", "h r");
  hl.title = hr.title = "Drag to trim";
  b.appendChild(hl); b.appendChild(hr);
  hl.addEventListener("mousedown", (e) => startTrim(e, track, it.id, "l"));
  hr.addEventListener("mousedown", (e) => startTrim(e, track, it.id, "r"));
  b.addEventListener("contextmenu", (e) => itemMenu(e, track, it.id));
  if (track === "video") {
    b.draggable = true;
    b.addEventListener("mousedown", (e) => { if (e.button === 0 && !e.target.classList.contains("h")) selectItem("video", it.id); });
    b.addEventListener("dragstart", (e) => { dragItemId = it.id; dragGrab = e.clientX - b.getBoundingClientRect().left; e.dataTransfer.setData(DRAG_ITEM, it.id); e.dataTransfer.effectAllowed = "move"; });
    b.addEventListener("dragend", () => { dragItemId = null; clearInsert(); });
    b.addEventListener("dblclick", () => (it.kind === "title" ? editTitle("video", it.id) : (Player.showTimeline(startOf(it.id)), Player.play())));
  } else {
    b.addEventListener("mousedown", (e) => { if (e.button === 0 && !e.target.classList.contains("h")) startMove(e, track, it.id); });
    if (track === "overlays") b.addEventListener("dblclick", () => editTitle("overlays", it.id));
  }
  return b;
}

// Live edits made by dragging: one Undo step when the mouse is let go.
function dragEdit(label) {
  const before = snapshot();
  return {
    done() {
      if (snapshot() === before) return;
      S.undo.push({ label, snap: before }); S.redo = []; markDirty(); refresh();
    },
  };
}

function startTrim(e, track, id, side) {
  e.preventDefault(); e.stopPropagation();
  if (e.button !== 0) return;
  Player.pause();
  selectItem(track, id, false);
  const it = findItem(track, id); if (!it) return;
  const orig = { ...it };
  const m = track === "video" ? mediaOf(it) : track === "music" ? S.project.media[it.mediaId] : null;
  const maxEnd = m && m.type !== "image" ? m.duration : 3600;
  const x0 = e.clientX;
  const ed = dragEdit("Trim");
  const mv = (ev) => {
    const d = (ev.clientX - x0) / S.zoom;
    if (track === "overlays") {
      if (side === "l") { const nd = clamp(orig.dur - d, MIN_LEN, orig.dur + orig.start); it.start = orig.start + orig.dur - nd; it.dur = nd; }
      else it.dur = Math.max(MIN_LEN, orig.dur + d);
    } else if (it.kind === "title") {
      it.dur = Math.max(MIN_LEN, orig.dur + (side === "l" ? -d : d));
    } else if (m && m.type === "image") {
      it.out = Math.max(MIN_LEN, orig.out + (side === "l" ? -d : d));
    } else if (side === "l") {
      it.in = clamp(orig.in + d, 0, orig.out - MIN_LEN);
      if (track === "music") it.start = Math.max(0, orig.start + (it.in - orig.in));
    } else {
      it.out = clamp(orig.out + d, orig.in + MIN_LEN, maxEnd);
    }
    renderTimeline();
    // Show the frame at the trim point.
    if (track === "video") { const s = startOf(id); Player.showTimeline(side === "l" ? s : s + itemLen(it) - FRAME); }
  };
  const up = () => { removeEventListener("mousemove", mv); removeEventListener("mouseup", up); ed.done(); setStatus(); };
  addEventListener("mousemove", mv); addEventListener("mouseup", up);
  setStatus("Drag to trim the clip.");
}

function startMove(e, track, id) {
  e.preventDefault();
  selectItem(track, id, false);
  const it = findItem(track, id); if (!it) return;
  const s0 = it.start, x0 = e.clientX;
  const ed = dragEdit("Move");
  const mv = (ev) => { it.start = Math.max(0, s0 + (ev.clientX - x0) / S.zoom); renderTimeline(); };
  const up = () => { removeEventListener("mousemove", mv); removeEventListener("mouseup", up); ed.done(); };
  addEventListener("mousemove", mv); addEventListener("mouseup", up);
}

function renderRuler(total) {
  const r = $("ruler");
  r.innerHTML = "";
  r.style.width = Math.ceil(total * S.zoom) + 40 + "px";
  const steps = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1200];
  const major = steps.find((s) => s * S.zoom >= 95) || 1200;
  const minor = major / 5;
  for (let k = 0; k * minor <= total; k++) {
    const t = Math.round(k * minor * 1000) / 1000, isMajor = k % 5 === 0;
    const tk = el("div", "tick" + (isMajor ? " major" : "")); tk.style.left = t * S.zoom + "px"; r.appendChild(tk);
    if (isMajor) { const lb = el("div", "tl-time", fmtTime(t)); lb.style.left = t * S.zoom + "px"; r.appendChild(lb); }
  }
  const rh = el("div", "rulerhead"); rh.id = "rulerhead"; r.appendChild(rh);
}

function drawPlayhead() {
  if (S.view !== "timeline") return;
  const t = Player.mode === "timeline" ? Player.t : 0;
  const x = t * S.zoom;
  const ph = $("playhead"), rh = $("rulerhead");
  if (ph) ph.style.left = x + "px";
  if (rh) rh.style.left = x + "px";
  // Keep the playhead in view while playing.
  const w = $("lanesWrap");
  if (Player.playing && Player.mode === "timeline" && (x > w.scrollLeft + w.clientWidth - 30 || x < w.scrollLeft)) w.scrollLeft = Math.max(0, x - 60);
}

function timelineIndexAt(clientX) {
  const lanes = $("lanes").getBoundingClientRect();
  const t = (clientX - lanes.left) / S.zoom;
  const L = layout();
  for (const x of L) if (t < (x.start + x.end) / 2) return { idx: x.i, x: x.start * S.zoom };
  return { idx: L.length, x: movieLength() * S.zoom };
}

// Like the classic timeline: drag a clip left so it overlaps the clip before it and a
// Fade fills the overlap (its length = the overlap). Drag it back to a straight cut to remove it.
function overlapDrop(e) {
  const lane = e.target.closest(".lane");
  if (!lane || lane.dataset.track !== "video") return false;
  const id = e.dataTransfer.getData(DRAG_ITEM) || dragItemId;
  const L = layout(), i = L.findIndex((x) => x.it.id === id);
  if (i < 1) return false;
  const { idx } = timelineIndexAt(e.clientX);
  if (idx !== i && idx !== i + 1) return false;          // a real move goes the normal way
  const r = $("lanes").getBoundingClientRect();
  const newStart = (e.clientX - r.left - dragGrab) / S.zoom;
  const prevEnd = L[i - 1].end, overlap = prevEnd - newStart, it = L[i].it;
  if (overlap >= 0.1) {
    change("Add Video Transition", () => { it.trans = { id: it.trans ? it.trans.id : "fade", dur: overlap }; });
    selectTransition(it.id);
  } else if (it.trans) {
    change("Delete Transition", () => { delete it.trans; });
  }
  return true;
}

// Effects: the video clip under the mouse. Transitions: the clip whose start is nearest.
function tlFxTarget(e) {
  const r = $("lanes").getBoundingClientRect(), t = (e.clientX - r.left) / S.zoom;
  const L = layout();
  if (!L.length) return null;
  if (dragFx && dragFx.type === "transition") {
    let best = null;
    for (const x of L.slice(1)) if (!best || Math.abs(x.start - t) < Math.abs(best.start - t)) best = x;
    if (!best) return null;
    const lane = e.target.closest(".lane");
    return { id: best.it.id, el: lane };
  }
  const lane = e.target.closest(".lane");
  if (!lane || lane.dataset.track !== "video") return null;
  let hit = null;
  for (const x of L) if (t >= x.start && t < x.end) hit = x;
  if (!hit) return null;
  return { id: hit.it.id, el: [...lane.querySelectorAll(".it.vid")][hit.i] };
}

function initTimeline() {
  const w = $("lanesWrap");
  w.addEventListener("scroll", () => {
    $("ruler").style.transform = `translateX(${-w.scrollLeft}px)`;
    $("trackLabels").scrollTop = w.scrollTop;
  });
  // Ctrl + mouse wheel zooms, like most editors.
  w.addEventListener("wheel", (e) => { if (e.ctrlKey) { e.preventDefault(); run(e.deltaY < 0 ? "zoomIn" : "zoomOut"); } }, { passive: false });
  const ruler = $("rulerWrap");
  ruler.addEventListener("mousedown", (e) => {
    if (e.button !== 0) return;
    const go = (ev) => { const r = $("ruler").getBoundingClientRect(); Player.showTimeline((ev.clientX - r.left) / S.zoom); };
    const was = Player.playing; Player.pause(); go(e);
    const mv = (ev) => go(ev);
    const up = () => { removeEventListener("mousemove", mv); removeEventListener("mouseup", up); if (was) Player.play(); };
    addEventListener("mousemove", mv); addEventListener("mouseup", up);
  });
  const lanes = $("lanes");
  lanes.addEventListener("mousedown", (e) => {
    if (e.target.classList.contains("lane") || e.target === lanes) {
      S.sel = null;
      const r = lanes.getBoundingClientRect();
      Player.showTimeline((e.clientX - r.left) / S.zoom);
      renderTimeline(); updateToolbar();
    }
  });
  lanes.addEventListener("dragover", (e) => {
    if (e.dataTransfer.types.includes(DRAG_FX)) {
      clearInsert();
      const tgt = tlFxTarget(e);
      if (tgt) { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; if (tgt.el) tgt.el.classList.add("fxdrop"); }
      return;
    }
    if (!acceptsDrag(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = e.dataTransfer.types.includes(DRAG_ITEM) ? "move" : "copy";
    clearInsert();
    const lane = e.target.closest(".lane");
    if (lane && lane.dataset.track === "music" && !e.dataTransfer.types.includes(DRAG_ITEM)) { lane.classList.add("drop"); return; }
    const { x } = timelineIndexAt(e.clientX);
    const line = el("div", "insertline"); line.style.left = x + "px"; lanes.appendChild(line);
  });
  lanes.addEventListener("dragleave", (e) => { if (!lanes.contains(e.relatedTarget)) clearInsert(); });
  lanes.addEventListener("drop", (e) => {
    e.preventDefault();
    if (e.dataTransfer.types.includes(DRAG_FX)) {
      const tgt = tlFxTarget(e), f = fxDrop(e); clearInsert();
      if (tgt && f) { if (f.type === "effect") addEffect(tgt.id, f.id); else setTransition(tgt.id, f.id); }
      return;
    }
    clearInsert();
    if (e.dataTransfer.types.includes(DRAG_ITEM) && overlapDrop(e)) return;
    const lane = e.target.closest(".lane");
    const r = lanes.getBoundingClientRect();
    handleBoardDrop(e, timelineIndexAt(e.clientX).idx, lane && lane.dataset.track, Math.max(0, (e.clientX - r.left) / S.zoom));
  });
}

function setZoom(z) {
  const w = $("lanesWrap");
  const center = (w.scrollLeft + w.clientWidth / 2) / S.zoom;
  S.zoom = z;
  renderTimeline();
  w.scrollLeft = Math.max(0, center * S.zoom - w.clientWidth / 2);
}
function zoomStep(dir) {
  let i = ZOOMS.findIndex((z) => z >= S.zoom - 0.001);
  if (i < 0) i = ZOOMS.length - 1;
  if (ZOOMS[i] !== S.zoom && dir < 0) i++;
  setZoom(ZOOMS[clamp(i + dir, 0, ZOOMS.length - 1)]);
}
function zoomFit() {
  const len = Math.max(movieLength(), ...S.project.music.map((m) => m.start + m.out - m.in), ...S.project.overlays.map((o) => o.start + o.dur), 1);
  S.zoom = clamp(($("lanesWrap").clientWidth - 40) / len, 0.5, 300);
  renderTimeline();
  $("lanesWrap").scrollLeft = 0;
}

function setView(v) {
  if (S.view === v) return;
  S.view = v;
  renderBoard();
  Player.update();
}
