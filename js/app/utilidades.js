// Secuencia · utilidades: formato de tiempo, avisos y ayudas
import "../webmfix.js";
import "../render.js";
import "../engine.js";
import "../export.js";
import "../export-fast.js";
import "../gl.js";
import "../store.js";
import "../tour.js";
import "../audio.js";
import "../model.js";

// ---------- utilidades ----------
const $ = (s) => document.querySelector(s);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const fmt = (t) => {
  t = Math.max(0, t || 0);
  const m = Math.floor(t / 60), s = t - m * 60;
  return `${String(m).padStart(2, "0")}:${s.toFixed(1).padStart(4, "0")}`;
};
const FPS = 30;
const timeEl = document.getElementById("time"); // el reloj (se sustituye por un campo mientras se escribe)
/** mm:ss:ff (minutos, segundos y fotograma a 30 por segundo) */
const fmtF = (t) => {
  const fr = Math.max(0, Math.round((t || 0) * FPS));
  const m = Math.floor(fr / (60 * FPS)), s = Math.floor(fr / FPS) % 60, f = fr % FPS;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}:${String(f).padStart(2, "0")}`;
};
/** Entiende «1:23:15» (m:s:f), «1:23» o «1:23.5» (m:s), «83.5» (segundos) y «45f» (fotogramas). */
function parseTime(str) {
  const v = String(str).trim().replace(",", ".");
  if (!v) return null;
  let m;
  if ((m = /^(\d+)\s*f$/i.exec(v))) return +m[1] / FPS;
  const parts = v.split(/[:'"]/).map((x) => x.trim());
  if (parts.some((x) => x === "" || isNaN(+x))) return null;
  if (parts.length === 3) return +parts[0] * 60 + +parts[1] + Math.min(+parts[2], FPS - 1) / FPS;
  if (parts.length === 2) return +parts[0] * 60 + +parts[1];
  if (parts.length === 1) return +parts[0];
  return null;
}
const snapFrame = (t) => Math.round(t * FPS) / FPS;
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className = v;
    else if (k === "style") el.style.cssText = v;
    else if (k in el && k !== "list") el[k] = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) el.append(k.nodeType ? k : document.createTextNode(k));
  return el;
}
/** Icono de la interfaz: los dibujos están al principio de index.html (<symbol id="i-…">). */
function ic(name) {
  const NS = "http://www.w3.org/2000/svg", s = document.createElementNS(NS, "svg"), u = document.createElementNS(NS, "use");
  s.setAttribute("class", "ic"); s.setAttribute("aria-hidden", "true");
  u.setAttribute("href", "#i-" + name);
  s.append(u);
  return s;
}
let toastTimer;
function toast(msg, ms = 2600) {
  const t = $("#toast");
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), ms);
}
const isDesktop = () => matchMedia("(min-width: 900px) and (min-height: 560px)").matches;

export { $, FPS, clamp, fmt, fmtF, h, ic, isDesktop, parseTime, snapFrame, timeEl, toast };
