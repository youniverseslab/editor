// Editor de vídeo · vista previa: mover y escalar capas con el dedo o el ratón
import "./linea-tiempo-gestos.js";
import { boxes, canvas, requestDraw } from "./vista-previa.js";
import { clamp } from "./utilidades.js";
import { commit, engine, project, sel, selClips, select, setSelection } from "./estado.js";
import { findClip } from "../model.js";
import { handlePoints, handleSize } from "../render.js";
import { renderPanel, showPanel } from "./ajustes.js";

// ---------- interacción con la vista previa ----------
// Arrastra para mover, tira de las esquinas (o pellizca, o usa la rueda) para cambiar el tamaño.
const pointers = new Map();
let pv = null;
function canvasPoint(e) {
  const rect = canvas.getBoundingClientRect();
  const k = canvas.width / rect.width;
  return { x: (e.clientX - rect.left) * k, y: (e.clientY - rect.top) * k, k, rect };
}
const insideBox = (b, p) => p.x >= b.box.x && p.x <= b.box.x + b.box.w && p.y >= b.box.y && p.y <= b.box.y + b.box.h;
function cornerAt(p) {
  if (sel.size !== 1) return null;
  const b = boxes.find((x) => sel.has(x.id));
  if (!b) return null;
  const r = handleSize(canvas.width, canvas.height) * 1.3;
  return handlePoints(b.box, canvas.width, canvas.height).find((q) => Math.hypot(q.x - p.x, q.y - p.y) <= r) ? b : null;
}
const targetOf = (c) => ({ c, ox: c.x || 0, oy: c.y || 0, oz: c.kind === "text" ? c.size : c.zoom || 1 });
function scaleTargets(k) {
  for (const t of pv.targets) {
    if (t.c.kind === "text") t.c.size = clamp(t.oz * k, 0.02, 0.3);
    else t.c.zoom = clamp(t.oz * k, 0.05, 6);
  }
}

canvas.addEventListener("pointerdown", (e) => {
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (engine.playing) engine.pause();
  const p = canvasPoint(e);
  if (pointers.size === 1) {
    const corner = cornerAt(p);
    if (corner) {
      const f = findClip(project, corner.id);
      const cx = corner.box.x + corner.box.w / 2, cy = corner.box.y + corner.box.h / 2;
      pv = { mode: "scale", targets: [targetOf(f.clip)], cx, cy, d0: Math.max(4, Math.hypot(p.x - cx, p.y - cy)), moved: false };
      return;
    }
    const hit = boxes.find((b) => sel.has(b.id) && insideBox(b, p)) || [...boxes].reverse().find((b) => insideBox(b, p));
    const f = hit && findClip(project, hit.id);
    if (!f) { if (sel.size) setSelection([]); pv = null; return; }
    let targets;
    if (sel.has(f.clip.id) && sel.size > 1) {
      targets = selClips().map((x) => x.clip).filter((c) => c.kind !== "audio" && c.kind !== "adjust").map(targetOf);
    } else {
      if (!(sel.size === 1 && sel.has(f.clip.id))) select(f.clip.id);
      targets = [targetOf(f.clip)];
    }
    pv = { mode: "move", targets, x: e.clientX, y: e.clientY, w: p.rect.width, h: p.rect.height, moved: false };
  } else if (pointers.size === 2 && pv) {
    const [a, b] = [...pointers.values()];
    pv.mode = "pinch";
    pv.dist0 = Math.hypot(a.x - b.x, a.y - b.y) || 1;
    pv.targets.forEach((t) => { t.oz = t.c.kind === "text" ? t.c.size : t.c.zoom || 1; });
  }
});
canvas.addEventListener("pointermove", (e) => {
  if (!pointers.has(e.pointerId)) {
    // Cursor orientativo con ratón.
    if (e.pointerType === "mouse") { const p = canvasPoint(e); canvas.style.cursor = cornerAt(p) ? "nwse-resize" : boxes.some((b) => insideBox(b, p)) ? "move" : "default"; }
    return;
  }
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (!pv) return;
  if (pv.mode === "pinch" && pointers.size >= 2) {
    const [a, b] = [...pointers.values()];
    scaleTargets(Math.hypot(a.x - b.x, a.y - b.y) / pv.dist0);
    pv.moved = true;
  } else if (pv.mode === "scale") {
    const p = canvasPoint(e);
    scaleTargets(Math.max(4, Math.hypot(p.x - pv.cx, p.y - pv.cy)) / pv.d0);
    pv.moved = true;
  } else if (pv.mode === "move") {
    const dx = (e.clientX - pv.x) / pv.w, dy = (e.clientY - pv.y) / pv.h;
    if (Math.abs(dx) + Math.abs(dy) > 0.004) pv.moved = true;
    for (const t of pv.targets) {
      if (t.c.kind === "text") {
        let nx = clamp(t.ox + dx, 0.02, 0.98);
        if (pv.targets.length === 1 && Math.abs(nx - 0.5) < 0.02) nx = 0.5; // se ajusta al centro
        t.c.x = nx; t.c.y = clamp(t.oy + dy, 0.02, 0.98);
      } else {
        t.c.x = clamp(t.ox + dx, -2, 2); t.c.y = clamp(t.oy + dy, -2, 2);
        if (pv.targets.length === 1) { if (Math.abs(t.c.x) < 0.015) t.c.x = 0; if (Math.abs(t.c.y) < 0.015) t.c.y = 0; }
      }
    }
  }
  requestDraw();
});
function endPv(e) {
  pointers.delete(e.pointerId);
  if (pointers.size === 0 && pv) {
    if (pv.moved) { commit(); renderPanel(); }
    pv = null;
  } else if (pv && pointers.size === 1 && pv.mode === "pinch") {
    const q = [...pointers.values()][0];
    pv.mode = "move"; pv.x = q.x; pv.y = q.y;
    pv.targets.forEach((t) => { t.ox = t.c.x || 0; t.oy = t.c.y || 0; });
  }
}
canvas.addEventListener("pointerup", endPv);
canvas.addEventListener("pointercancel", endPv);
canvas.addEventListener("dblclick", () => sel.size && showPanel(true));
let wheelTimer = 0;
canvas.addEventListener("wheel", (e) => {
  const targets = selClips().map((x) => x.clip).filter((c) => c.kind !== "audio" && c.kind !== "adjust");
  if (!targets.length) return;
  e.preventDefault();
  const k = Math.exp(-e.deltaY * 0.0015);
  for (const c of targets) {
    if (c.kind === "text") c.size = clamp(c.size * k, 0.02, 0.3);
    else c.zoom = clamp((c.zoom || 1) * k, 0.05, 6);
  }
  requestDraw();
  clearTimeout(wheelTimer);
  wheelTimer = setTimeout(() => { commit(); renderPanel(); }, 350);
}, { passive: false });
