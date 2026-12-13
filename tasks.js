// Left pane (Movie Tasks / Collections / Titles pages) and the collection contents.
let leftMode = "tasks";             // "tasks" | "collections" | "hidden"
let page = "tasks";                 // which page the task pane shows
const collapsed = { tips: true };
const colSel = new Set();           // selected media in the collection view

const FONTS = ["Arial", "Arial Black", "Comic Sans MS", "Courier New", "Georgia", "Impact", "Palatino Linotype", "Segoe UI", "Tahoma", "Times New Roman", "Trebuchet MS", "Verdana"];
const ANIMS = [["fade", "Fade, In and Out"], ["fadein", "Fade In"], ["fadeout", "Fade Out"], ["none", "None (stays still)"]];

const LATER_TIP = "Coming in a later version";
const TASKS = [
  ["capture", "1. Capture Video", [
    ["Capture from video device", null],
    ["Import video", () => importDialog("video")],
    ["Import pictures", () => importDialog("image")],
    ["Import audio or music", () => importDialog("audio")],
  ]],
  ["edit", "2. Edit Movie", [
    ["Show collections", () => run("showCollections")],
    ["View video effects", () => run("viewEffects")],
    ["View video transitions", () => run("viewTransitions")],
    ["Make titles or credits", () => run("titles")],
    ["Make an AutoMovie", null],
  ]],
  ["finish", "3. Finish Movie", [
    ["Save to my computer", () => run("saveMovie")],
    ["Save to CD", null],
    ["Send in e-mail", () => run("saveMovieEmail")],
    ["Send to the Web", null],
    ["Send to DV camera", null],
  ]],
];

const TIPS = {
  capture: ["How to capture video", "Click <b>Import video</b>, <b>Import pictures</b> or <b>Import audio or music</b> to bring files into the current collection. You can also drag files from a folder straight into the collection or onto the storyboard."],
  edit: ["How to edit clips", "Drag clips onto the storyboard in the order you want. Switch to the timeline to trim a clip: drag the edges of a clip. To split a clip, move the playhead to where you want the cut and click the <b>Split</b> button under the monitor (Ctrl+L)."],
  titles: ["How to add titles", "Click <b>Make titles or credits</b>, pick where the title goes, type your text and click <b>Done, add title to movie</b>. Double-click a title later to change it."],
  music: ["How to add music", "Import a song, then drag it onto the <b>Audio/Music</b> track in the timeline. Use <b>Audio Levels</b> (the slider button above the timeline) to balance the music against the sound from your clips."],
  save: ["How to save your movie", "Click <b>Save to my computer</b>. Your movie is saved as an MP4 file that plays on almost any computer, phone or TV. <b>Save Project</b> (Ctrl+S) keeps your editing so you can come back to it later."],
};

// ======================= Left pane =======================
function setLeftMode(mode) {
  leftMode = mode;
  $("leftPane").classList.toggle("hidden", mode === "hidden");
  $("leftSplit").classList.toggle("hidden", mode === "hidden");
  $("tbTasks").classList.toggle("on", mode === "tasks");
  $("tbCollections").classList.toggle("on", mode === "collections");
  if (mode === "tasks" && page !== "tasks" && !page.startsWith("title") && page !== "tips") page = "tasks";
  renderLeft();
}

function renderLeft() {
  const sc = $("taskScroll");
  sc.innerHTML = "";
  if (leftMode === "collections") { $("paneTitle").textContent = "Collections"; renderTree(sc); return; }
  if (leftMode !== "tasks") return;
  $("paneTitle").textContent = "Movie Tasks";
  if (page.startsWith("title")) return renderTitlePage(sc);
  if (page === "tips") return renderTips(sc);
  for (const [key, head, links] of TASKS) sc.appendChild(taskGroup(key, head, links.map(([label, fn]) => {
    const a = el("a", fn ? "" : "dis", esc(label));
    a.href = "#";
    if (fn) a.addEventListener("click", (e) => { e.preventDefault(); fn(); });
    else { a.title = LATER_TIP; a.addEventListener("click", (e) => e.preventDefault()); }
    return a;
  })));
  const tipsLinks = Object.entries(TIPS).map(([k, [label]]) => {
    const a = el("a", "", esc(label)); a.href = "#";
    a.addEventListener("click", (e) => { e.preventDefault(); page = "tips"; tipKey = k; renderLeft(); });
    return a;
  });
  sc.appendChild(taskGroup("tips", "Movie Making Tips", tipsLinks));
}

function taskGroup(key, head, children) {
  const g = el("div", "group" + (collapsed[key] ? " collapsed" : ""));
  const h = el("div", "ghead", esc(head) + `<div class="chev">${collapsed[key] ? "︾" : "︽"}</div>`);
  h.addEventListener("click", () => { collapsed[key] = !collapsed[key]; renderLeft(); });
  const b = el("div", "gbody");
  children.forEach((c) => b.appendChild(c));
  g.appendChild(h); g.appendChild(b);
  return g;
}

let tipKey = "capture";
function renderTips(sc) {
  const [title, body] = TIPS[tipKey];
  const p = el("div", "page", `<h2>${esc(title)}</h2><p style="line-height:1.45">${body}</p>`);
  const more = el("div", "btnrow");
  for (const [k, [label]] of Object.entries(TIPS)) if (k !== tipKey) {
    const a = el("a", "tlink", esc(label)); a.href = "#";
    a.addEventListener("click", (e) => { e.preventDefault(); tipKey = k; renderLeft(); });
    more.appendChild(a);
  }
  const back = el("a", "tlink", "« Back to Movie Tasks"); back.href = "#";
  back.addEventListener("click", (e) => { e.preventDefault(); page = "tasks"; renderLeft(); });
  more.appendChild(back);
  p.appendChild(more);
  sc.appendChild(p);
}

// ======================= Collections tree =======================
function renderTree(sc) {
  const tree = el("div", "tree");
  const root = el("div", "node", "🗂 Collections");
  tree.appendChild(root);
  for (const c of S.project.collections) {
    const n = el("div", "node child" + (c.id === S.collection ? " sel" : ""), "📁 " + esc(c.name));
    n.addEventListener("mousedown", () => { S.collection = c.id; colSel.clear(); renderCollections(); });
    n.addEventListener("dblclick", () => renameCollection(c.id));
    n.addEventListener("contextmenu", (e) => { S.collection = c.id; renderCollections(); contextMenu(e, [
      ["New Collection", () => newCollection()], "-",
      ["Rename", () => renameCollection(c.id)],
      ["Delete", () => deleteCollection(c.id), "", () => S.project.collections.length > 1],
    ]); });
    // Drop clips on a collection to move them there.
    n.addEventListener("dragover", (e) => { if (e.dataTransfer.types.includes(DRAG_MEDIA)) { e.preventDefault(); n.style.outline = "1px dotted #316ac5"; } });
    n.addEventListener("dragleave", () => { n.style.outline = ""; });
    n.addEventListener("drop", (e) => {
      n.style.outline = "";
      if (!e.dataTransfer.types.includes(DRAG_MEDIA)) return;
      e.preventDefault();
      const ids = JSON.parse(e.dataTransfer.getData(DRAG_MEDIA));
      if (c.id === S.collection) return;
      change("Move", () => {
        const from = currentCollection();
        from.items = from.items.filter((x) => !ids.includes(x));
        ids.forEach((id) => { if (!c.items.includes(id)) c.items.push(id); });
      });
    });
    tree.appendChild(n);
  }
  // Like the original: Video Effects, Video Transitions and Collections at the top level.
  [...FX_COLLECTIONS].reverse().forEach((c) => {
    const n = el("div", "node top" + (c.id === S.collection ? " sel" : ""), (c.type === "effect" ? "✨ " : "🎞 ") + esc(c.name));
    n.addEventListener("mousedown", () => { S.collection = c.id; colSel.clear(); renderCollections(); });
    tree.insertBefore(n, tree.firstChild);
  });
  root.addEventListener("contextmenu", (e) => contextMenu(e, [["New Collection", () => newCollection()]]));
  sc.appendChild(tree);
}

async function newCollection() {
  const name = await promptText("New Collection", "Collection name:", "New Collection");
  if (!name) return;
  const id = uid("c");
  change("New Collection", () => { S.project.collections.push({ id, name, items: [] }); S.collection = id; });
}
async function renameCollection(id) {
  const c = S.project.collections.find((x) => x.id === id); if (!c) return;
  const name = await promptText("Rename Collection", "Collection name:", c.name);
  if (name && name !== c.name) change("Rename", () => { c.name = name; });
}
async function deleteCollection(id) {
  const c = S.project.collections.find((x) => x.id === id); if (!c || S.project.collections.length < 2) return;
  if (await msgBox(`Delete the collection "${c.name}"? Clips already on the storyboard stay there.`, { type: "question", buttons: ["Yes", "No"] }) !== 0) return;
  change("Delete Collection", () => { S.project.collections = S.project.collections.filter((x) => x !== c); S.collection = S.project.collections[0].id; });
}

// ======================= Collection contents =======================
function renderCollections() {
  const combo = $("collectionCombo");
  combo.innerHTML = "";
  for (const c of [...FX_COLLECTIONS, ...S.project.collections]) { const o = el("option", "", esc(c.name)); o.value = c.id; combo.appendChild(o); }
  combo.value = S.collection;
  const fc = fxCollection();
  if (fc) return renderFxCollection(fc);
  $("colHint").textContent = `Drag a clip and drop it on the ${S.view} below.`;
  const col = currentCollection();
  $("colTitle").textContent = "Collection: " + (col ? col.name : "");
  const box = $("clips");
  const scroll = box.scrollTop;
  box.innerHTML = "";
  for (const id of [...colSel]) if (!col || !col.items.includes(id)) colSel.delete(id);
  if (!col || !col.items.length) {
    box.appendChild(el("div", "empty-hint", "This collection is empty.<br>To add clips, click <b>Import video</b>, <b>Import pictures</b> or <b>Import audio or music</b> in Movie Tasks, or drag files here from a folder."));
  } else {
    for (const id of col.items) {
      const m = S.project.media[id]; if (!m) continue;
      box.appendChild(collectionClip(m));
    }
  }
  box.scrollTop = scroll;
  if (leftMode === "collections") renderLeft();
}

function collectionClip(m) {
  const c = el("div", "clip" + (colSel.has(m.id) ? " sel" : ""));
  c.dataset.id = m.id;
  if (m.type === "video") { const f = el("div", "frame"); if (m.thumb) { const i = el("img"); i.src = fileUrl(m.thumb); i.draggable = false; f.appendChild(i); } c.appendChild(f); }
  else if (m.type === "image") { const p = el("div", "pic"); if (m.thumb) { const i = el("img"); i.src = fileUrl(m.thumb); i.draggable = false; p.appendChild(i); } c.appendChild(p); }
  else c.appendChild(el("div", "pic audio", "🎵"));
  c.appendChild(el("div", "n", esc(m.name)));
  if (m._missing) c.appendChild(el("div", "bad", "File not found"));
  else if (m._proxyPct !== undefined) c.appendChild(el("div", "busy", `Preparing… ${Math.round(m._proxyPct * 100)}%`));
  c.title = `${m.name}\n${m.path}\n${m.type === "image" ? "Picture" : "Duration: " + fmtTime(m.duration)}${m.width ? `\n${m.width} x ${m.height}` : ""}`;
  c.draggable = true;
  c.addEventListener("mousedown", (e) => {
    if (e.button === 2 && colSel.has(m.id)) return;
    if (e.ctrlKey) { colSel.has(m.id) ? colSel.delete(m.id) : colSel.add(m.id); }
    else if (e.shiftKey && S.sel && S.sel.track === "collection") {
      const items = currentCollection().items, a = items.indexOf(S.sel.id), b = items.indexOf(m.id);
      items.slice(Math.min(a, b), Math.max(a, b) + 1).forEach((x) => colSel.add(x));
    } else if (!colSel.has(m.id) || colSel.size === 1) { colSel.clear(); colSel.add(m.id); }
    S.sel = { track: "collection", id: m.id };
    Player.loadClip(m.id);
    document.querySelectorAll("#clips .clip").forEach((x) => x.classList.toggle("sel", colSel.has(x.dataset.id)));
    renderBoard(); updateToolbar();
  });
  c.addEventListener("click", (e) => { if (!e.ctrlKey && !e.shiftKey && colSel.size > 1) { colSel.clear(); colSel.add(m.id); renderCollections(); } });
  c.addEventListener("dblclick", () => { Player.loadClip(m.id); Player.play(); });
  c.addEventListener("dragstart", (e) => {
    const ids = colSel.has(m.id) ? currentCollection().items.filter((x) => colSel.has(x)) : [m.id];
    e.dataTransfer.setData(DRAG_MEDIA, JSON.stringify(ids));
    e.dataTransfer.effectAllowed = "copyMove";
  });
  c.addEventListener("contextmenu", (e) => contextMenu(e, [
    ["Play", () => { Player.loadClip(m.id); Player.play(); }],
    [`Add to ${S.view === "timeline" ? "Timeline" : "Storyboard"}`, "addToBoard", "Ctrl+D"],
    "-",
    ["Delete", "delete", "Del"],
    ["Rename", "rename", "F2"],
    ...(api.web ? [] : ["-", ["Show in Folder", () => api.showInFolder(m.path)]]),
  ]));
  return c;
}

// Video Effects / Video Transitions: every one with its picture. Click to see it in the
// monitor; drag it onto a clip (effects) or between two clips (transitions).
function renderFxCollection(fc) {
  $("colTitle").textContent = fc.name;
  $("colHint").textContent = fc.type === "effect" ? "Drag a video effect and drop it on a clip on the " + S.view + " below." : "Drag a video transition and drop it between two clips on the " + S.view + " below.";
  const box = $("clips");
  const scroll = box.scrollTop;
  box.innerHTML = "";
  const list = fc.type === "effect" ? FX.EFFECTS : FX.TRANSITIONS;
  for (const f of list) {
    const sel = S.sel && S.sel.track === "fx" && S.sel.id === f.id;
    const c = el("div", "clip fxclip" + (sel ? " sel" : ""));
    c.dataset.id = f.id;
    const p = el("div", "pic"), i = el("img");
    i.src = fc.type === "effect" ? FxView.effectThumb(f.id) : FxView.transitionThumb(f.id);
    i.draggable = false; p.appendChild(i); c.appendChild(p);
    c.appendChild(el("div", "n", esc(f.name)));
    c.title = f.name;
    c.draggable = true;
    c.addEventListener("mousedown", (e) => {
      S.sel = { track: "fx", id: f.id, type: fc.type };
      Player.loadFx(fc.type, f.id);
      document.querySelectorAll("#clips .clip").forEach((x) => x.classList.toggle("sel", x.dataset.id === f.id));
      renderBoard(); updateToolbar();
    });
    c.addEventListener("dblclick", () => { Player.loadFx(fc.type, f.id); Player.play(); });
    c.addEventListener("dragstart", (e) => {
      dragFx = { type: fc.type, id: f.id };
      e.dataTransfer.setData(DRAG_FX, JSON.stringify(dragFx));
      e.dataTransfer.effectAllowed = "copy";
    });
    c.addEventListener("dragend", () => { dragFx = null; clearInsert(); });
    c.addEventListener("contextmenu", (e) => contextMenu(e, [
      ["Play", () => { Player.loadFx(fc.type, f.id); Player.play(); }],
      [`Add to ${S.view === "timeline" ? "Timeline" : "Storyboard"}`, () => addFxToSelected(fc.type, f.id), "Ctrl+D"],
    ]));
    box.appendChild(c);
  }
  box.scrollTop = scroll;
  if (leftMode === "collections") renderLeft();
}

// "Add to Storyboard" for an effect/transition: onto the clip picked on the storyboard.
function addFxToSelected(type, id) {
  const it = S.lastVideoSel && findItem("video", S.lastVideoSel);
  if (!it) { msgBox(type === "effect" ? "Select a clip on the " + S.view + " first, then add the video effect to it." : "Select the clip on the " + S.view + " that the transition should lead into, then add the transition.", { type: "info" }); return; }
  if (type === "effect") addEffect(it.id, id); else setTransition(it.id, id);
}

function renameClip(id) {
  const m = S.project.media[id];
  const node = document.querySelector(`#clips .clip[data-id="${id}"] .n`);
  if (!m || !node) return;
  const inp = el("input", "rename"); inp.value = m.name;
  node.replaceWith(inp); inp.focus(); inp.select();
  let done = false;
  const finish = (ok) => {
    if (done) return; done = true;
    const v = inp.value.trim();
    if (ok && v && v !== m.name) change("Rename", () => { m.name = v; });
    else renderCollections();
  };
  inp.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter") finish(true); if (e.key === "Escape") finish(false); });
  inp.addEventListener("blur", () => finish(true));
}

function initCollectionPane() {
  const box = $("clips");
  box.addEventListener("dragover", (e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); box.classList.add("dropping"); } });
  box.addEventListener("dragleave", () => box.classList.remove("dropping"));
  box.addEventListener("drop", (e) => {
    box.classList.remove("dropping");
    if (!e.dataTransfer.files.length) return;
    e.preventDefault();
    importFiles([...e.dataTransfer.files].map((f) => api.pathForFile(f)));
  });
  box.addEventListener("mousedown", (e) => { if (e.target === box) { colSel.clear(); if (S.sel && S.sel.track === "collection") S.sel = null; renderCollections(); updateToolbar(); } });
  $("collectionCombo").addEventListener("change", (e) => { S.collection = e.target.value; colSel.clear(); renderCollections(); });
}

// Small text prompt in the classic dialog style.
function promptText(title, label, value) {
  return new Promise((resolve) => {
    const d = el("div", "dlg levels");
    d.innerHTML = `<div class="titlebar">${esc(title)}</div><div class="body"><div style="margin-bottom:6px">${esc(label)}</div><input type="text" style="width:100%;height:21px;border:1px solid #7f9db9;padding:0 3px"></div><div class="foot"><button class="xpbtn ok">OK</button><button class="xpbtn cancel">Cancel</button></div>`;
    $("modalLayer").appendChild(d);
    const inp = d.querySelector("input"); inp.value = value || ""; inp.focus(); inp.select();
    const close = (v) => { d.remove(); resolve(v); };
    d.querySelector(".ok").onclick = () => close(inp.value.trim());
    d.querySelector(".cancel").onclick = () => close(null);
    inp.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter") close(inp.value.trim()); if (e.key === "Escape") close(null); });
  });
}

// ======================= Titles and credits =======================
// tw = the title being made or edited.
let tw = null;

function startTitles() {
  setLeftMode("tasks");
  tw = null; page = "title-where"; renderLeft();
}

function editTitle(track, id) {
  const it = findItem(track, id); if (!it) return;
  tw = { where: track === "overlays" ? "on" : "card", editing: { track, id }, text: it.text, style: { font: it.font, color: it.color, bg: it.bg, size: it.size, anim: it.anim, pos: it.pos } };
  setLeftMode("tasks");
  page = "title-text"; renderLeft();
  titlePreview();
}

function titleWhere(where) {
  const card = where !== "on";
  const base = { ...DEFAULT_STYLE, pos: card ? "center" : "bottom", size: card ? 9 : 6 };
  if (where === "end") Object.assign(base, { bg: "#000000", color: "#ffd060", size: 6 });
  tw = { where, editing: null, text: where === "end" ? "Directed by\nYour Name\n\nStarring\nEveryone" : "", style: base };
  page = "title-text"; renderLeft();
  titlePreview();
}

function renderTitlePage(sc) {
  const p = el("div", "page");
  const link = (label, fn, enabled = true) => {
    const a = el("a", "tlink" + (enabled ? "" : " dis"), esc(label)); a.href = "#";
    if (!enabled) a.style.color = "#8a96b8";
    a.addEventListener("click", (e) => { e.preventDefault(); if (enabled) fn(); });
    return a;
  };
  if (page === "title-where") {
    const v = hasVideoSel();
    const word = S.view === "timeline" ? "timeline" : "storyboard";
    p.innerHTML = "<h2>Where do you want to add a title?</h2>";
    p.appendChild(link("Add title at the beginning of the movie.", () => titleWhere("begin")));
    p.appendChild(link(`Add title before the selected clip on the ${word}.`, () => titleWhere("before"), v));
    p.appendChild(link(`Add title on the selected clip on the ${word}.`, () => titleWhere("on"), v || S.project.video.length > 0));
    p.appendChild(link(`Add title after the selected clip on the ${word}.`, () => titleWhere("after"), v));
    p.appendChild(link("Add credits at the end of the movie.", () => titleWhere("end")));
    const row = el("div", "btnrow"); row.style.marginTop = "18px";
    row.appendChild(link("Cancel", closeTitles));
    p.appendChild(row);
    sc.appendChild(p); return;
  }
  if (page === "title-text") {
    p.innerHTML = `<h2>Enter text for ${tw.where === "end" ? "credits" : "title"}</h2>`;
    const ta = el("textarea"); ta.value = tw.text; ta.placeholder = tw.where === "end" ? "Type your credits, one line each" : "Type your title";
    ta.addEventListener("input", () => { tw.text = ta.value; titlePreview(); });
    ta.addEventListener("keydown", (e) => e.stopPropagation());
    p.appendChild(ta);
    p.appendChild(el("h3", "", "More options:"));
    p.appendChild(link("Change the title animation", () => { page = "title-anim"; renderLeft(); }));
    p.appendChild(link("Change the text font and color", () => { page = "title-font"; renderLeft(); }));
    const row = el("div", "btnrow");
    const done = el("button", "xpbtn", tw.editing ? "Done, update title" : "Done, add title to movie");
    done.onclick = finishTitle;
    const cancel = el("button", "xpbtn", "Cancel"); cancel.onclick = closeTitles;
    row.appendChild(done); row.appendChild(cancel);
    p.appendChild(row);
    sc.appendChild(p);
    setTimeout(() => ta.focus(), 0);
    return;
  }
  if (page === "title-anim") {
    p.innerHTML = "<h2>Choose the title animation</h2>";
    const list = el("div", "anim");
    for (const [k, label] of ANIMS) {
      const d = el("div", tw.style.anim === k ? "sel" : "", esc(label));
      d.addEventListener("click", () => { tw.style.anim = k; renderLeft(); titlePreview(true); });
      list.appendChild(d);
    }
    p.appendChild(list);
    p.appendChild(el("p", "", "<br>More title animations are coming in a later version."));
    p.appendChild(backRow(link));
    sc.appendChild(p); return;
  }
  if (page === "title-font") {
    const card = tw.where !== "on";
    p.innerHTML = "<h2>Select title font and color</h2>";
    const fontSel = el("select"); FONTS.forEach((f) => { const o = el("option", "", f); o.value = f; o.style.fontFamily = f; fontSel.appendChild(o); });
    fontSel.value = tw.style.font; fontSel.style.width = "100%";
    fontSel.onchange = () => { tw.style.font = fontSel.value; titlePreview(); };
    p.appendChild(el("h3", "", "Font:")); p.appendChild(fontSel);
    const r1 = el("div", "row");
    r1.appendChild(el("label", "", "Color:"));
    const col = el("input", "swatch"); col.type = "color"; col.value = tw.style.color; col.oninput = () => { tw.style.color = col.value; titlePreview(); };
    r1.appendChild(col);
    if (card) {
      r1.appendChild(el("label", "", "Background:"));
      const bg = el("input", "swatch"); bg.type = "color"; bg.value = tw.style.bg; bg.oninput = () => { tw.style.bg = bg.value; titlePreview(); };
      r1.appendChild(bg);
    }
    p.appendChild(r1);
    const r2 = el("div", "row");
    r2.appendChild(el("label", "", "Size:"));
    const minus = el("button", "xpbtn", "A−"); minus.style.minWidth = "34px";
    const plus = el("button", "xpbtn", "A+"); plus.style.minWidth = "34px";
    minus.onclick = () => { tw.style.size = Math.max(2, tw.style.size - 1); titlePreview(); };
    plus.onclick = () => { tw.style.size = Math.min(30, tw.style.size + 1); titlePreview(); };
    r2.appendChild(minus); r2.appendChild(plus);
    p.appendChild(r2);
    const r3 = el("div", "row");
    r3.appendChild(el("label", "", "Position:"));
    const pos = el("select"); [["top", "Top"], ["center", "Middle"], ["bottom", "Bottom"]].forEach(([v, l]) => { const o = el("option", "", l); o.value = v; pos.appendChild(o); });
    pos.value = tw.style.pos; pos.onchange = () => { tw.style.pos = pos.value; titlePreview(); };
    r3.appendChild(pos);
    p.appendChild(r3);
    p.appendChild(backRow(link));
    sc.appendChild(p); return;
  }
}

function backRow(link) {
  const row = el("div", "btnrow");
  row.appendChild(link("« Back to the title text", () => { page = "title-text"; renderLeft(); }));
  const done = el("button", "xpbtn", tw.editing ? "Done, update title" : "Done, add title to movie");
  done.onclick = finishTitle;
  row.appendChild(done);
  return row;
}

// Show the title in the monitor while it is being typed.
function titlePreview(animate) {
  if (!tw) { Player.titlePreview = null; Player.render(); return; }
  Player.pause();
  if (tw.where === "on") {
    const ref = selectedItem() && S.sel.track === "video" ? startOf(S.sel.id) : Player.t;
    if (Player.mode !== "timeline") Player.showTimeline(ref);
  }
  Player.titlePreview = { card: tw.where !== "on", text: tw.text || " ", ...tw.style, animStart: animate ? performance.now() : null };
  Player.render();
}

function closeTitles() {
  tw = null; page = "tasks";
  Player.titlePreview = null;
  renderLeft(); Player.render();
}

function finishTitle() {
  if (!tw) return;
  const text = tw.text.replace(/\s+$/, "");
  if (!text.trim()) { msgBox("Type some text for the title first.", { type: "warning" }); return; }
  const st = tw.style;
  const dur = settings().titleDur;
  if (tw.editing) {
    const it = findItem(tw.editing.track, tw.editing.id);
    if (it) change("Edit Title", () => Object.assign(it, { text, font: st.font, color: st.color, bg: st.bg, size: st.size, anim: st.anim, pos: st.pos }));
  } else if (tw.where === "on") {
    const start = hasVideoSel() ? startOf(S.sel.id) : Player.mode === "timeline" ? Player.t : 0;
    const id = uid("o");
    change("Add Title", () => { S.project.overlays.push({ id, text, start, dur, font: st.font, color: st.color, size: st.size, anim: st.anim, pos: st.pos }); });
    if (S.view !== "timeline") setView("timeline");
    S.sel = { track: "overlays", id };
  } else {
    const item = { id: uid("t"), kind: "title", text, dur, font: st.font, color: st.color, bg: st.bg, size: st.size, anim: st.anim, pos: st.pos };
    const v = S.project.video;
    let idx = tw.where === "begin" ? 0 : v.length;
    if (tw.where === "before" || tw.where === "after") {
      const i = v.findIndex((x) => S.sel && x.id === S.sel.id);
      idx = i < 0 ? v.length : i + (tw.where === "after" ? 1 : 0);
    }
    change(tw.where === "end" ? "Add Credits" : "Add Title", () => { v.splice(idx, 0, item); });
    S.sel = { track: "video", id: item.id };
    Player.showTimeline(startOf(item.id));
  }
  closeTitles();
  refresh();
}
