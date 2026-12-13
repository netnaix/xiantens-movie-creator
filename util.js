const APP_NAME = "Xianten's Movie Creator";
// Small helpers shared by every part of the page.
const $ = (id) => document.getElementById(id);
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; };
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function fileUrl(p) {
  if (!p) return "";
  if (window.api && api.url) return api.url(p);      // web version: the browser's own file links
  return "file:///" + encodeURI(p.replace(/\\/g, "/")).replace(/#/g, "%23").replace(/\?/g, "%3F");
}

// 0:01:20.00 — the same style the classic editor used.
function fmtTime(t) {
  t = Math.max(0, t || 0);
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = Math.floor(t % 60), cs = Math.floor((t * 100) % 100);
  return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(cs).padStart(2, "0")}`;
}
function fmtShort(t) {
  const m = Math.floor(t / 60), s = Math.floor(t % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

function setStatus(msg) { $("statusbar").textContent = msg || "Ready"; }

// Native Windows message boxes (same look as the classic app's prompts).
async function msgBox(message, { type = "info", buttons = ["OK"], detail, defaultId = 0, cancelId } = {}) {
  const r = await api.message({ type, message, detail, buttons, defaultId, cancelId: cancelId ?? buttons.length - 1 });
  return r.response;
}
