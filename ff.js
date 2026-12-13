// Talks to the FFmpeg workers. Two of them: "quick" (probing, thumbnails) and
// "main" (preview copies and saving the movie), so importing stays snappy while
// a movie is being saved. Every user file is mounted in both.
const FF = (() => {
  const mounts = new Map();          // dir -> File
  const workers = {};
  let nextId = 1;

  function make(name) {
    // (The multi-core FFmpeg build froze in testing, so every worker uses the single-core one.)
    const w = new Worker("ffworker.js?mt=0");
    const pending = new Map();
    w.onmessage = (e) => {
      const { id, ok, result, error, line, type } = e.data;
      const p = pending.get(id); if (!p) return;
      if (line !== undefined) { if (p.onLine) p.onLine(line, type); return; }
      pending.delete(id);
      ok ? p.resolve(result) : p.reject(new Error(error));
    };
    w.onerror = (e) => { for (const p of pending.values()) p.reject(new Error(e.message || "FFmpeg stopped.")); pending.clear(); };
    const W = { w, pending, ready: null };
    W.call = (op, data = {}, onLine, transfer) => new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject, onLine, lines: [] });
      w.postMessage({ id, op, ...data }, transfer || []);
    });
    W.ready = (async () => {
      await W.call("init");
      for (const [dir, file] of mounts) await W.call("mount", { dir, file });
    })();
    workers[name] = W;
    return W;
  }
  const get = async (name) => { const W = workers[name] || make(name); await W.ready; return W; };

  return {
    // Make a user's File readable by FFmpeg at dir/<file name>.
    async mount(dir, file) {
      mounts.set(dir, file);
      await Promise.all(Object.keys(workers).map(async (n) => { const W = await get(n); await W.call("mount", { dir, file }); }));
      return dir + "/" + file.name;
    },
    // Runs ffmpeg. onLine(text) gets each output line. Throws if FFmpeg fails.
    async exec(args, { cwd = "/", onLine, worker = "main" } = {}) {
      const W = await get(worker);
      const log = [];
      let ret;
      try { ret = await W.call("exec", { args, cwd }, (l) => { log.push(l); if (log.length > 400) log.shift(); if (onLine) onLine(l); }); }
      catch (e) {
        // A crash (out of memory...) leaves this FFmpeg unusable: start a fresh one next time.
        if (workers[worker] === W) this.cancel(worker);
        throw e.message === "cancelled" ? e : new Error("FFmpeg stopped: " + e.message + ". The movie may be too big to save in a web browser; try a smaller setting or the desktop version.");
      }
      if (ret !== 0) {
        const msg = log.filter((l) => !/^\s*(frame|fps|stream_|bitrate|total_size|out_time|dup_frames|drop_frames|speed|progress)=/.test(l)).slice(-6).join("\n");
        throw new Error("FFmpeg: " + (msg || "failed (" + ret + ")"));
      }
    },
    async probe(args, worker = "quick") {
      const W = await get(worker);
      const out = [];
      await W.call("probe", { args }, (l, type) => { if (type === "stdout") out.push(l); });
      // (ffprobe in the browser doesn't report a result code; no output means it failed)
      const text = out.join("\n");
      if (!text.trim()) throw new Error("This file couldn't be read.");
      return text;
    },
    async write(path, data, worker = "main") { const W = await get(worker); return W.call("write", { path, data }); },
    async read(path, worker = "main") { const W = await get(worker); return W.call("read", { path }); },
    async size(path, worker = "main") { const W = await get(worker); return W.call("size", { path }); },
    async rm(path, worker = "main") { const W = await get(worker); return W.call("rm", { path }); },
    async rmdir(path, worker = "main") { const W = await get(worker); return W.call("rmdir", { path }); },
    // Stops whatever a worker is doing (cancel) and starts a fresh one.
    cancel(worker = "main") {
      const W = workers[worker]; if (!W) return;
      W.w.terminate();
      for (const p of W.pending.values()) p.reject(new Error("cancelled"));
      delete workers[worker];
    },
    warmUp() { get("quick"); },
  };
})();
