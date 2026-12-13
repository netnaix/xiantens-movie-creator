// The web version's stand-in for the desktop app's back end (window.api).
// Files stay on the user's computer: FFmpeg runs inside the page (WebAssembly)
// and reads the user's files straight from disk.
/* global FF, WebExport, ExportPlan, S */
(() => {
  const VIDEO_EXT = [".mp4", ".m4v", ".mov", ".avi", ".wmv", ".asf", ".mpg", ".mpeg", ".mkv", ".webm", ".flv", ".3gp", ".mts", ".m2ts", ".ts", ".vob", ".dv"];
  const AUDIO_EXT = [".mp3", ".wav", ".wma", ".m4a", ".aac", ".ogg", ".oga", ".flac", ".opus", ".aif", ".aiff"];
  const IMAGE_EXT = [".jpg", ".jpeg", ".png", ".gif", ".bmp", ".webp", ".jfif", ".ico"];
  const PLAYABLE_VIDEO_EXT = [".mp4", ".m4v", ".mov", ".webm"];
  const PLAYABLE_VIDEO_CODECS = ["h264", "vp8", "vp9", "av1"];
  const PLAYABLE_AUDIO_CODECS = ["aac", "mp3", "opus", "vorbis", "flac", "pcm_s16le", "pcm_s24le", "pcm_f32le", "pcm_u8"];
  const PLAYABLE_IMAGE_EXT = [".jpg", ".jpeg", ".png", ".gif", ".bmp", ".webp", ".jfif", ".ico"];
  const extOf = (p) => { const m = /\.[^./\\]+$/.exec(p || ""); return m ? m[0].toLowerCase() : ""; };
  const baseName = (p) => String(p).split(/[\\/]/).pop();

  // ---- The user's files: a path like /m/3/clip.mp4 stands for a File the user picked ----
  const files = new Map();      // path -> File
  const urls = new Map();       // path -> blob URL
  const made = new Set();       // blob URLs we made (thumbnails, preview copies, movies)
  let fileNo = 0;
  async function addFile(file) {
    const dir = "/m/" + (++fileNo);
    const p = await FF.mount(dir, file);
    files.set(p, file);
    return p;
  }
  function urlFor(p) {
    if (!p) return "";
    if (/^(blob|data|https?):/.test(p)) return p;
    if (!urls.has(p) && files.has(p)) urls.set(p, URL.createObjectURL(files.get(p)));
    return urls.get(p) || "";
  }
  function blobUrl(bytes, type) { const u = URL.createObjectURL(new Blob([bytes], { type })); made.add(u); return u; }

  // ---- File pickers ----
  function pickFiles({ multiple = false, accept = "" } = {}) {
    return new Promise((resolve) => {
      const inp = document.createElement("input");
      inp.type = "file"; inp.multiple = multiple; if (accept) inp.accept = accept;
      inp.style.display = "none"; document.body.appendChild(inp);
      let done = false;
      const finish = (v) => { if (done) return; done = true; inp.remove(); resolve(v); };
      inp.onchange = () => finish([...inp.files]);
      inp.addEventListener("cancel", () => finish([]));
      inp.click();
    });
  }
  function download(url, name) {
    const a = document.createElement("a");
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  }

  // ---- Message boxes drawn in the page, in the same style as the app's dialogs ----
  const ICONS = { info: "ℹ️", warning: "⚠️", error: "⛔", question: "❓", none: "" };
  function message(o) {
    return new Promise((resolve) => {
      const d = document.createElement("div");
      d.className = "dlg msgbox";
      d.innerHTML = `<div class="titlebar"><span></span><div class="wbtns"><div class="x" title="Close">✕</div></div></div>
        <div class="mbody"><div class="mic"></div><div class="mtext"><div class="mmsg"></div><div class="mdet"></div></div></div><div class="mbtns"></div>`;
      d.querySelector(".titlebar span").textContent = APP_NAME;
      d.querySelector(".mic").textContent = ICONS[o.type] ?? ICONS.info;
      d.querySelector(".mmsg").textContent = o.message || "";
      d.querySelector(".mdet").textContent = o.detail || "";
      const buttons = o.buttons && o.buttons.length ? o.buttons : ["OK"];
      const cancelId = o.cancelId ?? buttons.length - 1;
      const finish = (i) => { d.remove(); removeEventListener("keydown", keys, true); resolve({ response: i }); };
      const row = d.querySelector(".mbtns");
      buttons.forEach((b, i) => {
        const btn = document.createElement("button"); btn.className = "xpbtn"; btn.textContent = b;
        btn.onclick = () => finish(i); row.appendChild(btn);
        if (i === (o.defaultId ?? 0)) setTimeout(() => btn.focus(), 0);
      });
      d.querySelector(".x").onclick = () => finish(cancelId);
      const keys = (e) => {
        if (e.key === "Escape") { e.stopPropagation(); e.preventDefault(); finish(cancelId); }
      };
      addEventListener("keydown", keys, true);
      document.getElementById("modalLayer").appendChild(d);
    });
  }

  // ---- Reading media ----
  function kindOf(p) {
    const e = extOf(p);
    if (VIDEO_EXT.includes(e)) return "video";
    if (AUDIO_EXT.includes(e)) return "audio";
    if (IMAGE_EXT.includes(e)) return "image";
    return null;
  }
  async function probe(p) {
    const kind = kindOf(p);
    if (!kind) throw new Error("Unsupported file type: " + baseName(p));
    const j = JSON.parse(await FF.probe(["-v", "error", "-print_format", "json", "-show_format", "-show_streams", p]));
    const streams = j.streams || [];
    const v = streams.find((s) => s.codec_type === "video" && !(s.disposition && s.disposition.attached_pic));
    const a = streams.find((s) => s.codec_type === "audio");
    let duration = parseFloat(j.format && j.format.duration);
    if (!isFinite(duration)) duration = parseFloat((v || a || {}).duration);
    const ext = extOf(p), name = baseName(p);
    const info = {
      path: p, name: name.replace(/\.[^.]+$/, ""), type: kind,
      duration: kind === "image" ? 0 : (isFinite(duration) ? duration : 0),
      width: v ? v.width : 0, height: v ? v.height : 0, hasAudio: !!a, rotation: 0,
    };
    if (v) {
      const sd = (v.side_data_list || []).find((d) => d.rotation !== undefined);
      const rot = sd ? sd.rotation : parseInt((v.tags || {}).rotate || "0", 10);
      info.rotation = ((rot % 360) + 360) % 360;
      if (info.rotation === 90 || info.rotation === 270) [info.width, info.height] = [info.height, info.width];
    }
    if (kind === "video") {
      if (!v) throw new Error(name + " has no video picture.");
      const okVideo = PLAYABLE_VIDEO_EXT.includes(ext) && PLAYABLE_VIDEO_CODECS.includes(v.codec_name) && (!v.pix_fmt || v.pix_fmt === "yuv420p" || v.pix_fmt === "yuvj420p");
      info.playable = okVideo && (!a || PLAYABLE_AUDIO_CODECS.includes(a.codec_name));
    } else if (kind === "audio") {
      if (!a) throw new Error(name + " has no sound.");
      info.playable = PLAYABLE_AUDIO_CODECS.includes(a.codec_name) && ![".wma", ".aif", ".aiff"].includes(ext);
    } else info.playable = PLAYABLE_IMAGE_EXT.includes(ext);
    return info;
  }
  let thumbNo = 0;
  async function thumb(info) {
    if (info.type === "audio" || !files.has(info.path)) return null;
    const out = `/tmp/th${++thumbNo}.jpg`, args = ["-v", "error"];
    if (info.type === "video") args.push("-ss", String(Math.min(1, info.duration / 3)));
    args.push("-i", info.path, "-frames:v", "1", "-vf", "scale=160:120:force_original_aspect_ratio=decrease,pad=160:120:(ow-iw)/2:(oh-ih)/2:black", "-q:v", "4", out);
    await FF.exec(args, { worker: "quick" });
    const bytes = await FF.read(out, "quick"); FF.rm(out, "quick");
    return blobUrl(bytes, "image/jpeg");
  }
  const proxyListeners = [];
  const proxies = new Map();     // path -> blob URL
  async function proxy(id, info) {
    if (proxies.has(info.path)) return proxies.get(info.path);
    const ext = info.type === "video" ? ".mp4" : info.type === "audio" ? ".m4a" : ".png";
    const out = `/tmp/px${id}${ext}`;
    let args;
    if (info.type === "video") args = ["-v", "error", "-progress", "pipe:1", "-i", info.path, "-vf", "scale=-2:'min(540,ih)',format=yuv420p",
      "-c:v", "libx264", "-preset", "veryfast", "-crf", "26", "-g", "15", "-c:a", "aac", "-b:a", "128k", "-ac", "2", "-movflags", "+faststart", out];
    else if (info.type === "audio") args = ["-v", "error", "-progress", "pipe:1", "-i", info.path, "-vn", "-c:a", "aac", "-b:a", "160k", out];
    else args = ["-v", "error", "-i", info.path, "-frames:v", "1", out];
    await FF.exec(args, {
      worker: "main",
      onLine: (l) => {
        const m = /out_time_us=(\d+)/.exec(l);
        if (m && info.duration > 0) { const p = Math.min(1, parseInt(m[1], 10) / 1e6 / info.duration); proxyListeners.forEach((f) => f(id, p)); }
      },
    });
    const bytes = await FF.read(out); FF.rm(out);
    const u = blobUrl(bytes, info.type === "video" ? "video/mp4" : info.type === "audio" ? "audio/mp4" : "image/png");
    proxies.set(info.path, u);
    return u;
  }

  // ---- Projects: Chrome and Edge can save back to the same file; other browsers download ----
  const handles = new Map();     // project name -> file handle
  const PROJ_TYPES = [{ description: APP_NAME + " Projects", accept: { "application/json": [".rmproj"] } }];
  async function saveProject(json, filePath, saveAs) {
    if (window.showSaveFilePicker) {
      let h = filePath && !saveAs ? handles.get(filePath) : null;
      if (!h) {
        try { h = await showSaveFilePicker({ suggestedName: filePath ? baseName(filePath) : "My Movie.rmproj", types: PROJ_TYPES }); }
        catch (e) { if (e.name === "AbortError") return null; throw e; }
      }
      const w = await h.createWritable(); await w.write(json); await w.close();
      handles.set(h.name, h);
      return h.name;
    }
    let name = filePath && !saveAs ? baseName(filePath) : null;
    if (!name) {
      const r = await textPrompt("Save Project As", "File name:", filePath ? baseName(filePath) : "My Movie.rmproj");
      if (!r) return null;
      name = /\.rmproj$/i.test(r) ? r : r + ".rmproj";
    }
    download(blobUrl(json, "application/json"), name);
    return name;
  }
  async function openProject() {
    if (window.showOpenFilePicker) {
      let h;
      try { [h] = await showOpenFilePicker({ types: PROJ_TYPES }); } catch (e) { if (e.name === "AbortError") return null; throw e; }
      handles.set(h.name, h);
      return { path: h.name, json: await (await h.getFile()).text() };
    }
    const [f] = await pickFiles({ accept: ".rmproj" });
    return f ? { path: f.name, json: await f.text() } : null;
  }
  function textPrompt(title, label, value) {
    return new Promise((resolve) => {
      const d = document.createElement("div");
      d.className = "dlg msgbox";
      d.innerHTML = `<div class="titlebar"><span></span><div class="wbtns"><div class="x">✕</div></div></div>
        <div class="mbody" style="flex-direction:column;align-items:stretch"><label></label><input type="text" style="margin-top:6px"></div>
        <div class="mbtns"><button class="xpbtn ok">OK</button><button class="xpbtn cancel">Cancel</button></div>`;
      d.querySelector(".titlebar span").textContent = title;
      d.querySelector("label").textContent = label;
      const inp = d.querySelector("input"); inp.value = value;
      const finish = (v) => { d.remove(); resolve(v); };
      d.querySelector(".ok").onclick = () => finish(inp.value.trim());
      d.querySelector(".cancel").onclick = d.querySelector(".x").onclick = () => finish(null);
      inp.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter") finish(inp.value.trim()); if (e.key === "Escape") finish(null); });
      document.getElementById("modalLayer").appendChild(d);
      setTimeout(() => { inp.focus(); inp.select(); }, 0);
    });
  }

  // ---- Saving the movie ----
  const exportListeners = [];
  const movies = new Map();      // "Downloads/name.mp4" -> blob URL
  let currentExport = null;
  async function exportMovie(project, opts) {
    currentExport = WebExport.run(project, opts, (p) => exportListeners.forEach((f) => f(p)));
    try {
      const r = await currentExport.promise;
      const u = blobUrl(r.bytes, "video/mp4");
      movies.set(opts.output, u); window.__lastMovieUrl = u;
      download(u, baseName(opts.output));
      return { output: opts.output, size: r.size, duration: r.duration };
    } finally { currentExport = null; }
  }

  const stateListeners = [];
  addEventListener("fullscreenchange", () => stateListeners.forEach((f) => f(!!document.fullscreenElement)));
  const toggleFull = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {});

  window.api = {
    web: true,
    win: {
      min() {}, close() {}, max: toggleFull,
      fullscreen(on) { if (!!document.fullscreenElement !== !!on) toggleFull(); },
      onState(f) { stateListeners.push(f); },
    },
    closeOk() {},
    onCloseRequest() {},
    message,
    async importDialog(kind) {
      const acc = { video: VIDEO_EXT, image: IMAGE_EXT, audio: AUDIO_EXT }[kind] || [...VIDEO_EXT, ...IMAGE_EXT, ...AUDIO_EXT];
      const picked = await pickFiles({ multiple: true, accept: acc.join(",") });
      const out = [];
      for (const f of picked) out.push(await addFile(f));
      return out;
    },
    async kind(p) { return kindOf(p); },
    probe, thumb, proxy,
    onProxyProgress(f) { proxyListeners.push(f); },
    saveProject, openProject,
    onOpenPath() {},
    async exists(p) {
      if (p === "Downloads") return true;
      if (/^blob:/.test(p)) return made.has(p);
      return files.has(p);
    },
    async locate(name) {
      const [f] = await pickFiles({});
      return f ? addFile(f) : null;
    },
    async presets() { return Object.fromEntries(Object.entries(ExportPlan.PRESETS).filter(([k]) => k !== "hd2160").map(([k, v]) => [k, v.label])); },
    async defaultFolder() { return "Downloads"; },
    async chooseFolder() { return null; },
    async join(...parts) { return parts.join("/"); },
    exportMovie,
    cancelExport() { if (currentExport) currentExport.cancel(); },
    onExportProgress(f) { exportListeners.push(f); },
    openPath(p) { const u = movies.get(p) || urlFor(p); if (u) window.open(u, "_blank"); },
    showInFolder() {},
    async saveFrame(dataUrl, name) { download(dataUrl, name + ".png"); return name + ".png"; },
    // The web version adds a File, not a path: give dropped files a path too.
    pathForFile(f) { return addFile(f); },
    url: urlFor,
  };

  // Where Help > Get the Desktop Version goes (a page next to the app).
  window.api.desktopUrl = "download.html";
  document.body.classList.add("web");

  // Ask before leaving with unsaved changes (the browser shows its own prompt).
  addEventListener("beforeunload", (e) => { if (typeof S !== "undefined" && S.dirty) { e.preventDefault(); e.returnValue = ""; } });
})();
