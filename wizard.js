// Save Movie Wizard, Audio Levels, Options and About boxes.
let PRESET_LABELS = {};
let exportProgressFn = null;
const PRESET_SIZES = { hd2160: [3840, 2160], hd1080: [1920, 1080], hd720: [1280, 720], dvd: [854, 480], email: [640, 360] };
const PRESET_BPP = { best: 0.11, hd2160: 0.07, hd1080: 0.08, hd720: 0.085, dvd: 0.09, email: 0.07 };
const PRESET_ABR = { best: 192, hd2160: 192, hd1080: 192, hd720: 160, dvd: 160, email: 96 };

function exportSize(preset) {
  if (PRESET_SIZES[preset]) return PRESET_SIZES[preset];
  let w = 0, h = 0;
  for (const it of S.project.video) { const m = mediaOf(it); if (m && m.type === "video" && m.width * m.height > w * h) { w = m.width; h = m.height; } }
  if (!w) return [1280, 720];
  const [mw, mh] = api.web ? [1920, 1080] : [3840, 2160];
  const k = Math.min(1, mw / w, mh / h);
  const ev = (n) => { n = Math.round(n); return n % 2 ? n + 1 : n; };
  return [ev(w * k), ev(h * k)];
}
function estimateMB(preset) {
  const [w, h] = exportSize(preset);
  const kbps = (w * h * 30 * PRESET_BPP[preset]) / 1000 + PRESET_ABR[preset];
  return (kbps * movieLength()) / 8 / 1000;
}

function dialogFrame(cls, title) {
  const d = el("div", "dlg " + cls);
  d.innerHTML = `<div class="titlebar"><span>${esc(title)}</span><div class="wbtns"><div class="x" title="Close">✕</div></div></div>`;
  $("modalLayer").appendChild(d);
  return d;
}

// ======================= Save Movie Wizard =======================
async function saveMovieWizard(preset = "best") {
  if (!S.project.video.length) { await msgBox("There is nothing on the storyboard yet. Drag clips onto the storyboard first, then save your movie.", { type: "info" }); return; }
  Player.pause();
  if (!Object.keys(PRESET_LABELS).length) PRESET_LABELS = await api.presets();
  const missing = S.project.video.map(mediaOf).filter((m) => m && m._missing);
  if (missing.length) { await msgBox(`Some files on the storyboard can't be found:\n\n${missing.map((m) => m.path).join("\n")}`, { type: "warning" }); return; }
  const w = {
    step: 1, preset,
    name: S.path ? S.path.split(/[\\/]/).pop().replace(/\.rmproj$/i, "") : "My Movie",
    folder: localStorage.getItem("movieFolder") || await api.defaultFolder(),
    playAfter: true, output: null, started: 0,
  };
  const d = dialogFrame("wiz", "Save Movie Wizard");
  d.insertAdjacentHTML("beforeend", `<div class="wtop"><div><h1></h1><p></p></div><div class="ic">🎬</div></div><div class="wbody"></div>
    <div class="wfoot"><button class="xpbtn back">&lt; Back</button><button class="xpbtn next">Next &gt;</button><span class="gap"></span><button class="xpbtn cancel">Cancel</button></div>`);
  const [h1, sub, body] = [d.querySelector("h1"), d.querySelector(".wtop p"), d.querySelector(".wbody")];
  const [bBack, bNext, bCancel] = [d.querySelector(".back"), d.querySelector(".next"), d.querySelector(".cancel")];
  const close = () => { d.remove(); };
  d.querySelector(".titlebar .x").onclick = () => bCancel.click();

  const show = () => {
    bBack.disabled = w.step === 1 || w.step >= 3;
    bNext.disabled = w.step === 3;
    bNext.textContent = w.step === 4 ? "Finish" : "Next >";
    bCancel.disabled = w.step === 4;
    if (w.step === 1) {
      h1.textContent = "Saved Movie File"; sub.textContent = "Enter information for your saved movie file.";
      body.innerHTML = `<p><b>1.</b> Enter a file name for your saved movie.</p><input type="text" class="nm"><p style="margin-top:16px"><b>2.</b> Choose a place to save your movie.</p>
        <div class="pathrow"><input type="text" class="fd"><button class="xpbtn br">Browse...</button></div>`;
      const nm = body.querySelector(".nm"), fd = body.querySelector(".fd");
      nm.value = w.name; fd.value = w.folder;
      if (api.web) body.querySelector(".pathrow").outerHTML = `<p style="margin:4px 0 0 16px;color:#333">Your movie will be saved to your browser's <b>Downloads</b> folder.</p>`;
      nm.oninput = () => { w.name = nm.value; }; if (!api.web) fd.oninput = () => { w.folder = fd.value; };
      [nm, fd].filter((i) => i.isConnected).forEach((i) => i.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter") bNext.click(); }));
      if (!api.web) body.querySelector(".br").onclick = async () => { const f = await api.chooseFolder(w.folder); if (f) { w.folder = f; fd.value = f; } };
      setTimeout(() => { nm.focus(); nm.select(); }, 0);
    } else if (w.step === 2) {
      h1.textContent = "Movie Setting"; sub.textContent = "Select the setting you want to use to save your movie. The setting you select determines the quality and file size of your saved movie.";
      body.innerHTML = `<div class="opts"></div><div class="det"></div>`;
      const opts = body.querySelector(".opts"), det = body.querySelector(".det");
      const detail = () => {
        const [W, H] = exportSize(w.preset), mb = estimateMB(w.preset);
        det.innerHTML = `<b>File type:</b><span>MP4 video (plays on almost any computer, phone or TV)</span><b>Display size:</b><span>${W} x ${H} pixels</span>
          <b>Frames per second:</b><span>30</span><b>Movie length:</b><span>${fmtTime(movieLength())}</span>
          <b>Estimated file size:</b><span>about ${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB</span>`;
      };
      for (const [k, label] of Object.entries(PRESET_LABELS)) {
        const l = el("label", "", `<input type="radio" name="pr" value="${k}"> ${esc(label)}`);
        const r = l.querySelector("input"); r.checked = k === w.preset;
        r.onchange = () => { w.preset = k; detail(); };
        opts.appendChild(l);
      }
      detail();
    } else if (w.step === 3) {
      h1.textContent = "Saving Movie"; sub.textContent = "Your movie is being saved.";
      body.innerHTML = `<p class="pct">Saving movie...</p><div class="xpprog"><div class="f"></div></div><p class="left" style="text-align:right;color:#555">&nbsp;</p>
        <p style="margin-top:14px">Movie file name:<br>&nbsp;&nbsp;${esc(w.output.split(/[\\/]/).pop())}</p><p>Movie location:<br>&nbsp;&nbsp;${esc(w.folder)}</p>${api.web ? `<p style="margin-top:14px;color:#555">Saving happens on your own computer; your videos are never uploaded. In a web browser this is slower than in the desktop version, so longer movies can take a while.</p>` : ""}`;
    } else {
      h1.textContent = "Completing the Save Movie Wizard"; sub.textContent = "";
      body.innerHTML = `<p>You have successfully saved your movie.</p><p style="margin-top:10px"><label style="display:flex;gap:6px;align-items:center"><input type="checkbox" class="pa"> Play movie when I click Finish.</label></p>
        <p style="margin-top:20px">To close this wizard, click Finish.</p>`;
      const pa = body.querySelector(".pa"); pa.checked = w.playAfter; pa.onchange = () => { w.playAfter = pa.checked; };
    }
  };

  exportProgressFn = ((p) => {
    if (w.step !== 3 || !d.isConnected) return;
    const f = body.querySelector(".f"); if (f) f.style.width = (p * 100) + "%";
    const el1 = body.querySelector(".pct"); if (el1) el1.textContent = `Saving movie... ${Math.floor(p * 100)}% complete`;
    const left = body.querySelector(".left");
    if (left && p > 0.02) { const secs = ((performance.now() - w.started) / 1000) * (1 - p) / p; left.textContent = secs < 60 ? "Less than a minute remaining" : `${Math.ceil(secs / 60)} minutes remaining`; }
  });

  bBack.onclick = () => { if (w.step > 1) { w.step--; show(); } };
  bCancel.onclick = () => {
    if (w.step === 3) { api.cancelExport(); return; }
    close();
  };
  bNext.onclick = async () => {
    if (w.step === 1) {
      const name = w.name.trim().replace(/\.mp4$/i, "");
      if (!name || /[\\/:*?"<>|]/.test(name)) { await msgBox('A file name can\'t be empty or contain any of these characters: \\ / : * ? " < > |', { type: "warning" }); return; }
      if (!w.folder || !(await api.exists(w.folder))) { await msgBox("That folder doesn't exist. Click Browse to choose a place to save your movie.", { type: "warning" }); return; }
      w.name = name;
      w.output = await api.join(w.folder, name + ".mp4");
      if (await api.exists(w.output) && await msgBox(`${name}.mp4 already exists.\nDo you want to replace it?`, { type: "warning", buttons: ["Yes", "No"] }) !== 0) return;
      localStorage.setItem("movieFolder", w.folder);
      w.step = 2; show(); return;
    }
    if (w.step === 2) {
      w.step = 3; w.started = performance.now(); show();
      setStatus("Saving movie...");
      try {
        await api.exportMovie(exportableProject(), { preset: w.preset, output: w.output });
        w.step = 4; show(); setStatus("Movie saved: " + w.output);
      } catch (e) {
        setStatus();
        if (/cancelled/.test(e.message)) { close(); setStatus("Saving the movie was cancelled."); return; }
        await msgBox(APP_NAME + " could not save the movie.", { type: "error", detail: e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, "") });
        w.step = 2; show();
      }
      return;
    }
    if (w.step === 4) { close(); if (w.playAfter) api.openPath(w.output); }
  };
  show();
}

// Only what the exporter needs (no thumbnails or progress fields).
function exportableProject() {
  const media = {};
  for (const [k, m] of Object.entries(S.project.media)) media[k] = { path: m.path, type: m.type, duration: m.duration, width: m.width, height: m.height, hasAudio: m.hasAudio };
  return { media, video: S.project.video, overlays: S.project.overlays, music: S.project.music, audioBalance: S.project.audioBalance };
}

// ======================= Audio Levels =======================
function audioLevels() {
  if (document.querySelector(".levels.audio")) return;
  const d = dialogFrame("levels audio", "Audio Levels");
  d.insertAdjacentHTML("beforeend", `<div class="body"><input type="range" min="0" max="100" step="1"><div class="lv"><span>Audio from video</span><span>Audio/Music</span></div></div><div class="foot"><button class="xpbtn">Close</button></div>`);
  const r = d.querySelector("input");
  r.value = Math.round((S.project.audioBalance ?? 0.5) * 100);
  const ed = dragEdit("Audio Levels");
  r.oninput = () => { S.project.audioBalance = r.value / 100; Player.render(); };
  const close = () => { d.remove(); ed.done(); };
  d.querySelector(".foot button").onclick = close;
  d.querySelector(".titlebar .x").onclick = close;
}

// Clip > Audio > Volume: one clip's sound (a video clip's own sound or a music clip).
function clipVolume(track, id) {
  const it = findItem(track, id); if (!it) return;
  const d = dialogFrame("levels", "Audio Clip Volume");
  d.insertAdjacentHTML("beforeend", `<div class="body"><div>Volume: <b class="v"></b></div>
    <input type="range" class="r" min="0" max="150" step="5" style="margin-top:8px">
    <div class="lv"><span>Mute</span><span>Loud</span></div>
    <label style="display:flex;gap:6px;align-items:center;margin-top:8px"><input type="checkbox" class="m"> Mute clip</label></div>
    <div class="foot"><button class="xpbtn reset" style="margin-right:auto">Reset</button><button class="xpbtn ok">OK</button><button class="xpbtn cancel">Cancel</button></div>`);
  const r = d.querySelector(".r"), v = d.querySelector(".v"), m = d.querySelector(".m");
  const orig = { volume: it.volume, mute: it.mute };
  const show = () => { v.textContent = r.value + "%"; r.disabled = m.checked; };
  r.value = Math.round((it.volume ?? 1) * 100); m.checked = !!it.mute; show();
  r.oninput = () => { it.volume = r.value / 100; show(); Player.render(); };
  m.onchange = () => { it.mute = m.checked; show(); Player.render(); };
  d.querySelector(".reset").onclick = () => { r.value = 100; m.checked = false; it.volume = 1; it.mute = false; show(); Player.render(); };
  const putBack = () => { it.volume = orig.volume; it.mute = orig.mute; if (it.volume === undefined) delete it.volume; if (!it.mute) delete it.mute; };
  d.querySelector(".ok").onclick = () => {
    const nv = it.volume ?? 1, nm = !!it.mute;
    putBack(); d.remove();
    if (nv !== (it.volume ?? 1) || nm !== !!it.mute) change("Volume", () => { if (nv === 1) delete it.volume; else it.volume = nv; if (nm) it.mute = true; else delete it.mute; });
    Player.render();
  };
  d.querySelector(".cancel").onclick = d.querySelector(".titlebar .x").onclick = () => { putBack(); d.remove(); Player.render(); };
}

// ======================= Video Effects =======================
// Like the classic dialog: available effects on the left, the clip's effects on the right.
function videoEffectsDialog(id) {
  const it = findItem("video", id); if (!it) return;
  let chosen = [...(it.effects || [])];
  const d = dialogFrame("vfx", "Add or Remove Video Effects");
  d.insertAdjacentHTML("beforeend", `<div class="body">
    <div class="cols">
      <div><div>Available effects:</div><select class="av" size="14"></select></div>
      <div class="mid"><button class="xpbtn add">Add &gt;&gt;</button><button class="xpbtn rem">&lt;&lt; Remove</button></div>
      <div><div>Displayed effects:</div><select class="ds" size="14"></select></div>
      <div class="mid"><button class="xpbtn up">Move Up</button><button class="xpbtn down">Move Down</button></div>
    </div></div>
    <div class="foot"><button class="xpbtn ok">OK</button><button class="xpbtn cancel">Cancel</button></div>`);
  const av = d.querySelector(".av"), ds = d.querySelector(".ds");
  // Every effect stays available: the same one can be added twice (stronger), up to six in all.
  const addBtn = d.querySelector(".add");
  const fill = (dsIndex) => {
    const avSel = av.value;
    av.innerHTML = ""; ds.innerHTML = "";
    for (const e of FX.EFFECTS) { const o = el("option", "", esc(e.name)); o.value = e.id; av.appendChild(o); }
    chosen.forEach((id2) => { const o = el("option", "", esc(FX.EFFECT[id2].name)); o.value = id2; ds.appendChild(o); });
    av.value = avSel || "";
    if (dsIndex != null) ds.selectedIndex = Math.min(dsIndex, chosen.length - 1);
    addBtn.disabled = chosen.length >= MAX_EFFECTS;
  };
  fill();
  const add = () => { const v = av.value; if (!v || chosen.length >= MAX_EFFECTS) return; chosen.push(v); fill(chosen.length - 1); };
  const rem = () => { const i = ds.selectedIndex; if (i < 0) return; chosen.splice(i, 1); fill(i); };
  const move = (dir) => { const i = ds.selectedIndex, j = i + dir; if (i < 0 || j < 0 || j >= chosen.length) return; [chosen[i], chosen[j]] = [chosen[j], chosen[i]]; fill(j); };
  addBtn.onclick = add; av.ondblclick = add;
  d.querySelector(".rem").onclick = rem; ds.ondblclick = rem;
  d.querySelector(".up").onclick = () => move(-1);
  d.querySelector(".down").onclick = () => move(1);
  av.onchange = () => { Player.loadFx("effect", av.value); };
  d.querySelector(".ok").onclick = () => {
    d.remove();
    if (JSON.stringify(chosen) !== JSON.stringify(it.effects || [])) change("Video Effects", () => { if (chosen.length) it.effects = chosen; else delete it.effects; });
    Player.showTimeline(startOf(id));
  };
  d.querySelector(".cancel").onclick = d.querySelector(".titlebar .x").onclick = () => { d.remove(); if (Player.mode === "fx") Player.showTimeline(startOf(id)); };
}

// Transition length (the classic editor changed it by dragging; this is the same number typed in).
async function transitionDuration(id) {
  const it = findItem("video", id); if (!it || !it.trans) return;
  const x = layout().find((y) => y.it.id === id);
  const v = await promptText("Transition Duration", "How long the transition lasts (seconds):", (x ? x.tin : it.trans.dur).toFixed(2));
  const n = parseFloat(v);
  if (!(n >= 0.25)) return;
  change("Transition Duration", () => { it.trans.dur = Math.min(60, n); });
}

// ======================= Options =======================
function optionsDialog() {
  const s = settings();
  const d = dialogFrame("levels", "Options");
  d.insertAdjacentHTML("beforeend", `<div class="body"><b>Default durations</b>
    <div style="display:grid;grid-template-columns:1fr 70px auto;gap:6px;align-items:center;margin-top:8px">
      <span>Picture duration:</span><input type="number" class="pd" min="0.25" max="600" step="0.25" style="height:21px;border:1px solid #7f9db9"><span>seconds</span>
      <span>Title duration:</span><input type="number" class="td" min="0.25" max="600" step="0.25" style="height:21px;border:1px solid #7f9db9"><span>seconds</span>
      <span>Transition duration:</span><input type="number" class="trd" min="0.25" max="60" step="0.25" style="height:21px;border:1px solid #7f9db9"><span>seconds</span>
    </div><p style="margin-top:10px;color:#555">New pictures, titles and transitions use these lengths. You can still change each one on the timeline.</p></div>
    <div class="foot"><button class="xpbtn restore" style="margin-right:auto">Restore All Defaults</button><button class="xpbtn ok">OK</button><button class="xpbtn cancel">Cancel</button></div>`);
  d.querySelector(".restore").onclick = () => { d.querySelector(".pd").value = PICTURE_DEFAULT; d.querySelector(".td").value = TITLE_DEFAULT; d.querySelector(".trd").value = FX.DEFAULT_TRANSITION_DUR; };
  const pd = d.querySelector(".pd"), td = d.querySelector(".td"), trd = d.querySelector(".trd");
  pd.value = s.pictureDur; td.value = s.titleDur; trd.value = transitionDur();
  [pd, td, trd].forEach((i) => i.addEventListener("keydown", (e) => e.stopPropagation()));
  d.querySelector(".ok").onclick = () => {
    const a = parseFloat(pd.value), b = parseFloat(td.value);
    if (a >= 0.25) localStorage.setItem("pictureDur", a);
    if (b >= 0.25) localStorage.setItem("titleDur", b);
    const c = parseFloat(trd.value);
    if (c >= 0.25) localStorage.setItem("transDur", c);
    d.remove();
  };
  d.querySelector(".cancel").onclick = d.querySelector(".titlebar .x").onclick = () => d.remove();
}

function aboutDialog() {
  const d = dialogFrame("about", "About " + APP_NAME);
  d.insertAdjacentHTML("beforeend", `<div class="body"><b style="font-size:13px">${APP_NAME}</b> — Version 2<br>By XiantenDesigns<br><br>A simple home movie maker.<br><br>Video work is done by FFmpeg (ffmpeg.org).<br><br><button class="xpbtn">OK</button></div>`);
  d.querySelector("button").onclick = d.querySelector(".titlebar .x").onclick = () => d.remove();
}
