// Draws effects and transitions in the monitor, using the same math as the saved movie (fx.js).
// A "layer" is one picture at one moment:
//   { kind: "video"|"image"|"title"|"sample"|"waiting", el, it, lt (seconds into the clip), len }
const FxView = {
  imgs: new Map(),
  cache: {},
  ovCanvas: null,
  ovKey: "",
  thumbs: new Map(),

  image(src) {
    let im = this.imgs.get(src);
    if (!im) { im = new Image(); im.src = src; im.onload = () => Player.render(); this.imgs.set(src, im); if (this.imgs.size > 40) this.imgs.delete(this.imgs.keys().next().value); }
    return im;
  },

  // ---------- our own sample pictures (for the Effects/Transitions collections) ----------
  sample(which) {
    this._samples = this._samples || {};
    if (this._samples[which]) return this._samples[which];
    const c = document.createElement("canvas"); c.width = 320; c.height = 240;
    const g = c.getContext("2d");
    if (which === "scene") {
      let gr = g.createLinearGradient(0, 0, 0, 240); gr.addColorStop(0, "#2f6fd8"); gr.addColorStop(0.6, "#9fd0f5"); g.fillStyle = gr; g.fillRect(0, 0, 320, 240);
      g.fillStyle = "#ffe36a"; g.beginPath(); g.arc(250, 60, 26, 0, Math.PI * 2); g.fill();
      g.fillStyle = "#fff"; for (const [x, y] of [[60, 50], [90, 42], [120, 52]]) { g.beginPath(); g.arc(x, y, 16, 0, Math.PI * 2); g.fill(); }
      g.fillStyle = "#4d9a32"; g.beginPath(); g.ellipse(90, 250, 200, 90, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = "#357a22"; g.beginPath(); g.ellipse(290, 260, 170, 80, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = "#6b4423"; g.fillRect(212, 140, 12, 50);
      g.fillStyle = "#2c6e1c"; g.beginPath(); g.arc(218, 132, 30, 0, Math.PI * 2); g.fill();
      g.fillStyle = "#d24c3c"; g.fillRect(70, 150, 50, 36); g.fillStyle = "#8e2c22"; g.beginPath(); g.moveTo(64, 152); g.lineTo(95, 124); g.lineTo(126, 152); g.fill();
      g.fillStyle = "#ffe9a8"; g.fillRect(86, 164, 14, 22);
    } else {
      const A = which === "A";
      const gr = g.createLinearGradient(0, 0, 320, 240);
      gr.addColorStop(0, A ? "#3b78e7" : "#ff9a2e"); gr.addColorStop(1, A ? "#143f9c" : "#c4500e");
      g.fillStyle = gr; g.fillRect(0, 0, 320, 240);
      g.fillStyle = "rgba(255,255,255,0.18)"; for (let i = 0; i < 8; i++) g.fillRect(0, i * 30 + 14, 320, 3);
      g.fillStyle = "#fff"; g.font = "bold 150px Arial"; g.textAlign = "center"; g.textBaseline = "middle";
      g.shadowColor = "rgba(0,0,0,0.4)"; g.shadowOffsetX = 5; g.shadowOffsetY = 5; g.fillText(A ? "A" : "B", 160, 128);
    }
    return (this._samples[which] = c);
  },

  // ---------- one picture with its effects ----------
  srcSize(layer) {
    const e = layer.el;
    if (!e) return null;
    if (e.tagName === "VIDEO") return e.readyState >= 2 && e.videoWidth ? [e.videoWidth, e.videoHeight] : null;
    if (e.tagName === "IMG") return e.complete && e.naturalWidth ? [e.naturalWidth, e.naturalHeight] : null;
    return [e.width, e.height];
  },

  work(name, W, H) {
    const k = "w_" + name;
    let c = this[k];
    if (!c) { c = this[k] = document.createElement("canvas"); }
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    return c;
  },

  // Returns ImageData of the layer drawn at W x H with all its effects.
  layerData(layer, W, H, name) {
    const c = this.work(name, W, H), g = c.getContext("2d", { willReadFrequently: true });
    const it = layer.it || {}, P = FX.plan(layer.effects || it.effects), lt = layer.lt, len = layer.len || 1;
    const k = H / 480, frame = Math.round(lt * FX.FPS);
    g.setTransform(1, 0, 0, 1, 0, 0); g.filter = "none"; g.globalAlpha = 1;
    g.fillStyle = "#000"; g.fillRect(0, 0, W, H);
    if (layer.kind === "title") this.drawTitle(g, W, H, it, lt, len);
    else if (layer.kind === "waiting") this.drawTitle(g, W, H, { text: "Preparing preview…", color: "#aaaaaa", size: 6, anim: "none", font: "Tahoma", bg: "#000" }, 0, 1);
    else {
      const sz = this.srcSize(layer);
      if (sz) {
        const [sw, sh] = sz, rot = P.rotate % 180 !== 0;
        const rw = rot ? sh : sw, rh = rot ? sw : sh;
        const fit = Math.min(W / rw, H / rh), dw = sw * fit, dh = sh * fit;
        const filters = [];
        if (P.smudge) filters.push(`blur(${(3 * k).toFixed(2)}px)`, "contrast(1.35)", "saturate(1.25)", "brightness(0.96)");
        if (P.watercolor) filters.push(`blur(${(2 * k).toFixed(2)}px)`, "saturate(1.2)", "brightness(1.04)");
        if (P.blur) filters.push(`blur(${(P.blur * k).toFixed(2)}px)`);
        g.filter = filters.length ? filters.join(" ") : "none";
        let z = FX.easeZoom(P.ease, lt, len), dx = 0, dy = 0;
        if (P.film && P.film.shake) {
          const a = P.film.shake * 0.03; z *= 1 / (1 - 2 * a);
          dx = -W * a * Math.sin(frame * 12.9898); dy = -H * a * Math.sin(frame * 7.233);
        }
        g.translate(W / 2 + dx, H / 2 + dy); g.scale(z, z);
        g.scale(P.mirrorH ? -1 : 1, P.mirrorV ? -1 : 1);
        g.rotate(P.rotate * Math.PI / 180);
        if (P.pixelate) {
          const b = Math.max(1, FX.pixelSize(lt, len, H));
          const sm = this.work("pix", Math.max(1, Math.round(dw / b)), Math.max(1, Math.round(dh / b)));
          const sg = sm.getContext("2d"); sg.drawImage(layer.el, 0, 0, sm.width, sm.height);
          g.imageSmoothingEnabled = false; g.drawImage(sm, -dw / 2, -dh / 2, dw, dh); g.imageSmoothingEnabled = true;
        } else g.drawImage(layer.el, -dw / 2, -dh / 2, dw, dh);
        g.setTransform(1, 0, 0, 1, 0, 0); g.filter = "none";
      }
    }
    // Colors, posterize, threshold — pixel by pixel like the exporter.
    let M = P.matrix;
    if (P.hue) M = FX.mul(FX.hueM(360 * FX.clamp(lt / len, 0, 1)), M || FX.identity());
    if (M || P.levels || P.threshold) {
      const d = g.getImageData(0, 0, W, H), a = d.data;
      const L = P.levels, step = L ? 255 / (L - 1) : 0;
      for (let i = 0; i < a.length; i += 4) {
        let r = a[i], gg = a[i + 1], b = a[i + 2];
        if (M) { const r2 = M[0] * r + M[1] * gg + M[2] * b, g2 = M[3] * r + M[4] * gg + M[5] * b, b2 = M[6] * r + M[7] * gg + M[8] * b; r = r2; gg = g2; b = b2; }
        if (P.threshold) { const y = 0.299 * r + 0.587 * gg + 0.114 * b; r = gg = b = y >= 128 ? 255 : 0; }
        else if (L) { r = Math.floor(Math.min(255, Math.max(0, r)) * L / 256) * step; gg = Math.floor(Math.min(255, Math.max(0, gg)) * L / 256) * step; b = Math.floor(Math.min(255, Math.max(0, b)) * L / 256) * step; }
        a[i] = r; a[i + 1] = gg; a[i + 2] = b;
      }
      g.putImageData(d, 0, 0);
    }
    // Film Age / Film Grain frames, then the fades.
    for (const kind of [P.film && P.film.id, P.grain && "grain"].filter(Boolean)) {
      const oc = this.work("ov", 480, 270), og = oc.getContext("2d");
      const key = kind + ":" + (frame % FX.OVERLAY_LOOP);
      if (this.ovKey !== key) { og.putImageData(new ImageData(FX.overlayFrame(kind, frame, 480, 270), 480, 270), 0, 0); this.ovKey = key; }
      g.drawImage(oc, 0, 0, W, H);
    }
    for (const f of P.fades) {
      const al = FX.fadeAlpha(f, lt, len);
      if (al > 0) { g.globalAlpha = al; g.fillStyle = f.color ? "#fff" : "#000"; g.fillRect(0, 0, W, H); g.globalAlpha = 1; }
    }
    return g.getImageData(0, 0, W, H);
  },

  drawTitle(g, W, H, st, t, d) {
    g.fillStyle = st.bg || "#000"; g.fillRect(0, 0, W, H);
    const size = H * (st.size || 8) / 100, lh = size * 1.3;
    const lines = String(st.text || "").split("\n"), block = lines.length * lh;
    const pos = st.pos || "center";
    const top = pos === "top" ? H * 0.07 : pos === "bottom" ? H * 0.93 - block : (H - block) / 2;
    g.save();
    g.globalAlpha = textAlpha(st.anim, t, d);
    g.font = `${size}px "${st.font || "Arial"}"`; g.textAlign = "center"; g.textBaseline = "middle";
    const sh = Math.max(1, size / 18);
    lines.forEach((line, i) => {
      const y = top + lh * (i + 0.5);
      g.fillStyle = "rgba(0,0,0,0.67)"; g.fillText(line, W / 2 + sh, y + sh);
      g.fillStyle = st.color || "#fff"; g.fillText(line, W / 2, y);
    });
    g.restore();
  },

  // ---------- the whole monitor picture ----------
  // layers: one picture, or two with a transition between them (p = 0..1).
  render(canvas, layers, trans, p) {
    const W = canvas.width, H = canvas.height, g = canvas.getContext("2d");
    try {
      if (layers.length === 2 && trans) {
        const A = this.layerData(layers[0], W, H, "A"), B = this.layerData(layers[1], W, H, "B");
        if (!this.outData || this.outData.width !== W || this.outData.height !== H) this.outData = new ImageData(W, H);
        this.cache[trans] = this.cache[trans] || {};
        FX.renderTransition(trans, p, A.data, B.data, this.outData.data, W, H, this.cache[trans]);
        g.putImageData(this.outData, 0, 0);
      } else if (layers.length) {
        g.putImageData(this.layerData(layers[layers.length - 1], W, H, "B"), 0, 0);
      } else { g.fillStyle = "#000"; g.fillRect(0, 0, W, H); }
    } catch (e) {
      // A picture we may not read (shouldn't happen with local files) — show it plainly.
      if (!this.warned) { console.warn("Effects preview: " + e.message); this.warned = true; }
    }
  },

  // ---------- pictures for the Effects / Transitions collections ----------
  effectThumb(id) {
    const key = "e:" + id;
    if (this.thumbs.has(key)) return this.thumbs.get(key);
    const c = document.createElement("canvas"); c.width = 160; c.height = 120;
    this.render(c, [{ kind: "sample", el: this.sample("scene"), effects: [id], lt: 2.1, len: 3 }], null, 0);
    const url = c.toDataURL("image/png"); this.thumbs.set(key, url); return url;
  },
  transitionThumb(id) {
    const key = "t:" + id;
    if (this.thumbs.has(key)) return this.thumbs.get(key);
    const c = document.createElement("canvas"); c.width = 160; c.height = 120;
    const p = FX.TRANSITION[id].kind === "s3d" || FX.TRANSITION[id].kind === "shatter" ? 0.35 : 0.5;
    this.render(c, [{ kind: "sample", el: this.sample("A"), lt: 0, len: 3 }, { kind: "sample", el: this.sample("B"), lt: 0, len: 3 }], id, p);
    const url = c.toDataURL("image/png"); this.thumbs.set(key, url); return url;
  },
};
