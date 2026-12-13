// Video effects and transitions, shared by the preview (renderer) and the exporter (Node).
// Transitions are drawn by one JavaScript compositor in both places, so the preview
// and the saved movie match. Settings follow the classic editor's published values
// where they are known (edge softness, grid sizes, film-age amounts, blur size...).
(function (root) {
  "use strict";
  const FPS = 30;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const frac = (v) => v - Math.floor(v);
  const hash = (n) => frac(Math.sin(n * 12.9898 + 78.233) * 43758.5453);
  function rng(seed) { let s = (seed * 2654435761) >>> 0 || 1; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }

  // ======================= Effects (28) =======================
  const EFFECTS = [
    ["blur", "Blur"], ["bright_down", "Brightness, Decrease"], ["bright_up", "Brightness, Increase"],
    ["ease_in", "Ease In"], ["ease_out", "Ease Out"],
    ["fadein_black", "Fade In, From Black"], ["fadein_white", "Fade In, From White"],
    ["fadeout_black", "Fade Out, To Black"], ["fadeout_white", "Fade Out, To White"],
    ["film_old", "Film Age, Old"], ["film_older", "Film Age, Older"], ["film_oldest", "Film Age, Oldest"],
    ["grain", "Film Grain"], ["grayscale", "Grayscale"], ["hue", "Hue, Cycles Entire Color Spectrum"],
    ["mirror_h", "Mirror, Horizontal"], ["mirror_v", "Mirror, Vertical"],
    ["pixelate", "Pixelate"], ["posterize", "Posterize"],
    ["rot90", "Rotate 90"], ["rot180", "Rotate 180"], ["rot270", "Rotate 270"],
    ["sepia", "Sepia Tone"], ["slow", "Slow Down, Half"], ["smudge", "Smudge Stick"],
    ["fast", "Speed Up, Double"], ["threshold", "Threshold"], ["watercolor", "Watercolor"],
  ].map(([id, name]) => ({ id, name }));
  const EFFECT = Object.fromEntries(EFFECTS.map((e) => [e.id, e]));

  // Film Age settings from the classic editor (noise, splotches, lines, lint, posterize, shake, blur).
  const FILM = {
    film_old:    { noise: 0.25, splotch: 0.05, lines: 0.10, lint: 0.05, levels: 128, shake: 0.00, blur: 3, sepia: 0.35 },
    film_older:  { noise: 0.40, splotch: 0.10, lines: 0.20, lint: 0.15, levels: 7,   shake: 0.05, blur: 5, sepia: 0.60 },
    film_oldest: { noise: 1.00, splotch: 0.20, lines: 0.30, lint: 0.40, levels: 5,   shake: 0.20, blur: 7, sepia: 0.85 },
  };

  function speedOf(effects) {
    let s = 1;
    for (const e of effects || []) { if (e === "fast") s *= 2; if (e === "slow") s *= 0.5; }
    return s;
  }

  // One plan, read by both the preview and the exporter. Sizes are given for a
  // 480-line picture and scaled to the real height.
  function plan(effects) {
    const P = { rotate: 0, mirrorH: false, mirrorV: false, ease: null, matrix: null, hue: false, blur: 0,
      levels: 0, threshold: false, pixelate: false, smudge: false, film: null, grain: false, fades: [], speed: speedOf(effects) };
    let M = identity();
    for (const id of effects || []) {
      switch (id) {
        case "rot90": P.rotate = (P.rotate + 90) % 360; break;
        case "rot180": P.rotate = (P.rotate + 180) % 360; break;
        case "rot270": P.rotate = (P.rotate + 270) % 360; break;
        case "mirror_h": P.mirrorH = !P.mirrorH; break;
        case "mirror_v": P.mirrorV = !P.mirrorV; break;
        case "ease_in": P.ease = "in"; break;
        case "ease_out": P.ease = "out"; break;
        case "bright_up": M = mul(scaleM(1.25), M); break;
        case "bright_down": M = mul(scaleM(0.75), M); break;
        case "grayscale": M = mul(grayM(1), M); break;
        case "sepia": M = mul(sepiaM(1), M); break;
        case "hue": P.hue = true; break;
        case "blur": P.blur = Math.hypot(P.blur, 7 / 3); break;   // twice = stronger
        case "posterize": P.levels = P.levels ? Math.min(P.levels, 5) : 5; break;
        case "threshold": P.threshold = true; break;
        case "pixelate": P.pixelate = true; break;
        case "smudge": P.smudge = true; break;
        case "watercolor": P.watercolor = true; break;
        case "grain": P.grain = true; break;
        case "fadein_black": P.fades.push({ dir: "in", color: 0 }); break;
        case "fadein_white": P.fades.push({ dir: "in", color: 255 }); break;
        case "fadeout_black": P.fades.push({ dir: "out", color: 0 }); break;
        case "fadeout_white": P.fades.push({ dir: "out", color: 255 }); break;
        case "film_old": case "film_older": case "film_oldest": {
          const f = FILM[id];
          if (!P.film || f.noise > P.film.noise) P.film = { id, ...f };
          M = mul(sepiaM(f.sepia), M);
          P.blur = Math.hypot(P.blur, f.blur / 3);
          break;
        }
      }
    }
    if (P.watercolor) { M = mul(saturateM(1.35), M); P.blur = Math.max(P.blur, 1.2); P.levels = P.levels ? Math.min(P.levels, 10) : 10; }
    if (!isIdentity(M)) P.matrix = M;
    return P;
  }

  // ---- 3x3 color matrices (rows: r, g, b) — the same math as CSS filter functions ----
  function identity() { return [1, 0, 0, 0, 1, 0, 0, 0, 1]; }
  function isIdentity(m) { return m.every((v, i) => Math.abs(v - identity()[i]) < 1e-6); }
  function mul(a, b) { const r = []; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) r.push(a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j]); return r; }
  function scaleM(k) { return [k, 0, 0, 0, k, 0, 0, 0, k]; }
  function grayM(s) { const t = 1 - s; return [0.2126 + 0.7874 * t, 0.7152 - 0.7152 * t, 0.0722 - 0.0722 * t, 0.2126 - 0.2126 * t, 0.7152 + 0.2848 * t, 0.0722 - 0.0722 * t, 0.2126 - 0.2126 * t, 0.7152 - 0.7152 * t, 0.0722 + 0.9278 * t]; }
  function sepiaM(s) { const t = 1 - s; return [0.393 + 0.607 * t, 0.769 - 0.769 * t, 0.189 - 0.189 * t, 0.349 - 0.349 * t, 0.686 + 0.314 * t, 0.168 - 0.168 * t, 0.272 - 0.272 * t, 0.534 - 0.534 * t, 0.131 + 0.869 * t]; }
  function saturateM(s) { return [0.213 + 0.787 * s, 0.715 - 0.715 * s, 0.072 - 0.072 * s, 0.213 - 0.213 * s, 0.715 + 0.285 * s, 0.072 - 0.072 * s, 0.213 - 0.213 * s, 0.715 - 0.715 * s, 0.072 + 0.928 * s]; }
  function hueM(deg) {
    const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
    return [0.213 + c * 0.787 - s * 0.213, 0.715 - c * 0.715 - s * 0.715, 0.072 - c * 0.072 + s * 0.928,
      0.213 - c * 0.213 + s * 0.143, 0.715 + c * 0.285 + s * 0.140, 0.072 - c * 0.072 - s * 0.283,
      0.213 - c * 0.213 - s * 0.787, 0.715 - c * 0.715 + s * 0.715, 0.072 + c * 0.928 + s * 0.072];
  }

  // Time-based values (t = seconds into the clip, d = clip length).
  const easeZoom = (ease, t, d) => (ease === "in" ? 1 + 0.3 * clamp(t / d, 0, 1) : ease === "out" ? 1.3 - 0.3 * clamp(t / d, 0, 1) : 1);
  const pixelSize = (t, d, H) => (1 + 39 * clamp(t / d, 0, 1)) * H / 480;          // Pixelate grows 1 → 40
  const fadeAlpha = (f, t, d) => (f.dir === "in" ? 1 - clamp(t / d, 0, 1) : clamp(t / d, 0, 1)); // spans the whole clip
  function shake(film, n) {
    if (!film || !film.shake) return [0, 0];
    const a = film.shake * 0.03;
    return [(hash(n * 1.7 + 3) * 2 - 1) * a, (hash(n * 2.3 + 11) * 2 - 1) * a];
  }

  // Film Age / Film Grain overlay frame (RGBA, w x h). The same frames are used in the
  // preview and (looped every 2 seconds) in the saved movie.
  const OVERLAY_LOOP = 60;
  function overlayFrame(kind, n, w, h) {
    n = ((n % OVERLAY_LOOP) + OVERLAY_LOOP) % OVERLAY_LOOP;
    const buf = new Uint8ClampedArray(w * h * 4);
    const put = (x, y, v, a) => {
      x |= 0; y |= 0; if (x < 0 || y < 0 || x >= w || y >= h) return;
      const i = (y * w + x) * 4; buf[i] = buf[i + 1] = buf[i + 2] = v; buf[i + 3] = Math.max(buf[i + 3], a);
    };
    if (kind === "grain") {
      const r = rng(n + 7);
      for (let i = 0; i < w * h; i++) { const v = r() * 255; buf[i * 4] = buf[i * 4 + 1] = buf[i * 4 + 2] = v; buf[i * 4 + 3] = 46; }
      return buf;
    }
    const f = FILM[kind];
    const k = h / 270;
    const r = rng(n * 31 + 1);
    // Dust specks
    const specks = Math.round(f.noise * w * h * 0.0025);
    for (let i = 0; i < specks; i++) { const x = r() * w, y = r() * h, v = r() < 0.6 ? 20 : 235; put(x, y, v, 200); if (r() < 0.3) put(x + 1, y, v, 160); }
    // Splotches
    const blobs = Math.floor(f.splotch * 6 + r());
    for (let b = 0; b < blobs; b++) {
      const cx = r() * w, cy = r() * h, rad = (1.5 + r() * 4) * k, v = r() < 0.7 ? 30 : 220;
      for (let y = -rad; y <= rad; y++) for (let x = -rad; x <= rad; x++) if (x * x + y * y <= rad * rad) put(cx + x, cy + y, v, 150);
    }
    // Vertical scratch lines (each stays a few frames)
    const r2 = rng(Math.floor(n / 4) * 17 + 5);
    const lines = Math.round(f.lines * 10 * (0.5 + r2()));
    for (let l = 0; l < lines; l++) {
      const x = r2() * w + (r() - 0.5) * 1.5, v = r2() < 0.5 ? 25 : 225, y0 = r2() * h * 0.3, y1 = h - r2() * h * 0.3;
      for (let y = y0; y < y1; y++) put(x, y, v, 120);
    }
    // Lint (curly hairs, stay a few frames)
    const r3 = rng(Math.floor(n / 6) * 13 + 9);
    const hairs = Math.floor(f.lint * 4 + r3());
    for (let l = 0; l < hairs; l++) {
      let x = r3() * w, y = r3() * h, ang = r3() * Math.PI * 2;
      const len = (15 + r3() * 30) * k;
      for (let s = 0; s < len; s++) { ang += (r3() - 0.5) * 0.5; x += Math.cos(ang); y += Math.sin(ang); put(x, y, 15, 210); }
    }
    // Flicker
    const fl = Math.round(hash(n * 0.91 + 4) * f.noise * 34);
    if (fl) for (let i = 3; i < buf.length; i += 4) if (!buf[i]) { buf[i - 3] = buf[i - 2] = buf[i - 1] = hash(n) < 0.5 ? 0 : 255; buf[i] = fl; }
    return buf;
  }

  // ======================= Transitions (60) =======================
  // kind: mask (a shape grows/moves; soft = edge width), fade, pixelate, s3d (picture A moves away),
  // shatter (A breaks into pieces), curl (page curl).
  const T = (id, name, kind, o = {}) => ({ id, name, kind, ...o });
  const TRANSITIONS = [
    T("bars", "Bars", "mask", { noise: "rows" }),
    T("bowtie_h", "Bow Tie, Horizontal", "mask", { soft: 0.1 }),
    T("bowtie_v", "Bow Tie, Vertical", "mask", { soft: 0.1 }),
    T("checker", "Checkerboard, Across", "mask", { soft: 0 }),
    T("circle", "Circle", "mask", { soft: 0.1 }),
    T("circles", "Circles", "mask", { soft: 0.1 }),
    T("diag_box", "Diagonal, Box Out", "mask", { soft: 0.1 }),
    T("diag_cross", "Diagonal, Cross Out", "mask", { soft: 0.1 }),
    T("diag_down", "Diagonal, Down Right", "mask", { soft: 0.4 }),
    T("diamond", "Diamond", "mask", { soft: 0 }),
    T("dissolve", "Dissolve", "mask", { noise: "pixels" }),
    T("eye", "Eye", "mask", { soft: 0.1 }),
    T("fade", "Fade", "fade"),
    T("fan_in", "Fan, In", "mask", { soft: 0.1 }),
    T("fan_out", "Fan, Out", "mask", { soft: 0.1 }),
    T("fan_up", "Fan, Up", "mask", { soft: 0.1 }),
    T("vee_down", "Filled V, Down", "mask", { soft: 0.1 }),
    T("vee_left", "Filled V, Left", "mask", { soft: 0.1 }),
    T("vee_right", "Filled V, Right", "mask", { soft: 0.1 }),
    T("vee_up", "Filled V, Up", "mask", { soft: 0.1 }),
    T("flip", "Flip", "s3d"),
    T("heart", "Heart", "mask", { soft: 0.1 }),
    T("inset_dl", "Inset, Down Left", "mask", { soft: 0 }),
    T("inset_dr", "Inset, Down Right", "mask", { soft: 0 }),
    T("inset_ul", "Inset, Up Left", "mask", { soft: 0 }),
    T("inset_ur", "Inset, Up Right", "mask", { soft: 0 }),
    T("iris", "Iris", "mask", { soft: 0 }),
    T("keyhole", "Keyhole", "mask", { soft: 0.1 }),
    T("curl_ul", "Page Curl, Up Left", "curl", { corner: "lowerright" }),
    T("curl_ur", "Page Curl, Up Right", "curl", { corner: "lowerleft" }),
    T("pixelate", "Pixelate", "pixelate", { max: 50 }),
    T("rectangle", "Rectangle", "mask", { soft: 0 }),
    T("reveal_down", "Reveal, Down", "mask", { soft: 0 }),
    T("reveal_right", "Reveal, Right", "mask", { soft: 0 }),
    T("roll", "Roll", "s3d"),
    T("shatter_in", "Shatter, In", "shatter", { pieces: 600 }),
    T("shatter_right", "Shatter, Right", "shatter", { pieces: 200 }),
    T("shatter_ul", "Shatter, Up Left", "shatter", { pieces: 64 }),
    T("shatter_ur", "Shatter, Up Right", "shatter", { pieces: 700 }),
    T("shrink_in", "Shrink, In", "s3d"),
    T("slide", "Slide", "s3d"),
    T("slide_up", "Slide, Up Center", "s3d"),
    T("spin", "Spin", "s3d"),
    T("split_h", "Split, Horizontal", "mask", { soft: 0 }),
    T("split_v", "Split, Vertical", "mask", { soft: 0 }),
    T("star", "Star, 5 Points", "mask", { soft: 0.1 }),
    T("stars", "Stars, 5 Points", "mask", { soft: 0.1 }),
    T("sweep_in", "Sweep, In", "mask", { soft: 0.1 }),
    T("sweep_out", "Sweep, Out", "mask", { soft: 0.1 }),
    T("sweep_up", "Sweep, Up", "mask", { soft: 0.1 }),
    T("wheel", "Wheel, 4 Spokes", "mask", { soft: 0.05 }),
    T("whirlwind", "Whirlwind", "shatter", { pieces: 200 }),
    T("wipe_nd", "Wipe, Narrow Down", "mask", { soft: 0.2 }),
    T("wipe_nr", "Wipe, Narrow Right", "mask", { soft: 0.2 }),
    T("wipe_md", "Wipe, Normal Down", "mask", { soft: 0.4 }),
    T("wipe_mr", "Wipe, Normal Right", "mask", { soft: 0.4 }),
    T("wipe_wd", "Wipe, Wide Down", "mask", { soft: 0.6 }),
    T("wipe_wr", "Wipe, Wide Right", "mask", { soft: 0.6 }),
    T("zigzag_h", "Zig Zag, Horizontal", "mask", { soft: 0.1 }),
    T("zigzag_v", "Zig Zag, Vertical", "mask", { soft: 0.1 }),
  ];
  const TRANSITION = Object.fromEntries(TRANSITIONS.map((t) => [t.id, t]));
  const DEFAULT_TRANSITION_DUR = 1.25;

  // ---- Shapes for the mask transitions ----
  // D(X, Y): X, Y are measured in picture heights from the center (X spans ±a/2, Y ±0.5).
  // Where D is smallest the new picture (B) appears first.
  const tri = (t) => Math.abs(2 * frac(t) - 1);

  // Radius of a star-shaped outline in a given direction (looked up from a table).
  function radialTable(inside, maxR) {
    const N = 2048, tab = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const th = (i / N) * Math.PI * 2, c = Math.cos(th), s = Math.sin(th);
      let r = maxR;
      while (r > 0 && !inside(r * c, r * s)) r -= maxR / 400;
      tab[i] = Math.max(r, 1e-3);
    }
    return (x, y) => { const th = Math.atan2(y, x); const i = Math.round(((th < 0 ? th + 2 * Math.PI : th) / (2 * Math.PI)) * N) % N; return Math.hypot(x, y) / tab[i]; };
  }
  function starInside(x, y) {          // 5-point star, point up, outer radius 1
    const r = Math.hypot(x, y); if (r > 1) return false;
    const a = Math.PI / 5, inner = 0.382;
    let th = Math.atan2(x, -y);        // 0 = straight up
    th = ((th % (2 * a)) + 2 * a) % (2 * a); if (th > a) th = 2 * a - th;
    // boundary between outer point (1, 0) and inner point (inner, a)
    const px = inner * Math.cos(a), py = inner * Math.sin(a);
    const c = Math.cos(th), s = Math.sin(th);
    const t = (px * 0 - py * 1) / ((px - 1) * s - py * c) * -1;
    return r <= Math.abs(t === Infinity ? 1 : t);
  }
  const heartInside = (x, y) => { const X = x * 1.25, Y = -y * 1.25 + 0.25; const q = X * X + Y * Y - 1; return q * q * q - X * X * Y * Y * Y <= 0; };
  const keyholeInside = (x, y) => { if (Math.hypot(x, y + 0.25) <= 0.4) return true; if (y < 0 || y > 0.85) return false; return Math.abs(x) <= 0.13 + 0.25 * (y / 0.85); };
  let starD, heartD, keyholeD;
  const shapes = () => {
    if (!starD) { starD = radialTable(starInside, 1.1); heartD = radialTable(heartInside, 1.6); keyholeD = radialTable(keyholeInside, 1.2); }
  };

  function shapeD(id, a) {
    shapes();
    const ah = a / 2;
    switch (id) {
      case "bowtie_h": return (X, Y) => (ah - Math.abs(X)) + Math.abs(Y);
      case "bowtie_v": return (X, Y) => (0.5 - Math.abs(Y)) + Math.abs(X) / a;
      case "checker": return (X, Y, x, y) => { const cols = 10, rows = 6; const col = Math.floor(x * cols), row = Math.floor(y * rows); return frac(x * cols) * 0.5 + ((col + row) % 2) * 0.5; };
      case "circle": return (X, Y) => Math.hypot(X, Y);
      case "circles": return (X, Y, x, y) => { const c = a / 8; const lx = frac((X + ah) / c) - 0.5, ly = frac((Y + 0.5) / c) - 0.5; return Math.hypot(lx, ly); };
      case "diag_box": { const R = (ah + 0.5) / 2; return (X, Y) => Math.abs(Math.abs(X) + Math.abs(Y) - R); }
      case "diag_cross": { const L = Math.hypot(a, 1); return (X, Y) => Math.min(Math.abs(X - Y * a), Math.abs(X + Y * a)) / L; }
      case "diag_down": return (X, Y) => X + Y;
      case "diamond": return (X, Y) => Math.abs(X) + Math.abs(Y);
      case "eye": return (X, Y) => Math.abs(Y) + 0.9 * X * X;
      case "fan_in": return (X, Y) => { const t = Math.atan2(Math.abs(X), Y + 0.5), b = Math.atan2(Math.abs(X), 0.5 - Y); return Math.PI / 2 - Math.max(t, b); };
      case "fan_out": return (X, Y) => Math.atan2(Math.abs(Y), Math.abs(X));
      case "fan_up": return (X, Y) => Math.atan2(Math.abs(X), Y + 0.5);
      case "vee_down": return (X, Y) => Y + 0.5 * Math.abs(X) / a;
      case "vee_up": return (X, Y) => -Y + 0.5 * Math.abs(X) / a;
      case "vee_left": return (X, Y) => -X + 0.5 * Math.abs(Y) * a;
      case "vee_right": return (X, Y) => X + 0.5 * Math.abs(Y) * a;
      case "heart": return (X, Y) => heartD(X, Y);
      case "inset_dl": return (X, Y) => Math.max((ah - X) / a, Y + 0.5);
      case "inset_dr": return (X, Y) => Math.max((X + ah) / a, Y + 0.5);
      case "inset_ul": return (X, Y) => Math.max((ah - X) / a, 0.5 - Y);
      case "inset_ur": return (X, Y) => Math.max((X + ah) / a, 0.5 - Y);
      case "iris": return (X, Y) => Math.min(Math.abs(X) / a, Math.abs(Y));
      case "keyhole": return (X, Y) => keyholeD(X, Y + 0.05);
      case "rectangle": return (X, Y) => Math.max(Math.abs(X) / ah, Math.abs(Y) / 0.5);
      case "reveal_down": case "wipe_nd": case "wipe_md": case "wipe_wd": return (X, Y) => Y;
      case "reveal_right": case "wipe_nr": case "wipe_mr": case "wipe_wr": return (X) => X / a;
      case "split_h": return (X, Y) => Math.abs(Y);
      case "split_v": return (X) => Math.abs(X) / a;
      case "star": return (X, Y) => starD(X, Y + 0.04);
      case "stars": return (X, Y, x, y) => { const cols = 5, rows = 3; const lx = (frac(x * cols) - 0.5) / rows * cols / a, ly = frac(y * rows) - 0.5; return starD(lx * a / cols * rows, ly + 0.04); };
      case "sweep_in": return (X, Y) => Math.min(Math.atan2(Y + 0.5, X + ah), Math.atan2(0.5 - Y, ah - X));
      case "sweep_out": return (X, Y) => Math.min(Math.atan2(X + ah, -Y), Math.atan2(ah - X, Y));
      case "sweep_up": return (X, Y) => Math.min(Math.atan2(0.5 - Y, X + ah), Math.atan2(0.5 - Y, ah - X));
      case "wheel": return (X, Y) => { const t = Math.atan2(Y, X) + Math.PI; return t % (Math.PI / 2); };
      case "zigzag_h": return (X, Y, x) => Math.abs(Y) + 0.1 * tri(x * 9);
      case "zigzag_v": return (X, Y, x, y) => Math.abs(X) / a + 0.1 * tri(y * 9);
    }
    return (X) => X;
  }

  // Precomputed "when does each pixel switch" map for a mask transition.
  function maskMap(t, W, H) {
    const D = new Float32Array(W * H);
    if (t.noise === "pixels") { const b = Math.max(1, Math.round(H / 540)); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) D[y * W + x] = hash(Math.floor(x / b) * 0.137 + Math.floor(y / b) * 91.7); return { D, min: 0, max: 1, band: 1e-4 }; }
    if (t.noise === "rows") { const b = Math.max(1, Math.round(H / 270)); for (let y = 0; y < H; y++) { const v = hash(Math.floor(y / b) * 3.71 + 0.5); for (let x = 0; x < W; x++) D[y * W + x] = v; } return { D, min: 0, max: 1, band: 1e-4 }; }
    const a = W / H, f = shapeD(t.id, a);
    let mn = Infinity, mx = -Infinity;
    for (let y = 0; y < H; y++) {
      const yy = (y + 0.5) / H, Y = yy - 0.5;
      for (let x = 0; x < W; x++) {
        const xx = (x + 0.5) / W, v = f((xx - 0.5) * a, Y, xx, yy);
        D[y * W + x] = v; if (v < mn) mn = v; if (v > mx) mx = v;
      }
    }
    const range = mx - mn || 1;
    const band = t.soft ? t.soft * range : range * 1.5 / Math.max(W, H);
    return { D, min: mn, max: mx, band };
  }

  // ---- Moving-picture transitions (picture A moves away, B is underneath) ----
  // Returns transforms in pixels: { cx, cy } = where A's center goes, s = scale, sx = extra x scale, rot = radians clockwise.
  function s3d(id, p, W, H) {
    const A = { cx: W / 2, cy: H / 2, s: 1, sx: 1, rot: 0, alpha: 1 };
    switch (id) {
      case "flip": {
        const c = Math.cos(Math.PI * p);
        if (p < 0.5) return { bg: "black", A: { ...A, sx: c } };
        return { bg: "black", A: null, B: { cx: W / 2, cy: H / 2, s: 1, sx: -c, rot: 0, alpha: 1 } };
      }
      case "roll": {                       // A turns about its lower-right corner and falls away
        const th = p * Math.PI / 2, dx = -W / 2, dy = -H / 2;
        return { bg: "B", A: { ...A, cx: W + dx * Math.cos(th) - dy * Math.sin(th), cy: H + dx * Math.sin(th) + dy * Math.cos(th), rot: th } };
      }
      case "shrink_in": return { bg: "B", A: { ...A, s: 1 - p, alpha: p < 0.5 ? 1 : 1 - (p - 0.5) / 0.5 } };
      case "slide": return { bg: "B", A: { ...A, cy: H / 2 - p * H } };
      case "slide_up": return { bg: "B", A: { ...A, s: 1 - 0.5 * p, cy: H / 2 - 0.75 * p * H } };
      case "spin": return { bg: "B", A: { ...A, s: 1 - p, rot: -2 * Math.PI * p, alpha: p < 0.2 ? 1 : 1 - (p - 0.2) / 0.8 } };
    }
    return { bg: "B", A };
  }

  // ---- Shatter: A breaks into triangles that fly away ----
  function shatterPieces(t, W, H) {
    const cols = Math.max(4, Math.round(Math.sqrt(t.pieces / 2 * W / H))), rows = Math.max(3, Math.round(t.pieces / 2 / cols));
    const r = rng(t.pieces * 7 + t.id.length), cw = W / cols, ch = H / rows;
    const jit = (i, j) => { const edge = i === 0 || j === 0 || i === cols || j === rows; return edge ? [0, 0] : [(hash(i * 7.1 + j * 13.3) - 0.5) * cw * 0.6, (hash(i * 3.7 + j * 5.9 + 2) - 0.5) * ch * 0.6]; };
    const P = [];
    for (let j = 0; j <= rows; j++) { const row = []; for (let i = 0; i <= cols; i++) { const [dx, dy] = jit(i, j); row.push([i * cw + dx, j * ch + dy]); } P.push(row); }
    const tris = [];
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      const a = P[j][i], b = P[j][i + 1], c = P[j + 1][i + 1], d = P[j + 1][i];
      const pair = (i + j) % 2 ? [[a, b, c], [a, c, d]] : [[a, b, d], [b, c, d]];
      for (const v of pair) tris.push({ v, cx: (v[0][0] + v[1][0] + v[2][0]) / 3, cy: (v[0][1] + v[1][1] + v[2][1]) / 3, r1: r(), r2: r(), r3: r(), r4: r() });
    }
    return tris;
  }
  function shatterMove(id, pc, p, W, H) {
    const { cx, cy, r1, r2, r3, r4 } = pc;
    const nx = cx / W, ny = cy / H;
    let delay, q, out = { tx: 0, ty: 0, rot: 0, s: 1, alpha: 1 };
    switch (id) {
      case "shatter_in": {             // pieces fall away into the screen, from the middle outward
        delay = Math.hypot(nx - 0.5, ny - 0.5) * 0.6 + r1 * 0.2; q = clamp((p - delay) / 0.4, 0, 1);
        const e = q * q;
        return { tx: (W / 2 - cx) * e * 0.6, ty: (H / 2 - cy) * e * 0.6, rot: (r2 - 0.5) * 6 * e, s: 1 - e, alpha: 1 };
      }
      case "shatter_right": {          // blown to the right, spinning down
        delay = (1 - nx) * 0.5 + r1 * 0.15; q = clamp((p - delay) / 0.35, 0, 1);
        const e = q * q;
        return { tx: e * W * (1.1 + r2 * 0.6), ty: e * H * (0.15 + r3 * 0.5), rot: e * (2 + r4 * 4), s: 1, alpha: 1 };
      }
      case "shatter_ul": case "shatter_ur": {
        const sgn = id === "shatter_ul" ? -1 : 1;
        delay = (sgn < 0 ? nx : 1 - nx) * 0.25 + ny * 0.25 + r1 * 0.15; q = clamp((p - delay) / 0.4, 0, 1);
        const e = q * q;
        return { tx: sgn * e * W * (0.9 + r2 * 0.7), ty: -e * H * (1.0 + r3 * 0.8), rot: sgn * e * (2 + r4 * 5), s: 1, alpha: 1 };
      }
      case "whirlwind": {              // pieces swirl around the middle and fly out
        delay = r1 * 0.35; q = clamp((p - delay) / 0.6, 0, 1);
        const e = q * q, ang = Math.atan2(cy - H / 2, cx - W / 2) + e * 4, rad = Math.hypot(cx - W / 2, cy - H / 2) * (1 + e * 2.5) + e * W * 0.5;
        return { tx: W / 2 + Math.cos(ang) * rad - cx, ty: H / 2 + Math.sin(ang) * rad - cy, rot: e * (3 + r2 * 6), s: 1 - 0.5 * e, alpha: 1 - Math.max(0, (q - 0.7) / 0.3) };
      }
    }
    return out;
  }

  // ======================= The compositor =======================
  // A, B, out: RGBA Uint8ClampedArray (W x H). p: 0 → 1. cache: an object kept per transition/size.
  function sample(src, W, H, x, y, o) {
    if (x < -0.5 || y < -0.5 || x > W - 0.5 || y > H - 0.5) return false;
    let x0 = Math.floor(x), y0 = Math.floor(y); const fx = x - x0, fy = y - y0;
    const x1 = Math.min(W - 1, x0 + 1), y1 = Math.min(H - 1, y0 + 1); x0 = Math.max(0, x0); y0 = Math.max(0, y0);
    const i00 = (y0 * W + x0) * 4, i10 = (y0 * W + x1) * 4, i01 = (y1 * W + x0) * 4, i11 = (y1 * W + x1) * 4;
    for (let c = 0; c < 3; c++) o[c] = (src[i00 + c] * (1 - fx) + src[i10 + c] * fx) * (1 - fy) + (src[i01 + c] * (1 - fx) + src[i11 + c] * fx) * fy;
    return true;
  }

  // Draw a picture transformed (inverse mapping) over `out`.
  function drawTransformed(out, src, W, H, tf, alpha) {
    const sx = tf.s * tf.sx, sy = tf.s;
    if (Math.abs(sx) < 1e-4 || Math.abs(sy) < 1e-4 || alpha <= 0) return;
    const c = Math.cos(tf.rot), s = Math.sin(tf.rot);
    const corners = [[-W / 2, -H / 2], [W / 2, -H / 2], [W / 2, H / 2], [-W / 2, H / 2]].map(([x, y]) => [tf.cx + (x * sx) * c - (y * sy) * s, tf.cy + (x * sx) * s + (y * sy) * c]);
    const x0 = Math.max(0, Math.floor(Math.min(...corners.map((q) => q[0])))), x1 = Math.min(W - 1, Math.ceil(Math.max(...corners.map((q) => q[0]))));
    const y0 = Math.max(0, Math.floor(Math.min(...corners.map((q) => q[1])))), y1 = Math.min(H - 1, Math.ceil(Math.max(...corners.map((q) => q[1]))));
    const o = [0, 0, 0];
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const dx = x + 0.5 - tf.cx, dy = y + 0.5 - tf.cy;
      const u = (dx * c + dy * s) / sx + W / 2 - 0.5, v = (-dx * s + dy * c) / sy + H / 2 - 0.5;
      if (!sample(src, W, H, u, v, o)) continue;
      const i = (y * W + x) * 4;
      // soft 1-pixel edge
      const edge = Math.min(1, u + 0.5, v + 0.5, W - 0.5 - u, H - 0.5 - v) ;
      const a = alpha * clamp(edge, 0, 1);
      out[i] = out[i] + (o[0] - out[i]) * a; out[i + 1] = out[i + 1] + (o[1] - out[i + 1]) * a; out[i + 2] = out[i + 2] + (o[2] - out[i + 2]) * a; out[i + 3] = 255;
    }
  }

  function pixelateInto(dst, src, W, H, b) {
    b = Math.max(1, Math.round(b));
    if (b === 1) { dst.set(src); return; }
    for (let by = 0; by < H; by += b) for (let bx = 0; bx < W; bx += b) {
      let r = 0, g = 0, bl = 0, n = 0;
      const ye = Math.min(H, by + b), xe = Math.min(W, bx + b);
      for (let y = by; y < ye; y++) for (let x = bx; x < xe; x++) { const i = (y * W + x) * 4; r += src[i]; g += src[i + 1]; bl += src[i + 2]; n++; }
      r /= n; g /= n; bl /= n;
      for (let y = by; y < ye; y++) for (let x = bx; x < xe; x++) { const i = (y * W + x) * 4; dst[i] = r; dst[i + 1] = g; dst[i + 2] = bl; dst[i + 3] = 255; }
    }
  }

  function renderTransition(id, p, A, B, out, W, H, cache) {
    const t = TRANSITION[id] || TRANSITION.fade;
    p = clamp(p, 0, 1);
    const key = t.id + ":" + W + "x" + H;
    if (cache.key !== key) { for (const k of Object.keys(cache)) delete cache[k]; cache.key = key; }
    if (t.kind === "fade") {
      for (let i = 0; i < out.length; i += 4) { out[i] = A[i] + (B[i] - A[i]) * p; out[i + 1] = A[i + 1] + (B[i + 1] - A[i + 1]) * p; out[i + 2] = A[i + 2] + (B[i + 2] - A[i + 2]) * p; out[i + 3] = 255; }
      return out;
    }
    if (t.kind === "mask") {
      if (!cache.map) cache.map = maskMap(t, W, H);
      const { D, min, max, band } = cache.map;
      const thr = min + p * (max - min + band), inv = 1 / band;
      for (let k = 0, i = 0; k < D.length; k++, i += 4) {
        let m = (thr - D[k]) * inv; m = m < 0 ? 0 : m > 1 ? 1 : m;
        out[i] = A[i] + (B[i] - A[i]) * m; out[i + 1] = A[i + 1] + (B[i + 1] - A[i + 1]) * m; out[i + 2] = A[i + 2] + (B[i + 2] - A[i + 2]) * m; out[i + 3] = 255;
      }
      return out;
    }
    if (t.kind === "pixelate") {
      const b = 1 + (t.max * H / 480 - 1) * (1 - Math.abs(2 * p - 1));
      if (!cache.pa || cache.pa.length !== A.length) { cache.pa = new Uint8ClampedArray(A.length); cache.pb = new Uint8ClampedArray(A.length); }
      pixelateInto(cache.pa, A, W, H, b); pixelateInto(cache.pb, B, W, H, b);
      const a = cache.pa, bb = cache.pb;
      for (let i = 0; i < out.length; i += 4) { out[i] = a[i] + (bb[i] - a[i]) * p; out[i + 1] = a[i + 1] + (bb[i + 1] - a[i + 1]) * p; out[i + 2] = a[i + 2] + (bb[i + 2] - a[i + 2]) * p; out[i + 3] = 255; }
      return out;
    }
    if (t.kind === "s3d") {
      const s = s3d(t.id, p, W, H);
      if (s.bg === "B") out.set(B); else { out.fill(0); for (let i = 3; i < out.length; i += 4) out[i] = 255; }
      if (s.B) drawTransformed(out, B, W, H, s.B, 1);
      if (s.A) drawTransformed(out, A, W, H, s.A, s.A.alpha);
      return out;
    }
    if (t.kind === "shatter") {
      if (!cache.pieces) cache.pieces = shatterPieces(t, W, H);
      out.set(B);
      const o = [0, 0, 0];
      for (const pc of cache.pieces) {
        const m = shatterMove(t.id, pc, p, W, H);
        if (m.alpha <= 0 || m.s <= 0.01) continue;
        const c = Math.cos(m.rot), s = Math.sin(m.rot);
        const fw = pc.v.map(([x, y]) => { const dx = (x - pc.cx) * m.s, dy = (y - pc.cy) * m.s; return [pc.cx + m.tx + dx * c - dy * s, pc.cy + m.ty + dx * s + dy * c]; });
        const x0 = Math.max(0, Math.floor(Math.min(fw[0][0], fw[1][0], fw[2][0]))), x1 = Math.min(W - 1, Math.ceil(Math.max(fw[0][0], fw[1][0], fw[2][0])));
        const y0 = Math.max(0, Math.floor(Math.min(fw[0][1], fw[1][1], fw[2][1]))), y1 = Math.min(H - 1, Math.ceil(Math.max(fw[0][1], fw[1][1], fw[2][1])));
        if (x0 > x1 || y0 > y1) continue;
        const [[ax, ay], [bx, by], [qx, qy]] = pc.v;
        const den = (by - qy) * (ax - qx) + (qx - bx) * (ay - qy);
        // Slightly lighter edges make the pieces read as glass.
        const shade = 1 + 0.25 * Math.sin(m.rot * 1.3 + pc.r3 * 6) * Math.min(1, Math.abs(m.rot));
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
          const dx = x + 0.5 - pc.cx - m.tx, dy = y + 0.5 - pc.cy - m.ty;
          const u = pc.cx + (dx * c + dy * s) / m.s, v = pc.cy + (-dx * s + dy * c) / m.s;
          const l1 = ((by - qy) * (u - qx) + (qx - bx) * (v - qy)) / den, l2 = ((qy - ay) * (u - qx) + (ax - qx) * (v - qy)) / den;
          if (l1 < -0.01 || l2 < -0.01 || l1 + l2 > 1.01) continue;
          if (!sample(A, W, H, u - 0.5, v - 0.5, o)) continue;
          const i = (y * W + x) * 4, a = m.alpha;
          out[i] += (o[0] * shade - out[i]) * a; out[i + 1] += (o[1] * shade - out[i + 1]) * a; out[i + 2] += (o[2] * shade - out[i + 2]) * a;
        }
      }
      return out;
    }
    if (t.kind === "curl") {
      // The page folds along a line that travels from one lower corner to the opposite upper corner.
      const fromLeft = t.corner === "lowerleft";
      const cx = fromLeft ? 0 : W, cy = H;
      let dx = fromLeft ? W : -W, dy = -H; const L = Math.hypot(dx, dy); dx /= L; dy /= L;
      const sPos = p * L * 1.02, fade = p > 0.9 ? 1 - (p - 0.9) / 0.1 : 1;
      const o = [0, 0, 0];
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4, px = x + 0.5, py = y + 0.5;
        const dist = (px - cx) * dx + (py - cy) * dy;
        if (dist < sPos) {               // uncovered: B, with a soft shadow near the fold
          const sh = 1 - 0.35 * Math.max(0, 1 - (sPos - dist) / (H * 0.08)) * fade;
          out[i] = B[i] * sh; out[i + 1] = B[i + 1] * sh; out[i + 2] = B[i + 2] * sh; out[i + 3] = 255; continue;
        }
        // Is this point under the folded-over flap? (mirror it back across the fold)
        const back = dist - sPos;
        const rx = px - 2 * back * dx, ry = py - 2 * back * dy;
        if (back < sPos && rx >= 0 && rx < W && ry >= 0 && ry < H) {
          sample(A, W, H, rx - 0.5, ry - 0.5, o);
          const g = 0.55 + 0.45 * Math.min(1, back / (H * 0.25));       // the back of the page: pale, shaded toward the fold
          for (let c = 0; c < 3; c++) { const paper = 235 * g; const v = paper * 0.75 + o[c] * 0.25 * g; out[i + c] = A[i + c] + (v - A[i + c]) * fade; }
          out[i + 3] = 255; continue;
        }
        out[i] = A[i]; out[i + 1] = A[i + 1]; out[i + 2] = A[i + 2]; out[i + 3] = 255;
      }
      return out;
    }
    out.set(B); return out;
  }

  // ======================= Timeline layout =======================
  // Every clip is a whole number of frames. A transition belongs to the clip AFTER it
  // (it.trans = { id, dur }) and overlaps the end of the clip before, so the movie gets
  // shorter by the transition's length. A transition is never longer than half of
  // either clip next to it. isVideo(it) says whether speed effects apply.
  function clipFrames(it, isVideo) {
    const base = it.kind === "title" ? it.dur : it.out - it.in;
    const sp = isVideo(it) ? speedOf(it.effects) : 1;
    return Math.max(1, Math.round(base / sp * FPS));
  }
  function layout(items, isVideo) {
    const out = [];
    let start = 0;
    items.forEach((it, i) => {
      const F = clipFrames(it, isVideo);
      let T = 0;
      if (i > 0 && it.trans && TRANSITION[it.trans.id]) {
        const prev = out[i - 1];
        T = Math.min(Math.round((it.trans.dur || DEFAULT_TRANSITION_DUR) * FPS), Math.floor(prev.F / 2), Math.floor(F / 2));
        T = Math.max(0, T);
      }
      if (i > 0) start = out[i - 1].S + out[i - 1].F - T;
      out.push({ S: start, F, T, start: start / FPS, len: F / FPS, tin: T / FPS });
    });
    for (let i = 0; i < out.length; i++) { const nx = out[i + 1]; out[i].Tout = nx ? nx.T : 0; out[i].tout = out[i].Tout / FPS; }
    const total = out.length ? out[out.length - 1].S + out[out.length - 1].F : 0;
    return { items: out, frames: total, length: total / FPS };
  }

  // ======================= Clip sound (Clip > Audio) =======================
  // it.mute, it.fadeIn, it.fadeOut, it.volume (1 = as recorded). Fades last 1 s
  // (or a third of a short clip).
  const audioFadeLen = (len) => Math.min(1, len / 3);
  function audioGain(it, lt, len) {
    if (!it || it.mute) return 0;
    let g = it.volume ?? 1;
    const f = audioFadeLen(len);
    if (it.fadeIn && lt < f) g *= clamp(lt / f, 0, 1);
    if (it.fadeOut && lt > len - f) g *= clamp((len - lt) / f, 0, 1);
    return g;
  }

  const FX = { FPS, EFFECTS, layout, clipFrames, audioGain, audioFadeLen, EFFECT, TRANSITIONS, TRANSITION, DEFAULT_TRANSITION_DUR, FILM, OVERLAY_LOOP,
    plan, speedOf, easeZoom, pixelSize, fadeAlpha, shake, overlayFrame, renderTransition, hueM, mul, identity, hash, clamp };
  if (typeof module !== "undefined" && module.exports) module.exports = FX; else root.FX = FX;
})(typeof self !== "undefined" ? self : this);
