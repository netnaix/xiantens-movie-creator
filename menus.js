// Menu bar and right-click menus, laid out like the classic editor.
// Items: [label, command, shortcut, enabledFn, checkedFn] or "-" for a separator.
const later = () => false;
const hasSel = () => !!selectedItem();
const hasDel = () => !!S.sel && S.sel.track !== "fx";
const hasVideoSel = () => S.sel && S.sel.track === "video" && !!selectedItem();
const hasAny = () => !!S.sel;
const hasAudioSel = () => !!audioTarget();
const hasClips = () => S.project.video.length > 0;
const isTL = () => S.view === "timeline";

const MENUS = [
  ["File", [
    ["New Project", "newProject", "Ctrl+N"],
    ["Open Project...", "openProject", "Ctrl+O"],
    ["Save Project", "saveProject", "Ctrl+S"],
    ["Save Project As...", "saveProjectAs", "F12"],
    "-",
    ["Save Movie File...", "saveMovie", "Ctrl+P", hasClips],
    "-",
    ["Import into Collections...", "importAny", "Ctrl+I"],
    "-",
    ["Exit", "exit"],
  ]],
  ["Edit", [
    [() => "Undo" + (S.undo.length ? " " + S.undo[S.undo.length - 1].label : ""), "undo", "Ctrl+Z", () => S.undo.length > 0],
    [() => "Redo" + (S.redo.length ? " " + S.redo[S.redo.length - 1].label : ""), "redo", "Ctrl+Y", () => S.redo.length > 0],
    "-",
    ["Cut", "cut", "Ctrl+X", hasAny],
    ["Copy", "copy", "Ctrl+C", hasAny],
    ["Paste", "paste", "Ctrl+V", () => !!S.clipboard],
    ["Delete", "delete", "Del", hasDel],
    [() => "Clear " + (isTL() ? "Timeline" : "Storyboard"), "clearBoard", "Ctrl+Del", () => hasClips() || S.project.music.length || S.project.overlays.length],
    "-",
    ["Rename", "rename", "F2", () => S.sel && S.sel.track === "collection"],
  ]],
  ["View", [
    ["Storyboard", "showStoryboard", "", null, () => S.view === "storyboard", true],
    ["Timeline", "showTimeline", "", null, () => S.view === "timeline", true],
    ["Toggle Storyboard / Timeline", "toggleView", "Ctrl+T"],
    "-",
    ["Task Pane", "showTasks", "", null, () => leftMode === "tasks"],
    ["Collections", "showCollections", "", null, () => leftMode === "collections"],
    "-",
    ["Zoom In", "zoomIn", "Page Down", isTL],
    ["Zoom Out", "zoomOut", "Page Up", isTL],
    ["Zoom to Fit", "zoomFit", "F9", isTL],
    "-",
    ["Full Screen", "fullScreen", "Alt+Enter"],
  ]],
  ["Tools", [
    ["Narrate Timeline...", "", "", later],
    ["AutoMovie...", "", "", later],
    "-",
    ["Titles and Credits...", "titles", ""],
    ["Video Effects", "viewEffects", ""],
    ["Video Transitions", "viewTransitions", ""],
    "-",
    ["Audio Levels...", "audioLevels", ""],
    "-",
    ["Options...", "options", ""],
  ]],
  ["Clip", [
    [() => "Add to " + (isTL() ? "Timeline" : "Storyboard"), "addToBoard", "Ctrl+D", () => S.sel && S.sel.track === "collection"],
    "-",
    ["Video Effects...", "videoEffects", "", () => !!((S.sel && S.sel.track === "video") || (S.lastVideoSel && findItem("video", S.lastVideoSel)))],
    ["Audio", [
      ["Mute", "audioMute", "", hasAudioSel, () => !!(audioTarget() && audioTarget().it.mute)],
      ["Fade In", "audioFadeIn", "", hasAudioSel, () => !!(audioTarget() && audioTarget().it.fadeIn)],
      ["Fade Out", "audioFadeOut", "", hasAudioSel, () => !!(audioTarget() && audioTarget().it.fadeOut)],
      "-",
      ["Volume...", "audioVolume", "Ctrl+U", hasAudioSel],
    ]],
    "-",
    ["Set Start Trim Point", "trimStart", "Ctrl+Shift+I", hasSel],
    ["Set End Trim Point", "trimEnd", "Ctrl+Shift+O", hasSel],
    ["Clear Trim Points", "clearTrim", "Ctrl+Shift+Del", hasSel],
    "-",
    ["Split", "split", "Ctrl+L", () => !!splitTarget()],
    ["Combine", "combine", "Ctrl+M", () => !!combineTarget()],
    "-",
    ["Nudge Left", "nudgeLeft", "Ctrl+Shift+B", () => !!nudgeTarget()],
    ["Nudge Right", "nudgeRight", "Ctrl+Shift+N", () => !!nudgeTarget()],
  ]],
  ["Play", [
    [() => (Player.playing ? "Pause" : "Play") + " " + (isTL() ? "Timeline" : "Storyboard"), "playTimeline", "Ctrl+W", hasClips],
    ["Stop", "stop", "Ctrl+K"],
    [() => "Rewind " + (isTL() ? "Timeline" : "Storyboard"), "rewind", "Ctrl+Q"],
    "-",
    [() => (Player.playing && Player.mode === "clip" ? "Pause" : "Play") + " Clip", "playClip", "", () => !!S.sel],
    "-",
    ["Back", "back", "Ctrl+Alt+Left"],
    ["Previous Frame", "prevFrame", "Alt+Left"],
    ["Next Frame", "nextFrame", "Alt+Right"],
    ["Forward", "forward", "Ctrl+Alt+Right"],
    "-",
    ["Full Screen", "fullScreen", "Alt+Enter"],
  ]],
  ["Help", [
    ["Movie Making Tips", "tips", "F1"],
    "-",
    ...(api.web ? [["Get the Desktop Version...", () => window.open(api.desktopUrl || "download.html", "_blank"), ""]] : []),
    ["About Xianten's Movie Creator", "about", ""],
  ]],
];

let openMenu = null;   // { top: element, box: element }

function buildMenubar() {
  const bar = $("menubar");
  MENUS.forEach(([name, items]) => {
    const t = el("div", "mtop", name);
    t.addEventListener("mousedown", (e) => { e.stopPropagation(); openMenu && openMenu.top === t ? closeMenus() : showMenu(t, items); });
    t.addEventListener("mouseenter", () => { if (openMenu && openMenu.top && openMenu.top !== t) showMenu(t, items); });
    bar.appendChild(t);
  });
  document.addEventListener("mousedown", (e) => { if (openMenu && !openMenu.box.contains(e.target) && !(openMenu.sub && openMenu.sub.contains(e.target))) closeMenus(); });
  window.addEventListener("blur", closeMenus);
}

function closeMenus() {
  if (!openMenu) return;
  openMenu.box.remove();
  if (openMenu.sub) openMenu.sub.remove();
  if (openMenu.top) openMenu.top.classList.remove("open");
  openMenu = null;
}

function menuBox(items) {
  const box = el("div", "menu");
  for (const item of items) {
    if (item === "-") { box.appendChild(el("div", "ms")); continue; }
    const [label, cmd, key, enabled, checked, radio] = item;
    const text = typeof label === "function" ? label() : label;
    if (Array.isArray(cmd)) {                     // a submenu: opens to the right on hover
      const mi = el("div", "mi sub");
      mi.appendChild(el("span", "", esc(text))); mi.appendChild(el("span", "k", "▶"));
      mi.addEventListener("mouseenter", () => {
        if (!openMenu) return;
        if (openMenu.sub) openMenu.sub.remove();
        const sb = menuBox(cmd), r = mi.getBoundingClientRect();
        $("menuLayer").appendChild(sb);
        sb.style.left = Math.min(r.right - 2, innerWidth - sb.offsetWidth - 4) + "px"; sb.style.top = Math.min(r.top - 3, innerHeight - sb.offsetHeight - 4) + "px";
        openMenu.sub = sb; openMenu.subOf = mi;
      });
      box.appendChild(mi);
      continue;
    }
    const ok = (!enabled || enabled()) && cmd !== "" && cmd !== null;
    const mi = el("div", "mi" + (ok ? "" : " dis") + (checked && checked() ? (radio ? " radio" : " chk") : ""));
    mi.appendChild(el("span", "", esc(text)));
    if (key) mi.appendChild(el("span", "k", key));
    if (!ok && (cmd === "" || cmd === null)) mi.title = "Coming in a later version";
    if (typeof cmd === "function") mi.addEventListener("mouseup", () => { if (!ok) return; closeMenus(); cmd(); });
    else mi.addEventListener("mouseup", () => { if (!ok) return; closeMenus(); run(cmd); });
    mi.addEventListener("mouseenter", () => { if (openMenu && openMenu.sub && openMenu.subOf && openMenu.subOf.parentNode === box) { openMenu.sub.remove(); openMenu.sub = null; } });
    box.appendChild(mi);
  }
  return box;
}

function showMenu(top, items) {
  closeMenus();
  const box = menuBox(items);
  const r = top.getBoundingClientRect();
  box.style.left = r.left + "px"; box.style.top = r.bottom + "px";
  $("menuLayer").appendChild(box);
  top.classList.add("open");
  openMenu = { top, box };
}

function contextMenu(e, items) {
  e.preventDefault(); e.stopPropagation();
  closeMenus();
  const box = menuBox(items);
  $("menuLayer").appendChild(box);
  const w = box.offsetWidth, h = box.offsetHeight;
  box.style.left = Math.min(e.clientX, innerWidth - w - 4) + "px";
  box.style.top = Math.min(e.clientY, innerHeight - h - 4) + "px";
  openMenu = { top: null, box };
}
