// Runs FFmpeg (WebAssembly) in the background so the page never freezes.
// Messages: { id, op, ... } -> { id, ok, result } or { id, ok: false, error }.
// While a command runs, its output lines come back as { id, line }.
/* global createFFmpegCore */
// The multi-core FFmpeg needs a cross-origin isolated page (see _headers / coi-serviceworker.js).
const MT = self.crossOriginIsolated && typeof SharedArrayBuffer !== "undefined" && new URL(self.location.href).searchParams.get("mt") === "1";
const DIR = MT ? "ffmpeg-mt/" : "ffmpeg/";
importScripts(DIR + "ffmpeg-core.js");

let core = null, current = 0;

async function init() {
  if (core) return;
  // The core finds its .wasm file from a note after "#" (base64 JSON).
  const wasmURL = new URL(DIR + "ffmpeg-core.wasm", self.location.href).href;
  const workerURL = new URL(DIR + "ffmpeg-core.worker.js", self.location.href).href;
  core = await createFFmpegCore({ mainScriptUrlOrBlob: new URL(DIR + "ffmpeg-core.js", self.location.href).href + "#" + btoa(JSON.stringify({ wasmURL, workerURL })) });
  core.setLogger(({ type, message }) => { if (current) postMessage({ id: current, line: message, type }); });
}

function mkdirs(p) {
  const parts = p.split("/").filter(Boolean); let cur = "";
  for (const x of parts) { cur += "/" + x; try { core.FS.mkdir(cur); } catch {} }
}
const dirOf = (p) => p.slice(0, p.lastIndexOf("/")) || "/";

const OPS = {
  async init() { await init(); return MT; },
  write({ path, data }) { mkdirs(dirOf(path)); core.FS.writeFile(path, data); return true; },
  read({ path }) { const d = core.FS.readFile(path); return { result: d, transfer: [d.buffer] }; },
  exists({ path }) { try { core.FS.stat(path); return true; } catch { return false; } },
  size({ path }) { try { return core.FS.stat(path).size; } catch { return -1; } },
  rm({ path }) { try { core.FS.unlink(path); } catch {} return true; },
  rmdir({ path }) {
    const walk = (p) => {
      let names; try { names = core.FS.readdir(p); } catch { return; }
      for (const n of names) {
        if (n === "." || n === "..") continue;
        const q = p + "/" + n, st = core.FS.stat(q);
        if (core.FS.isDir(st.mode)) walk(q); else core.FS.unlink(q);
      }
      try { core.FS.rmdir(p); } catch {}
    };
    walk(path); return true;
  },
  // A user's file, read straight from disk when FFmpeg asks (no copy in memory).
  mount({ dir, file }) {
    mkdirs(dir);
    core.FS.mount(core.FS.filesystems.WORKERFS, { files: [file] }, dir);
    return true;
  },
  unmount({ dir }) { try { core.FS.unmount(dir); core.FS.rmdir(dir); } catch {} return true; },
  exec({ args, cwd }, id) {
    core.FS.chdir(cwd || "/");
    current = id;
    try { core.exec(...args); return core.ret; } finally { current = 0; core.reset(); core.FS.chdir("/"); }
  },
  probe({ args }, id) {
    current = id;
    try { core.ffprobe(...args); return core.ret; } finally { current = 0; core.reset(); }
  },
};

self.onmessage = async (e) => {
  const { id, op } = e.data;
  try {
    if (op !== "init") await init();
    const r = await OPS[op](e.data, id);
    if (r && r.transfer) postMessage({ id, ok: true, result: r.result }, r.transfer);
    else postMessage({ id, ok: true, result: r });
  } catch (err) {
    postMessage({ id, ok: false, error: String((err && err.message) || err) });
  }
};
