// What goes into a saved movie: the FFmpeg filter graph and arguments for a project.
// No file or process access here, so the desktop app (Node) and the web version
// (FFmpeg in the browser) build exactly the same movie.
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./fx"));
  else root.ExportPlan = factory(root.FX);
})(typeof self !== "undefined" ? self : this, function (FX) {
"use strict";
const FPS = 30;

const PRESETS = {
  best:   { label: "Best quality for playback on my computer (recommended)", crf: 18, abr: "192k", size: null },
  hd2160: { label: "Ultra high definition (4K)", crf: 20, abr: "192k", size: [3840, 2160] },
  hd1080: { label: "High definition (1080p)", crf: 20, abr: "192k", size: [1920, 1080] },
  hd720:  { label: "High definition (720p)",  crf: 21, abr: "160k", size: [1280, 720] },
  dvd:    { label: "DVD quality (480p)",      crf: 22, abr: "160k", size: [854, 480] },
  email:  { label: "Video for e-mail (small file)", crf: 28, abr: "96k", size: [640, 360] },
};

const FONT_FILES = {
  "Arial": "arial.ttf", "Arial Black": "ariblk.ttf", "Comic Sans MS": "comic.ttf", "Courier New": "cour.ttf",
  "Georgia": "georgia.ttf", "Impact": "impact.ttf", "Tahoma": "tahoma.ttf", "Times New Roman": "times.ttf",
  "Trebuchet MS": "trebuc.ttf", "Verdana": "verdana.ttf", "Segoe UI": "segoeui.ttf", "Palatino Linotype": "pala.ttf",
};
function itemDur(it) { return it.kind === "title" ? it.dur : it.out - it.in; }
function movieLength(project) { return project.video.reduce((s, it) => s + itemDur(it), 0); }

function even(n) { n = Math.round(n); return n % 2 ? n + 1 : n; }

// "Best quality" keeps the size of the biggest source clip (up to 4K on the desktop,
// 1080p in the browser: maxSize).
function pickSize(project, preset, maxSize) {
  if (preset.size) return preset.size;
  let w = 0, h = 0;
  for (const it of project.video) {
    if (it.kind !== "media") continue;
    const m = project.media[it.mediaId];
    if (m && m.type === "video" && m.width * m.height > w * h) { w = m.width; h = m.height; }
  }
  if (!w) return [1280, 720];
  const [mw, mh] = maxSize || [3840, 2160];
  const k = Math.min(1, mw / w, mh / h);
  return [even(w * k), even(h * k)];
}

const num = (x) => (+x).toFixed(3);

// Fade in/out for text; `t0` = when the text appears, `d` = how long it shows.
function alphaExpr(anim, t0, d) {
  if (anim === "none") return "1";
  const f = Math.min(0.6, d / 3);
  const fin = `if(lt(t-${num(t0)},${num(f)}),(t-${num(t0)})/${num(f)},1)`;
  const fout = `if(gt(t-${num(t0)},${num(d - f)}),(${num(t0 + d)}-t)/${num(f)},1)`;
  if (anim === "fadein") return `max(0,min(1,${fin}))`;
  if (anim === "fadeout") return `max(0,min(1,${fout}))`;
  return `max(0,min(1,min(${fin},${fout})))`;
}

function hexColor(c) { return "0x" + String(c || "#ffffff").replace("#", "").slice(0, 6); }

// Text drawn with a text file and a copied font so no path needs escaping.
// Each line is its own drawtext so every line is centered (like a title card).
function drawText(job, text, style, W, H, t0, d, enable) {
  const ff = job.font(style.font);
  const size = Math.round(H * (style.size || 8) / 100);
  const lh = Math.round(size * 1.3);
  const lines = text.replace(/\r/g, "").split("\n");
  const block = lines.length * lh;
  const pos = style.pos || "center";
  const top = pos === "top" ? `h*0.07` : pos === "bottom" ? `h*0.93-${block}` : `(h-${block})/2`;
  const out = [];
  lines.forEach((line, j) => {
    if (!line.trim()) return;
    const tf = `t${job.texts.length}.txt`;
    job.files[tf] = line;
    job.texts.push(tf);
    const parts = [
      `fontfile=${ff}`, `textfile=${tf}`, `fontcolor=${hexColor(style.color)}`, `fontsize=${size}`,
      `x=(w-text_w)/2`, `y=${top}+${j * lh}+(${lh}-${size})/2`,
      `alpha='${alphaExpr(style.anim || "fade", t0, d)}'`,
    ];
    if (style.shadow !== false) parts.push(`shadowcolor=0x000000AA`, `shadowx=${Math.max(1, Math.round(size / 18))}`, `shadowy=${Math.max(1, Math.round(size / 18))}`);
    if (enable) parts.push(`enable='between(t,${num(t0)},${num(t0 + d)})'`);
    out.push("drawtext=" + parts.join(":"));
  });
  return out.length ? out.join(",") : "null";
}

const isVideoOf = (project) => (it) => it.kind === "media" && project.media[it.mediaId] && project.media[it.mediaId].type === "video";
function timeline(project) { return FX.layout(project.video, isVideoOf(project)); }

// host: { mediaPath(m) -> path FFmpeg reads, exists(path) -> bool }
// Files the job needs are collected in job.files (name -> text or bytes) and
// job.fonts (file name -> font name); the runner writes them next to the job.
function newJob(host) {
  const byName = {};
  return {
    host, files: {}, fonts: {}, texts: [], made: {},
    font(name) {
      const key = FONT_FILES[name] ? name : "Arial";
      if (!byName[key]) { byName[key] = `f${Object.keys(byName).length}.ttf`; this.fonts[byName[key]] = key; }
      return byName[key];
    },
    // Film Age / Film Grain overlay frames, written once per job (small, looped, scaled up).
    overlayFile(kind) {
      const f = `ov_${kind}.rgba`;
      if (!this.made[f]) {
        const w = 480, h = 270, one = w * h * 4, all = new Uint8Array(one * FX.OVERLAY_LOOP);
        for (let n = 0; n < FX.OVERLAY_LOOP; n++) all.set(new Uint8Array(FX.overlayFrame(kind, n, w, h).buffer), n * one);
        this.files[f] = all;
        this.made[f] = true;
      }
      return f;
    },
  };
}

// The filter chain for frames [s, s+n) of clip `it` (frame numbers inside the clip).
// addInput(args) adds an FFmpeg input and returns its number. Returns the chain text
// ending in a stream labeled `label`.
function clipVideo(job, project, it, F, s, n, W, H, addInput, label) {
  const P = FX.plan(it.effects);
  const k = H / 480;
  const off = s / FPS;
  const pre = [], post = [], extra = [];
  let src;
  if (it.kind === "title") {
    src = "";
    pre.push(`color=c=${hexColor(it.bg || "#000000")}:s=${W}x${H}:r=${FPS}:d=${num(F / FPS + 0.2)}`, "format=yuv420p", `setpts=N/(${FPS}*TB)`,
      drawText(job, it.text, it, W, H, 0, F / FPS, false), `trim=start_frame=${s}:end_frame=${s + n}`, "setpts=PTS-STARTPTS");
  } else {
    const m = project.media[it.mediaId];
    if (!m) throw new Error("A clip on the storyboard is missing its file.");
    if (!job.host.exists(m.path)) throw new Error("This file can't be found: " + m.path);
    const mp = job.host.mediaPath(m);
    if (m.type === "image") {
      const idx = addInput(["-loop", "1", "-framerate", String(FPS), "-t", num((s + n) / FPS + 0.2), "-i", mp]);
      src = `[${idx}:v]`;
      pre.push(`trim=start_frame=${s}:end_frame=${s + n}`, "setpts=PTS-STARTPTS");
    } else {
      const sp = P.speed;
      const idx = addInput(["-ss", num(it.in + off * sp), "-t", num(n / FPS * sp + 0.5), "-i", mp]);
      src = `[${idx}:v]`;
      pre.push("setpts=PTS-STARTPTS");
      if (sp !== 1) pre.push(`setpts=PTS/${num(sp)}`);
    }
    if (P.rotate === 90) pre.push("transpose=1");
    if (P.rotate === 180) pre.push("hflip,vflip");
    if (P.rotate === 270) pre.push("transpose=2");
    if (P.mirrorH) pre.push("hflip");
    if (P.mirrorV) pre.push("vflip");
    pre.push(`scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:black,setsar=1,fps=${FPS}`,
      `tpad=stop_mode=clone:stop_duration=${num(n / FPS + 0.5)}`, `trim=end_frame=${n}`);
  }
  // From here on, t = seconds since the start of the clip.
  post.push("format=yuv420p", `setpts=N/(${FPS}*TB)+${num(off)}/TB`);
  if (P.film && P.film.shake) {
    const a = P.film.shake * 0.03;
    post.push(`crop=w=iw*${num(1 - 2 * a)}:h=ih*${num(1 - 2 * a)}:x='(iw-ow)/2*(1+sin(n*12.9898+${s}))':y='(ih-oh)/2*(1+sin(n*7.233+${s}))'`, `scale=${W}:${H}`);
  }
  if (P.ease) {
    const z = P.ease === "in" ? `1+0.3*(on+${s})/${F}` : `1.3-0.3*(on+${s})/${F}`;
    post.push(`zoompan=z='${z}':d=1:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=${W}x${H}:fps=${FPS}`, `setpts=N/(${FPS}*TB)+${num(off)}/TB`);
  }
  if (P.matrix) {
    const M = P.matrix.map(num);
    post.push(`colorchannelmixer=rr=${M[0]}:rg=${M[1]}:rb=${M[2]}:gr=${M[3]}:gg=${M[4]}:gb=${M[5]}:br=${M[6]}:bg=${M[7]}:bb=${M[8]}`);
  }
  if (P.hue) post.push(`hue=H=2*PI*t/${num(F / FPS)}`);
  if (P.smudge) post.push(`median=radius=${Math.max(2, Math.round(6 * k))}`, `gblur=sigma=${num(1.5 * k)}`, "eq=contrast=1.35:saturation=1.25:brightness=-0.04");
  if (P.watercolor) post.push(`median=radius=${Math.max(2, Math.round(4 * k))}`, `gblur=sigma=${num(1 * k)}`, "eq=saturation=1.2:brightness=0.04");
  if (P.blur) post.push(`gblur=sigma=${num(P.blur * k)}`);
  if (P.pixelate) {
    const name = `pixelize@${label}`;
    const cmds = []; let last = -1;
    for (let f = 0; f < n; f++) {
      const b = Math.max(1, Math.round(FX.pixelSize((s + f) / FPS, F / FPS, H)));
      if (b !== last) { cmds.push(`${num(off + f / FPS)} [enter] ${name} w ${b}, [enter] ${name} h ${b};`); last = b; }
    }
    const cf = `cmd_${label}.txt`;
    job.files[cf] = cmds.join("\n");
    post.push(`sendcmd=f=${cf}`, `${name}=w=1:h=1`);
  }
  if (P.threshold) post.push("hue=s=0", "lutrgb=r='gte(val,128)*255':g='gte(val,128)*255':b='gte(val,128)*255'");
  else if (P.levels) { const L = P.levels, e = `floor(val*${L}/256)*255/${L - 1}`; post.push(`lutrgb=r='${e}':g='${e}':b='${e}'`); }
  let chain = `${src}${[...pre, ...post].join(",")}`;
  for (const kind of [P.film && P.film.id, P.grain && "grain"].filter(Boolean)) {
    const idx = addInput(["-stream_loop", "-1", "-f", "rawvideo", "-pix_fmt", "rgba", "-s", "480x270", "-r", String(FPS), "-i", job.overlayFile(kind)]);
    const a = `${label}_m${extra.length}`, b = `${label}_o${extra.length}`;
    extra.push(`${chain}[${a}]`, `[${idx}:v]scale=${W}:${H},setpts=PTS+${num(off)}/TB[${b}]`);
    chain = `[${a}][${b}]overlay=shortest=1:format=auto`;
  }
  const tail = [];
  for (const f of P.fades) tail.push(`fade=t=${f.dir}:st=0:d=${num(F / FPS)}:c=${f.color ? "white" : "black"}`);
  tail.push("format=yuv420p", "setsar=1", `setpts=N/(${FPS}*TB)`);
  extra.push(`${chain},${tail.join(",")}[${label}]`);
  return extra.join(";\n");
}

// Clip > Audio: Mute, Volume, Fade In, Fade Out (same numbers as the preview, fx.js audioGain).
function soundChain(it, len) {
  const parts = [];
  const v = it.mute ? 0 : (it.volume ?? 1);
  if (v !== 1) parts.push(`volume=${num(v)}`);
  const f = FX.audioFadeLen(len);
  if (!it.mute && it.fadeIn) parts.push(`afade=t=in:st=0:d=${num(f)}`);
  if (!it.mute && it.fadeOut) parts.push(`afade=t=out:st=${num(len - f)}:d=${num(f)}`);
  return parts.length ? "," + parts.join(",") : "";
}

// Sound of a whole clip, exactly F frames long.
function clipAudio(job, project, it, F, addInput, label) {
  const d = num(F / FPS);
  const m = it.kind === "media" ? project.media[it.mediaId] : null;
  if (!m || m.type !== "video" || !m.hasAudio) return `anullsrc=r=48000:cl=stereo,atrim=duration=${d}[${label}]`;
  const sp = FX.speedOf(it.effects);
  const idx = addInput(["-ss", num(it.in), "-t", num(F / FPS * sp + 0.2), "-i", job.host.mediaPath(m)]);
  const tempo = sp === 1 ? "" : (() => { const t = []; let s = sp; while (s > 2) { t.push("atempo=2"); s /= 2; } while (s < 0.5) { t.push("atempo=0.5"); s *= 2; } t.push(`atempo=${num(s)}`); return "," + t.join(","); })();
  return `[${idx}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,asetpts=PTS-STARTPTS${tempo},apad,atrim=duration=${d}${soundChain(it, F / FPS)}[${label}]`;
}

// opts: { preset, output, fast }. Returns the main FFmpeg arguments plus the
// transitions to draw first (each with the arguments that decode its two sides).
function buildJob(project, opts, host) {
  if (!project.video.length) throw new Error("There is nothing on the storyboard yet. Drag clips onto it first.");
  const preset = PRESETS[opts.preset || "best"];
  const [W, H] = pickSize(project, preset, opts.maxSize);
  const job = newJob(host);
  const L = timeline(project);
  const inputs = [];
  const addInput = (a) => { inputs.push(a); return inputs.length - 1; };
  const graph = [];
  const segs = [];               // video pieces in order
  const trans = [];              // transitions to draw before the main job

  project.video.forEach((it, i) => {
    const li = L.items[i];
    if (li.T > 0) {
      const file = `x${i}.mkv`;
      trans.push({ i, file, frames: li.T, id: it.trans.id });
      const idx = addInput(["-i", file]);
      graph.push(`[${idx}:v]setsar=1,format=yuv420p,trim=end_frame=${li.T},setpts=N/(${FPS}*TB)[t${i}]`);
      segs.push(`[t${i}]`);
    }
    const s = li.T, n = li.F - li.T - li.Tout;
    if (n > 0) { graph.push(clipVideo(job, project, it, li.F, s, n, W, H, addInput, `v${i}`)); segs.push(`[v${i}]`); }
    graph.push(clipAudio(job, project, it, li.F, addInput, `a${i}`));
  });
  graph.push(`${segs.join("")}concat=n=${segs.length}:v=1:a=0[vcat]`);
  // Sound: clips follow each other; under a transition the two sounds cross-fade.
  let acur = "a0";
  for (let i = 1; i < project.video.length; i++) {
    const T = L.items[i].T, nx = `ac${i}`;
    graph.push(T > 0 ? `[${acur}][a${i}]acrossfade=d=${num(T / FPS)}:c1=tri:c2=tri[${nx}]` : `[${acur}][a${i}]concat=n=2:v=0:a=1[${nx}]`);
    acur = nx;
  }
  graph.push(`[${acur}]anull[acat]`);
  const total = L.length;

  // Title overlays on top of the clips.
  let vLabel = "vcat";
  if (project.overlays && project.overlays.length) {
    const chain = project.overlays
      .filter((o) => o.start < total && o.text.trim())
      .map((o) => drawText(job, o.text, o, W, H, o.start, Math.min(o.dur, total - o.start), true));
    if (chain.length) { graph.push(`[vcat]${chain.join(",")}[vout]`); vLabel = "vout"; }
  }

  // Music, mixed with the clips' own sound using the audio-levels slider.
  const bal = project.audioBalance ?? 0.5;
  const clipVol = bal <= 0.5 ? 1 : (1 - bal) * 2;
  const musicVol = bal >= 0.5 ? 1 : bal * 2;
  let aLabel = "acat";
  const music = (project.music || []).filter((mu) => project.media[mu.mediaId]);
  if (music.length) {
    const mixIn = [];
    graph.push(`[acat]volume=${num(clipVol)}[aclip]`);
    mixIn.push("[aclip]");
    music.forEach((mu, j) => {
      const m = project.media[mu.mediaId];
      const k = addInput(["-ss", num(mu.in), "-t", num(mu.out - mu.in), "-i", host.mediaPath(m)]);
      const ms = Math.round(mu.start * 1000);
      graph.push(`[${k}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,asetpts=PTS-STARTPTS,volume=${num(musicVol)}${soundChain(mu, mu.out - mu.in)},adelay=${ms}|${ms}[m${j}]`);
      mixIn.push(`[m${j}]`);
    });
    graph.push(`${mixIn.join("")}amix=inputs=${mixIn.length}:normalize=0:duration=first:dropout_transition=0[amix]`);
    aLabel = "amix";
  } else if (clipVol !== 1) {
    graph.push(`[acat]volume=${num(clipVol)}[aclip]`);
    aLabel = "aclip";
  }

  job.files["graph.txt"] = graph.join(";\n");
  const args = ["-y", "-v", "error", "-nostats", "-progress", "pipe:1"];
  for (const i of inputs) args.push(...i);
  args.push("-filter_complex_script", "graph.txt", "-map", `[${vLabel}]`, "-map", `[${aLabel}]`,
    "-c:v", "libx264", "-preset", opts.fast ? "ultrafast" : (opts.encoder || "medium"), "-crf", String(preset.crf), "-pix_fmt", "yuv420p",
    "-r", String(FPS), "-c:a", "aac", "-b:a", preset.abr, "-movflags", "+faststart", "-t", num(total), opts.output);
  // What each transition needs: the last T frames of the clip before, the first T of the clip after.
  for (const tr of trans) {
    const i = tr.i, A = project.video[i - 1], B = project.video[i], la = L.items[i - 1], lb = L.items[i];
    tr.decodeA = decodeArgs(job, project, A, la.F, la.F - tr.frames, tr.frames, W, H, "A");
    tr.decodeB = decodeArgs(job, project, B, lb.F, 0, tr.frames, W, H, "B");
    // For runners that decode a transition a few frames at a time.
    tr.part = (side, from, count, out) => side === "A"
      ? decodeArgs(job, project, A, la.F, la.F - tr.frames + from, count, W, H, "A", out)
      : decodeArgs(job, project, B, lb.F, from, count, W, H, "B", out);
  }
  return { args, job, trans, size: [W, H], duration: total };
}

// FFmpeg arguments that output raw RGBA frames of part of a clip (with its effects).
function decodeArgs(job, project, it, F, s, n, W, H, tag, out = "pipe:1") {
  const inputs = [];
  const chain = clipVideo(job, project, it, F, s, n, W, H, (a) => { inputs.push(a); return inputs.length - 1; }, tag);
  const gf = `g_${tag}_${job.texts.length}_${Math.random().toString(36).slice(2, 8)}.txt`;
  job.files[gf] = chain;
  const args = ["-v", "error", "-nostdin"];
  for (const a of inputs) args.push(...a);
  args.push("-filter_complex_script", gf, "-map", `[${tag}]`, "-f", "rawvideo", "-pix_fmt", "rgba", ...(out === "pipe:1" ? [] : ["-y"]), out);
  return args;
}

function movieLen(project) { return timeline(project).length; }

return { FPS, PRESETS, FONT_FILES, buildJob, decodeArgs, pickSize, itemDur, movieLength: movieLen, timeline };
});
