// The monitor: plays one clip from a collection, or the whole storyboard/timeline.
const FRAME = 1 / 30;

const Player = {
  mode: "timeline",      // "timeline" or "clip"
  clipId: null,          // media id shown in clip mode
  t: 0,
  playing: false,
  last: 0,
  vids: null,
  active: 0,
  audios: new Map(),     // music item id -> <audio>
  clipAudio: null,
  aspect: 16 / 9,

  init() {
    this.vids = [$("vidA"), $("vidB")];
    this.vids.forEach((v) => {
      v.addEventListener("error", () => { const m = this.mediaForSrc(v.dataset.src); if (m) requestProxy(m, true); });
      // The effects picture is drawn from the video: redraw it once a new frame is ready (when paused).
      for (const ev of ["seeked", "loadeddata"]) v.addEventListener(ev, () => { if (!this.playing && $("fxCanvas").style.display === "block") requestAnimationFrame(() => this.render()); });
    });
    this.clipAudio = new Audio();
    this.initSeek();
    new ResizeObserver(() => this.fitStage()).observe($("screen"));
    requestAnimationFrame(this.tick.bind(this));
    this.update();
  },

  mediaForSrc(src) { return Object.values(S.project.media).find((m) => fileUrl(m.proxy || m.path) === src); },

  // ---------- shape of the picture ----------
  fitStage() {
    const sc = $("screen"), st = $("stage");
    const W = sc.clientWidth, H = sc.clientHeight;
    let w = W, h = W / this.aspect;
    if (h > H) { h = H; w = H * this.aspect; }
    st.style.width = Math.floor(w) + "px"; st.style.height = Math.floor(h) + "px";
    this.render();
  },
  updateAspect() {
    let best = null;
    for (const it of S.project.video) {
      const m = mediaOf(it);
      if (m && m.type === "video" && (!best || m.width * m.height > best.width * best.height)) best = m;
    }
    let a = best ? best.width / best.height : 16 / 9;
    if (this.mode === "fx") a = 4 / 3;
    if (this.mode === "clip") { const m = S.project.media[this.clipId]; if (m && m.width) a = m.width / m.height; }
    if (Math.abs(a - this.aspect) > 0.001) { this.aspect = a; this.fitStage(); }
  },

  // ---------- modes ----------
  duration() {
    if (this.mode === "fx") return this.fx.type === "effect" ? 3 : 4;
    if (this.mode === "clip") {
      const m = S.project.media[this.clipId];
      if (!m) return 0;
      return m.type === "image" ? settings().pictureDur : m.duration;
    }
    return movieLength();
  },
  loadClip(mediaId) {
    this.pause();
    this.mode = "clip"; this.clipId = mediaId; this.t = 0;
    this.updateAspect(); this.render(); this.update();
  },
  // Preview of a video effect or transition from its collection (on our sample pictures).
  loadFx(type, id) {
    this.pause();
    this.mode = "fx"; this.fx = { type, id }; this.clipId = null; this.t = 0;
    this.aspect = 4 / 3; this.fitStage(); this.render(); this.update();
  },
  showTimeline(t) {
    if (this.mode !== "timeline") { this.pause(); this.mode = "timeline"; this.clipId = null; this.fx = null; this.updateAspect(); }
    this.seek(t ?? this.t);
  },
  onProjectChanged() {
    this.updateAspect();
    for (const [id, a] of this.audios) if (!findItem("music", id)) { a.pause(); a.src = ""; this.audios.delete(id); }
    if (this.mode === "clip" && !S.project.media[this.clipId]) { this.mode = "timeline"; this.clipId = null; }
    this.t = clamp(this.t, 0, this.duration());
    this.render(); this.update();
  },

  // ---------- transport ----------
  play() {
    if (this.duration() <= 0) return;
    if (this.t >= this.duration() - 0.01) this.t = 0;
    this.playing = true; this.last = performance.now();
    this.render(); this.update();
  },
  pause() {
    if (!this.playing) return;
    this.playing = false;
    this.vids.forEach((v) => v.pause());
    for (const a of this.audios.values()) a.pause();
    this.clipAudio.pause();
    this.render(); this.update();
  },
  toggle() { this.playing ? this.pause() : this.play(); },
  stop() { this.pause(); this.seek(0); this.update("Stopped"); },
  seek(t) {
    this.t = clamp(t, 0, this.duration());
    this.render(); this.update();
  },
  step(dir) { this.pause(); this.seek(this.t + dir * FRAME); },
  back() {
    if (this.mode === "clip") return this.seek(0);
    const L = layout(); let target = 0;
    for (const x of L) if (x.start < this.t - 0.3) target = x.start;
    this.seek(target);
  },
  forward() {
    if (this.mode === "clip") return this.seek(this.duration());
    const x = layout().find((x) => x.start > this.t + 0.01);
    this.seek(x ? x.start : this.duration());
  },

  tick(now) {
    requestAnimationFrame(this.tick.bind(this));
    if (!this.playing) return;
    const dt = Math.min(0.25, (now - this.last) / 1000);
    this.last = now;
    // While a video is still loading, hold the clock so picture and sound stay together.
    const busy = this.vids.find((v) => v.classList.contains("show") && (v.seeking || v.readyState < 3));
    if (busy) { this.render(); return; }
    const c = this.clock;
    if (c && !c.v.paused) this.t = c.start + (c.v.currentTime - c.in) / c.speed;
    else this.t += dt;
    const D = this.duration();
    if (this.t >= D) { this.t = D; this.pause(); this.update("Stopped"); this.render(); return; }
    this.render(); this.update();
  },
  shownVideo() { return this.vids.find((v) => v.classList.contains("show")) || null; },

  // ---------- drawing ----------
  volumes() {
    const b = S.project.audioBalance ?? 0.5;
    return { clip: b <= 0.5 ? 1 : (1 - b) * 2, music: b >= 0.5 ? 1 : b * 2 };
  },

  // One picture of the monitor: which clip(s), at what time, and through which transition.
  layerOf(x, t) {
    const it = x.it, m = mediaOf(it), lt = t - x.start;
    const L = { it, lt, len: x.len, x, effects: it.effects };
    if (it.kind === "title") L.kind = "title";
    else if (m && m.type === "video") {
      if (m.playable || m.proxy) { const sp = itemSpeed(it); Object.assign(L, { kind: "video", m, src: fileUrl(m.proxy || m.path), time: it.in + lt * sp, speed: sp }); }
      else L.kind = "waiting";
    } else if (m && m.type === "image") Object.assign(L, { kind: "image", m, src: fileUrl(m.proxy || m.path) });
    else L.kind = "waiting";
    return L;
  },

  render() {
    if (!this.vids) return;
    const vol = this.volumes();
    this.clock = null;
    let layers = [], trans = null, p = 0, audioOnly = false, fxMode = false, next = null;
    if (this.mode === "fx") {
      fxMode = true;
      if (this.fx.type === "effect") layers = [{ kind: "sample", el: FxView.sample("scene"), effects: [this.fx.id], lt: this.t, len: 3 }];
      else {
        p = clamp((this.t - 1) / 2, 0, 1);
        const A = { kind: "sample", el: FxView.sample("A"), lt: this.t, len: 4 }, B = { kind: "sample", el: FxView.sample("B"), lt: this.t, len: 4 };
        layers = this.t < 1 ? [A] : this.t > 3 ? [B] : [A, B];
        if (layers.length === 2) trans = this.fx.id;
      }
    } else if (this.mode === "clip") {
      const m = S.project.media[this.clipId];
      if (m && m.type === "video") layers = [(m.playable || m.proxy) ? { kind: "video", m, src: fileUrl(m.proxy || m.path), time: this.t, speed: 1, lt: this.t, len: m.duration } : { kind: "waiting" }];
      else if (m && m.type === "image") layers = [{ kind: "image", m, src: fileUrl(m.proxy || m.path), lt: this.t, len: this.duration() }];
      else if (m && m.type === "audio") audioOnly = m;
    } else {
      const f = framesAt(this.t);
      if (f) {
        if (f.a) { layers.push(this.layerOf(f.a, this.t)); trans = f.trans; p = f.p; }
        layers.push(this.layerOf(f.b, this.t));
        const L = layout(), nx = L[f.b.i + 1];
        if (nx) next = this.layerOf(nx, nx.start);
      }
      fxMode = !!trans || layers.some((l) => l.effects && l.effects.length);
    }

    // Videos: each video layer gets its own <video>; the spare one loads the next clip.
    const want = layers.filter((l) => l.kind === "video");
    const used = new Set();
    for (const l of want) {
      let v = this.vids.find((e) => !used.has(e) && e.dataset.src === l.src && e.classList.contains("show")) ||
        this.vids.find((e) => !used.has(e) && e.dataset.src === l.src) ||
        this.vids.find((e) => !used.has(e) && !want.some((w) => w.src === e.dataset.src)) ||
        this.vids.find((e) => !used.has(e));
      if (!v) continue;
      used.add(v);
      if (v.dataset.src !== l.src) this.load(v, l.src);
      l.el = v;
    }
    this.vids.forEach((e) => { if (!used.has(e)) { e.classList.remove("show"); e.pause(); } });
    const solo = want.length === 1 && layers.length === 1;
    for (const l of want) {
      const v = l.el;
      v.classList.add("show");
      v.style.visibility = fxMode ? "hidden" : "";
      v.playbackRate = l.speed || 1;
      let level = this.mode === "clip" ? 1 : vol.clip * FX.audioGain(l.it, l.lt, l.len);
      if (trans) level *= l === layers[0] ? 1 - p : p;
      v.volume = clamp(level, 0, 1);
      const drift = Math.abs(v.currentTime - l.time);
      if (this.playing) {
        if (v.paused) { if (drift > 0.05) v.currentTime = l.time; v.play().catch(() => {}); }
        else if (drift > 0.35) v.currentTime = l.time;
        if (solo && !v.seeking && drift < 0.35) this.clock = { v, start: this.mode === "clip" ? 0 : l.x.start, in: this.mode === "clip" ? 0 : l.it.in, speed: l.speed || 1 };
      } else {
        if (!v.paused) v.pause();
        if (drift > 0.01 && !v.seeking) v.currentTime = l.time;
        else if (v.seeking) v._pending = l.time;
      }
    }
    if (next && next.kind === "video" && !want.length) this.preload(next.m, next.time, null);
    else if (next && next.kind === "video" && want.length === 1) this.preload(next.m, next.time, want[0].m);

    // Pictures
    for (const l of layers) if (l.kind === "image") l.el = FxView.image(l.src);
    const img = $("still"), c = $("card"), cv = $("fxCanvas");
    const one = layers[layers.length - 1];
    if (fxMode) {
      img.classList.remove("show"); c.style.display = "none";
      const st = $("stage"), H = Math.min(trans ? 270 : 360, Math.round(st.clientHeight * devicePixelRatio) || 270);
      const W = Math.max(2, Math.round(H * this.aspect));
      if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
      cv.style.display = "block";
      FxView.render(cv, layers, trans, p);
    } else {
      cv.style.display = "none";
      if (one && one.kind === "image") { if (img.dataset.src !== one.src) { img.src = one.src; img.dataset.src = one.src; } img.classList.add("show"); }
      else img.classList.remove("show");
      if (one && one.kind === "title") { c.style.display = "block"; c.style.background = one.it.bg || "#000"; this.drawText(c, one.it.text, one.it, one.lt, one.len); }
      else if (one && one.kind === "waiting") { c.style.display = "block"; c.style.background = "#000"; this.drawText(c, "Preparing preview…", { color: "#aaaaaa", size: 6, anim: "none", font: "Tahoma" }, 0, 1); }
      else c.style.display = "none";
    }

    // Audio-only clip
    $("audioIcon").style.display = audioOnly ? "grid" : "none";
    if (audioOnly) {
      const src = fileUrl(audioOnly.proxy || audioOnly.path);
      if (this.clipAudio.dataset.src !== src) { this.clipAudio.src = src; this.clipAudio.dataset.src = src; }
      this.syncAudio(this.clipAudio, this.t, 1);
    } else if (!this.clipAudio.paused) this.clipAudio.pause();

    // Title overlays
    const ov = $("overlay");
    ov.innerHTML = "";
    if (this.mode === "timeline") {
      for (const o of S.project.overlays) {
        if (this.t >= o.start && this.t < o.start + o.dur) {
          const box = el("div"); box.style.cssText = "position:absolute;inset:0";
          this.drawText(box, o.text, o, this.t - o.start, o.dur);
          ov.appendChild(box);
        }
      }
    }

    // A title being typed in the Titles pane.
    const tp = this.titlePreview;
    if (tp) {
      let t = 1, d = 2, anim = "none";
      if (tp.animStart) { t = (performance.now() - tp.animStart) / 1000; d = 3; anim = tp.anim; if (t < d) requestAnimationFrame(() => this.render()); else t = 1.5; }
      if (tp.card) { cv.style.display = "none"; c.style.display = "block"; c.style.background = tp.bg; this.drawText(c, tp.text, { ...tp, anim }, t, d); }
      else { const box = el("div"); box.style.cssText = "position:absolute;inset:0"; this.drawText(box, tp.text, { ...tp, anim }, t, d); ov.appendChild(box); }
    }

    // Music
    for (const mu of S.project.music) {
      const m = S.project.media[mu.mediaId]; if (!m) continue;
      let a = this.audios.get(mu.id);
      const src = fileUrl(m.proxy || m.path);
      if (!a) { a = new Audio(); this.audios.set(mu.id, a); }
      if (a.dataset.src !== src) { a.src = src; a.dataset.src = src; }
      const len = mu.out - mu.in;
      if (this.mode === "timeline" && this.t >= mu.start && this.t < mu.start + len) this.syncAudio(a, mu.in + this.t - mu.start, vol.music * FX.audioGain(mu, this.t - mu.start, len));
      else if (!a.paused) a.pause();
    }
  },

  syncAudio(a, time, volume) {
    a.volume = clamp(volume, 0, 1);
    if (this.playing) {
      if (a.paused) { a.currentTime = time; a.play().catch(() => {}); }
      else if (Math.abs(a.currentTime - time) > 0.3) a.currentTime = time;
    } else {
      if (!a.paused) a.pause();
      if (Math.abs(a.currentTime - time) > 0.05 && a.readyState > 0) a.currentTime = time;
    }
  },

  load(v, src) {
    v.dataset.src = src; v.src = src;
    v.onseeked = () => { if (v._pending !== undefined) { const p = v._pending; v._pending = undefined; if (Math.abs(v.currentTime - p) > 0.01) v.currentTime = p; } };
  },
  preload(m, time, currentMedia) {
    if (currentMedia === m) return;
    const src = fileUrl(m.proxy || m.path);
    const spare = this.vids.find((e) => !e.classList.contains("show"));
    if (!spare) return;
    if (spare.dataset.src !== src) { this.load(spare, src); spare.currentTime = time; }
    else if (spare.paused && Math.abs(spare.currentTime - time) > 0.05 && !spare.seeking) spare.currentTime = time;
  },

  // Same sizes and fades as the exported movie (see exporter.js).
  drawText(box, text, st, t, d) {
    box.innerHTML = "";
    const H = $("stage").clientHeight;
    const size = H * (st.size || 8) / 100, lh = size * 1.3;
    const lines = String(text).split("\n");
    const block = lines.length * lh;
    const pos = st.pos || "center";
    const top = pos === "top" ? H * 0.07 : pos === "bottom" ? H * 0.93 - block : (H - block) / 2;
    const div = el("div", "txt");
    div.style.cssText += `top:${top}px;font-size:${size}px;line-height:${lh}px;color:${st.color || "#fff"};font-family:"${st.font || "Arial"}";opacity:${textAlpha(st.anim, t, d)}`;
    div.textContent = text;
    box.appendChild(div);
  },

  // ---------- seek bar + labels ----------
  initSeek() {
    const seek = $("seek");
    const go = (e) => { const r = seek.getBoundingClientRect(); this.seek(clamp((e.clientX - r.left) / r.width, 0, 1) * this.duration()); };
    seek.addEventListener("mousedown", (e) => {
      const was = this.playing; this.pause(); go(e);
      const mv = (ev) => go(ev);
      const up = () => { removeEventListener("mousemove", mv); removeEventListener("mouseup", up); if (was) this.play(); };
      addEventListener("mousemove", mv); addEventListener("mouseup", up);
    });
  },
  update(stateText) {
    const D = this.duration();
    const f = D > 0 ? this.t / D : 0;
    $("seekThumb").style.left = (f * 100) + "%";
    $("seekFill").style.width = (f * 100) + "%";
    $("timeText").textContent = `${fmtTime(this.t)} / ${fmtTime(D)}`;
    $("playState").textContent = stateText || (this.playing ? "Playing" : (this.t > 0 ? "Paused" : "Stopped"));
    $("btnPlay").textContent = this.playing ? "❚❚" : "▶";
    $("btnPlay").title = this.playing ? "Pause (Ctrl+W)" : "Play (Ctrl+W)";
    let head;
    if (this.mode === "fx") head = (this.fx.type === "effect" ? "Video Effect: " + FX.EFFECT[this.fx.id].name : "Video Transition: " + FX.TRANSITION[this.fx.id].name);
    else if (this.mode === "clip") { const m = S.project.media[this.clipId]; head = "Clip: " + (m ? m.name : ""); }
    else { const x = itemAt(this.t); head = (S.view === "timeline" ? "Timeline" : "Storyboard") + (x ? ": " + itemName(x.it) : ""); }
    $("monHead").textContent = head;
    if (typeof drawPlayhead === "function") drawPlayhead();
  },

  // ---------- Take Picture ----------
  async takePicture() {
    const st = $("stage");
    const H = 720, W = Math.round(H * this.aspect / 2) * 2;
    const cv = document.createElement("canvas"); cv.width = W; cv.height = H;
    const g = cv.getContext("2d");
    g.fillStyle = "#000"; g.fillRect(0, 0, W, H);
    const fit = (w, h) => { const k = Math.min(W / w, H / h); return [(W - w * k) / 2, (H - h * k) / 2, w * k, h * k]; };
    const v = this.shownVideo(), img = $("still"), card = $("card"), fxc = $("fxCanvas");
    if (fxc.style.display === "block") g.drawImage(fxc, 0, 0, W, H);
    else if (v && v.videoWidth) g.drawImage(v, ...fit(v.videoWidth, v.videoHeight));
    else if (img.classList.contains("show") && img.naturalWidth) g.drawImage(img, ...fit(img.naturalWidth, img.naturalHeight));
    else if (card.style.display === "block") { g.fillStyle = card.style.background || "#000"; g.fillRect(0, 0, W, H); }
    const k = H / st.clientHeight;
    for (const t of st.querySelectorAll(".txt")) {
      const cs = getComputedStyle(t);
      g.globalAlpha = parseFloat(cs.opacity);
      g.fillStyle = cs.color; g.textAlign = "center"; g.textBaseline = "middle";
      g.font = `${parseFloat(cs.fontSize) * k}px ${cs.fontFamily}`;
      const lh = parseFloat(cs.lineHeight) * k, top = parseFloat(t.style.top) * k;
      t.textContent.split("\n").forEach((line, i) => {
        g.save(); g.fillStyle = "#000a"; g.fillText(line, W / 2 + lh * 0.05, top + lh * (i + 0.5) + lh * 0.05); g.restore();
        g.fillText(line, W / 2, top + lh * (i + 0.5));
      });
      g.globalAlpha = 1;
    }
    let name = "Picture";
    if (this.mode === "clip") name = S.project.media[this.clipId]?.name || name;
    else { const x = itemAt(this.t); if (x) name = itemName(x.it); }
    const out = await api.saveFrame(cv.toDataURL("image/png"), name.replace(/[\\/:*?"<>|]/g, "_"));
    if (out) setStatus("Saved picture: " + out);
  },
};

// Fade in/out matching the exporter.
function textAlpha(anim, t, d) {
  anim = anim || "fade";
  if (anim === "none") return 1;
  const f = Math.min(0.6, d / 3);
  let a = 1;
  if (anim !== "fadeout" && t < f) a = t / f;
  if (anim !== "fadein" && t > d - f) a = Math.min(a, (d - t) / f);
  return clamp(a, 0, 1);
}
