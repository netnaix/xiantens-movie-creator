// Saves the movie in the browser with the same plan as the desktop app (exportplan.js).
// Transitions are drawn a few frames at a time (to keep memory low), then the
// main FFmpeg job joins everything into one MP4.
/* global FF, FX, ExportPlan */
const WebExport = (() => {
  // The web version's fonts (free fonts with the same shapes/widths where possible).
  const FONT_FILES = {
    "Arial": "Arimo.ttf", "Arial Black": "ArchivoBlack-Regular.ttf", "Comic Sans MS": "ComicNeue-Regular.ttf",
    "Courier New": "Cousine-Regular.ttf", "Georgia": "Gelasio.ttf", "Impact": "Anton-Regular.ttf",
    "Tahoma": "DejaVuSans.ttf", "Times New Roman": "Tinos-Regular.ttf", "Trebuchet MS": "FiraSans-Regular.ttf",
    "Verdana": "DejaVuSans.ttf", "Segoe UI": "OpenSans.ttf", "Palatino Linotype": "texgyrepagella-regular.otf",
  };
  const fontCache = {};
  async function fontBytes(name) {
    const f = FONT_FILES[name] || FONT_FILES.Arial;
    if (!fontCache[f]) fontCache[f] = fetch("fonts/" + f).then((r) => { if (!r.ok) throw new Error("Missing font " + f); return r.arrayBuffer(); }).then((b) => new Uint8Array(b));
    return fontCache[f];
  }
  const tick = () => new Promise((r) => setTimeout(r, 0));

  function run(project, opts, onProgress) {
    let cancelled = false;
    const J = "/job";
    const promise = (async () => {
      const host = { mediaPath: (m) => m.path, exists: () => true };
      // "veryfast": several times quicker in a browser, a slightly bigger file for the same picture.
      const build = ExportPlan.buildJob(project, { encoder: "veryfast", maxSize: [1920, 1080], ...opts, output: J + "/out.mp4" }, host);
      const job = build.job, written = new Set();
      const writeNew = async () => {
        for (const [name, data] of Object.entries(job.files)) {
          if (written.has(name)) continue;
          written.add(name);
          await FF.write(J + "/" + name, typeof data === "string" ? new TextEncoder().encode(data) : data);
        }
      };
      // A fresh FFmpeg for each step that needs lots of memory.
      const fresh = async (extra = {}) => {
        FF.cancel("main");
        written.clear();
        await writeNew();
        for (const [file, font] of Object.entries(job.fonts)) await FF.write(J + "/" + file, await fontBytes(font));
        for (const [name, bytes] of Object.entries(extra)) await FF.write(J + "/" + name, bytes);
      };
      await fresh();

      const [W, H] = build.size, size = W * H * 4, FPS = ExportPlan.FPS;
      const tFrames = build.trans.reduce((s, t) => s + t.frames, 0);
      const tShare = tFrames ? Math.min(0.6, tFrames / (tFrames + build.duration * FPS * 0.15)) : 0;
      let done = 0;
      const report = (v) => onProgress && onProgress(Math.max(0, Math.min(1, v)));
      const check = () => { if (cancelled) throw new Error("cancelled"); };

      // ---- Transitions ----
      const CH = Math.max(1, Math.min(30, Math.floor(48e6 / size)));     // frames per piece
      for (const tr of build.trans) {
        const pieces = [];
        let lastA = null, lastB = null;
        const cache = {};
        for (let from = 0, k = 0; from < tr.frames; from += CH, k++) {
          check();
          const n = Math.min(CH, tr.frames - from);
          const argsA = tr.part("A", from, n, J + "/a.raw"), argsB = tr.part("B", from, n, J + "/b.raw");
          await writeNew();
          await FF.exec(argsA, { cwd: J }); check();
          await FF.exec(argsB, { cwd: J }); check();
          const ra = await FF.read(J + "/a.raw"), rb = await FF.read(J + "/b.raw");
          const out = new Uint8Array(size * n);
          for (let f = 0; f < n; f++) {
            if (ra.length >= (f + 1) * size) lastA = new Uint8ClampedArray(ra.buffer, f * size, size);
            if (rb.length >= (f + 1) * size) lastB = new Uint8ClampedArray(rb.buffer, f * size, size);
            if (!lastA || !lastB) throw new Error("A transition couldn't read its clips.");
            const o = new Uint8ClampedArray(out.buffer, f * size, size);
            FX.renderTransition(tr.id, (from + f + 1) / (tr.frames + 1), lastA, lastB, o, W, H, cache);
            done++; report(tShare * done / tFrames * 0.95);
            if (f % 3 === 2) { await tick(); check(); }
          }
          // keep copies of the last frames (the raw buffers go away with the next piece)
          lastA = lastA && new Uint8ClampedArray(lastA); lastB = lastB && new Uint8ClampedArray(lastB);
          await FF.write(J + "/o.raw", out);
          const piece = `x${tr.i}_${k}.mkv`;
          await FF.exec(["-v", "error", "-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${W}x${H}`, "-r", String(FPS), "-i", "o.raw",
            "-c:v", "ffv1", "-pix_fmt", "yuv420p", piece], { cwd: J });
          pieces.push(piece);
          for (const f of ["a.raw", "b.raw", "o.raw"]) await FF.rm(J + "/" + f);
        }
        check();
        if (pieces.length === 1) await FF.exec(["-v", "error", "-i", pieces[0], "-c", "copy", tr.file], { cwd: J });
        else {
          await FF.write(J + "/list.txt", new TextEncoder().encode(pieces.map((p) => `file '${p}'`).join("\n")));
          await FF.exec(["-v", "error", "-f", "concat", "-safe", "0", "-i", "list.txt", "-c", "copy", tr.file], { cwd: J });
        }
        for (const p of pieces) await FF.rm(J + "/" + p);
      }

      // ---- The movie (in a fresh FFmpeg, with the drawn transitions carried over) ----
      check();
      const drawn = {};
      for (const tr of build.trans) drawn[tr.file] = await FF.read(J + "/" + tr.file);
      check();
      await fresh(drawn);
      check();
      await FF.exec(build.args, {
        cwd: J,
        onLine: (l) => {
          const m = /out_time_us=(\d+)/.exec(l);
          if (m) report(tShare + (1 - tShare) * Math.min(1, parseInt(m[1], 10) / 1e6 / build.duration));
        },
      });
      check();
      const bytes = await FF.read(J + "/out.mp4");
      report(1);
      return { bytes, size: build.size, duration: build.duration };
    })().catch((e) => { throw cancelled ? new Error("cancelled") : e; })
      .finally(() => { FF.rmdir(J).catch(() => {}); });
    return { promise, cancel() { cancelled = true; FF.cancel("main"); } };
  }

  return { run, FONT_FILES };
})();
