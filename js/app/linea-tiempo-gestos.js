// Editor de vídeo · línea de tiempo: arrastrar, recortar, seleccionar y zoom
import "./linea-tiempo.js";
import { $, clamp, fmt, h, snapFrame, toast } from "./utilidades.js";
import { clipEnd, clipLen, findClip, totalDuration, trackFor } from "../model.js";
import { commit, engine, pps, project, sel, selClips, select, setPps, setSelection, toggleInSelection } from "./estado.js";
import { inner, renderTimeline, tl } from "./linea-tiempo.js";
import { media } from "../engine.js";
import { renderPanel } from "./ajustes.js";
import { requestDraw } from "./vista-previa.js";
import { updateButtons } from "./reproduccion.js";

// ---------- interacción con la línea de tiempo ----------
// · Toca un clip para seleccionarlo; con Mayús/Ctrl (o mantén pulsado en el móvil) añades más.
// · Con el ratón, arrastra en una zona vacía para seleccionar varios clips con un rectángulo.
// · Arrastra un clip seleccionado para moverlo (todos los seleccionados se mueven juntos).
// · Arrastra las asas finas de los extremos para recortar; se imantan a la línea blanca y a otros clips.
let drag = null, longTimer = 0, lastTap = { id: null, t: 0 };
let multiMode = false; // en el móvil, tras mantener pulsado, cada toque añade o quita clips
const SNAP_PX = 10;
const tip = $("#tl-tip");
function showTip(text) { tip.textContent = text; tip.hidden = false; }
function nodeOf(id) { return inner.querySelector(`.clip[data-id="${id}"]`); }

function snapTargets(exceptId) {
  const ts = [0, drag ? drag.t0Time : engine.time];
  for (const tr of project.tracks) for (const c of tr.clips) if (c.id !== exceptId) ts.push(c.start, clipEnd(c));
  for (const mk of project.markers || []) ts.push(mk.t);
  return ts;
}
function snapDelta(origEdge, d, exceptId) {
  const edge = origEdge + d;
  let best = null;
  for (const t of snapTargets(exceptId)) if (Math.abs(t - edge) * pps < SNAP_PX && (best === null || Math.abs(t - edge) < Math.abs(best - edge))) best = t;
  if (best !== null) {
    if (!drag.snapped) { drag.snapped = true; try { navigator.vibrate && navigator.vibrate(8); } catch {} }
    return best - origEdge;
  }
  drag.snapped = false;
  return d;
}

inner.addEventListener("pointerdown", (e) => {
  if (e.target.closest(".th")) return;
  const clipNode = e.target.closest(".clip");
  const handle = e.target.closest(".h");
  drag = { x: e.clientX, y: e.clientY, moved: false, clipNode, mode: "tap", pointerId: e.pointerId,
    mouse: e.pointerType === "mouse", add: e.shiftKey || e.ctrlKey || e.metaKey, t0Time: engine.time };
  if (!clipNode) {
    if (drag.mouse && e.button === 0) {
      drag.mode = "marquee";
      drag.base = drag.add ? new Set(sel) : new Set();
      drag.box = h("div", { class: "marquee" });
      inner.append(drag.box);
      inner.setPointerCapture(e.pointerId);
      e.preventDefault();
    }
    return;
  }
  const f = findClip(project, clipNode.dataset.id);
  if (!f) return;
  const isSel = sel.has(f.clip.id);
  Object.assign(drag, { f, c: f.clip, orig: { ...f.clip }, mainStart: f.track.main ? f.clip.start : null });
  if (handle && isSel && sel.size === 1) drag.mode = handle.classList.contains("l") ? "l" : "r";
  else if (isSel && !drag.add) {
    const group = selClips().filter((x) => !x.track.main);
    if (group.length && !f.track.main) { drag.mode = "move"; drag.group = group.map((x) => ({ c: x.clip, os: x.clip.start, track: x.track })); }
  }
  if (drag.mode === "tap" && !drag.mouse) {
    clearTimeout(longTimer);
    longTimer = setTimeout(() => {
      if (!drag || drag.moved || drag.mode !== "tap") return;
      drag.longPressed = true;
      multiMode = true;
      try { navigator.vibrate && navigator.vibrate(15); } catch {}
      if (!sel.has(f.clip.id)) toggleInSelection(f.clip.id);
      toast(`${sel.size} seleccionado${sel.size > 1 ? "s" : ""} · toca otros clips para añadirlos`, 2200);
    }, 450);
  }
  if (drag.mode !== "tap") {
    e.preventDefault();
    clipNode.setPointerCapture(e.pointerId);
    if (engine.playing) engine.pause();
  }
});

inner.addEventListener("pointermove", (e) => {
  if (!drag || e.pointerId !== drag.pointerId) return;
  if (Math.abs(e.clientX - drag.x) > 6 || Math.abs(e.clientY - drag.y) > 6) { drag.moved = true; clearTimeout(longTimer); }
  if (!drag.moved) return;

  if (drag.mode === "marquee") {
    const r = inner.getBoundingClientRect();
    const x1 = Math.min(drag.x, e.clientX), x2 = Math.max(drag.x, e.clientX), y1 = Math.min(drag.y, e.clientY), y2 = Math.max(drag.y, e.clientY);
    Object.assign(drag.box.style, { left: x1 - r.left + "px", top: y1 - r.top + "px", width: x2 - x1 + "px", height: y2 - y1 + "px" });
    drag.hits = new Set(drag.base);
    for (const n of inner.querySelectorAll(".clip")) {
      const b = n.getBoundingClientRect();
      const hit = b.right > x1 && b.left < x2 && b.bottom > y1 && b.top < y2;
      if (hit) drag.hits.add(n.dataset.id);
      n.classList.toggle("sel", drag.hits.has(n.dataset.id));
      n.classList.toggle("multi", drag.hits.has(n.dataset.id));
    }
    // Desplaza la línea de tiempo si el rectángulo llega al borde.
    const tb = tl.getBoundingClientRect();
    if (e.clientX > tb.right - 30) tl.scrollLeft += 12; else if (e.clientX < tb.left + 80) tl.scrollLeft -= 12;
    return;
  }
  if (drag.mode === "tap") return;

  let d = (e.clientX - drag.x) / pps;
  const { c, orig: o } = drag;
  const main = drag.f.track.main;
  const m = media.get(c.mediaId);
  const hasMediaTime = c.kind === "video" || c.kind === "audio";
  const olen = clipLen(o);

  if (drag.mode === "move") {
    const minStart = Math.min(...drag.group.map((g) => g.os));
    d = Math.max(d, -minStart);
    if (drag.group.length === 1) {
      const dl = snapDelta(o.start, d, c.id), dr = snapDelta(o.start + olen, d, c.id);
      d = Math.abs(dl - d) <= Math.abs(dr - d) ? dl : dr;
      d = Math.max(d, -minStart);
    }
    for (const g of drag.group) {
      g.c.start = g.os + d;
      const n = nodeOf(g.c.id);
      if (n) n.style.left = tl.clientWidth / 2 + g.c.start * pps + "px";
    }
    showTip(`${drag.group.length > 1 ? drag.group.length + " clips · " : ""}empieza ${fmt(c.start)}`);
    if (drag.group.length === 1) {
      const row = document.elementFromPoint(e.clientX, e.clientY)?.closest(".track");
      inner.querySelectorAll(".track.drop").forEach((r) => r.classList.remove("drop"));
      const tr = row && project.tracks.find((x) => x.id === row.dataset.track);
      drag.targetTrack = tr && tr.kind === drag.f.track.kind && !tr.main && tr !== drag.f.track ? tr : null;
      if (drag.targetTrack) row.classList.add("drop");
    }
    requestDraw();
    return;
  }

  // Recorte
  if (drag.mode === "l") {
    if (!main) d = snapDelta(o.start, d, c.id);
    if (hasMediaTime) {
      const lo = main ? -o.in : -Math.min(o.in, o.start);
      const dd = clamp(d, lo, o.out - o.in - 0.1);
      c.in = o.in + dd;
      if (!main) c.start = o.start + dd;
    } else {
      const dd = clamp(d, main ? -Infinity : -o.start, o.dur - 0.1);
      c.dur = o.dur - dd;
      if (!main) c.start = o.start + dd;
    }
  } else {
    const edge0 = (main ? drag.mainStart : o.start) + olen;
    d = snapDelta(edge0, d, c.id);
    if (hasMediaTime) c.out = clamp(o.out + d, o.in + 0.1, m ? m.duration : o.out);
    else c.dur = Math.max(0.1, o.dur + d);
  }
  const n = drag.clipNode;
  n.style.left = tl.clientWidth / 2 + (main ? drag.mainStart : c.start) * pps + "px";
  n.style.width = Math.max(4, clipLen(c) * pps) + "px";
  showTip(`${drag.mode === "l" ? "Inicio" : "Final"} ${hasMediaTime ? fmt(drag.mode === "l" ? c.in : c.out) : fmt(clipLen(c))} · dura ${clipLen(c).toFixed(2)} s${drag.snapped ? " · ◆" : ""}`);
  // La vista previa muestra el fotograma del corte sin mover la línea de tiempo.
  if (c.kind === "video" || c.kind === "image") {
    const s0 = main ? drag.mainStart : c.start;
    engine.seek(drag.mode === "l" ? s0 + 0.001 : s0 + clipLen(c) - 0.03, { scroll: false });
  }
  requestDraw();
});

function endDrag(e) {
  if (!drag || e.pointerId !== drag.pointerId) return;
  clearTimeout(longTimer);
  const d = drag; drag = null;
  tip.hidden = true;
  inner.querySelectorAll(".track.drop").forEach((r) => r.classList.remove("drop"));
  if (d.mode === "marquee") {
    d.box.remove();
    if (d.moved) setSelection(d.hits || d.base);
    else { if (!d.add && sel.size) setSelection([]); seekFromEvent(e); }
    return;
  }
  if (d.mode !== "tap") {
    if (d.moved) {
      if (d.mode === "move") {
        const single = d.group.length === 1;
        for (const g of d.group) {
          const c = g.c;
          let target = single && d.targetTrack ? d.targetTrack : g.track;
          const clash = target.clips.some((x) => x !== c && x.start < clipEnd(c) - 1e-6 && clipEnd(x) > c.start + 1e-6);
          if (clash) target = trackFor(project, g.track.kind, c.start, clipLen(c), c.id);
          if (target !== g.track) { g.track.clips = g.track.clips.filter((x) => x !== c); target.clips.push(c); }
        }
      } else {
        engine.seek(d.t0Time, { scroll: false });
        if (!d.f.track.main) {
          const c = d.c, tr = d.f.track;
          if (tr.clips.some((x) => x !== c && x.start < clipEnd(c) - 1e-6 && clipEnd(x) > c.start + 1e-6)) {
            const target = trackFor(project, tr.kind, c.start, clipLen(c), c.id);
            tr.clips = tr.clips.filter((x) => x !== c); target.clips.push(c);
          }
        }
      }
      commit(); renderTimeline(); renderPanel();
    }
    return;
  }
  if (e.type === "pointercancel" || d.moved || d.longPressed) return;
  if (d.clipNode) {
    const id = d.clipNode.dataset.id;
    if (d.add || (!d.mouse && (sel.size > 1 || multiMode))) { toggleInSelection(id); return; }
    const now = performance.now();
    const dbl = lastTap.id === id && now - lastTap.t < 350;
    lastTap = { id, t: now };
    select(id, dbl);
  } else { if (sel.size) setSelection([]); seekFromEvent(e); }
}
/** Lleva el cursor al punto de la línea de tiempo donde se ha hecho clic (o al marcador tocado). */
function seekFromEvent(e) {
  if (e.type === "pointercancel") return;
  const mkEl = e.target.closest && e.target.closest(".mk");
  const mk = mkEl && (project.markers || []).find((m) => m.id === mkEl.dataset.mk);
  let t;
  if (mk) t = mk.t;
  else {
    const x = e.clientX - inner.getBoundingClientRect().left - tl.clientWidth / 2;
    t = snapFrame(clamp(x / pps, 0, totalDuration(project)));
  }
  if (engine.playing) engine.pause();
  engine.seek(t);
  updateButtons();
}
// clic derecho en un marcador: quitarlo
$("#ruler").addEventListener("contextmenu", (e) => {
  const mkEl = e.target.closest(".mk"); if (!mkEl) return;
  e.preventDefault();
  project.markers = (project.markers || []).filter((m) => m.id !== mkEl.dataset.mk);
  commit(); renderTimeline(); toast("Marcador quitado.");
});
inner.addEventListener("pointerup", endDrag);
inner.addEventListener("pointercancel", endDrag);
tl.addEventListener("wheel", (e) => {
  if (e.ctrlKey || e.metaKey) { e.preventDefault(); zoom(e.deltaY < 0 ? 1.25 : 0.8); }
  else if (!e.shiftKey && Math.abs(e.deltaY) > Math.abs(e.deltaX) && tl.scrollHeight <= tl.clientHeight + 2) { e.preventDefault(); tl.scrollLeft += e.deltaY; }
}, { passive: false });

function zoom(k) {
  setPps(clamp(pps * k, 6, 1200));
  renderTimeline();
}
function fitZoom() {
  const dur = totalDuration(project);
  if (dur > 0) setPps(clamp((tl.clientWidth * 0.8) / dur, 6, 160));
}

// para cambiar estas variables desde otros módulos
function setMultiMode(v) { multiMode = v; }

export { fitZoom, setMultiMode, zoom };
