// Editor de vídeo · controles de reproducción, marcadores y reloj
import "./acciones.js";
import { $, FPS, clamp, fmtF, h, parseTime, snapFrame, timeEl, toast } from "./utilidades.js";
import { addText, deleteSelected, duplicateSelected, layerMove, splitAtPlayhead } from "./acciones.js";
import { commit, engine, project, redo, redoStack, sel, select, setSelection, undo, undoStack } from "./estado.js";
import { layoutPreview } from "./vista-previa.js";
import { renderTimeline, tl } from "./linea-tiempo.js";
import { totalDuration, uid } from "../model.js";
import { zoom } from "./linea-tiempo-gestos.js";

// ---------- controles de reproducción, marcadores y reloj ----------
const goTo = (t) => { if (engine.playing) engine.pause(); engine.seek(snapFrame(clamp(t, 0, totalDuration(project)))); updateButtons(); };
$("#btn-start").addEventListener("click", () => goTo(0));
$("#btn-end").addEventListener("click", () => goTo(totalDuration(project)));
$("#btn-prev").addEventListener("click", () => goTo(snapFrame(engine.time) - 1 / FPS));
$("#btn-next").addEventListener("click", () => goTo(snapFrame(engine.time) + 1 / FPS));
function markerAt(t) { return (project.markers || []).find((m) => Math.abs(m.t - t) < 0.5 / FPS); }
function markerBtnState() { const b = $("#btn-marker"); if (b) b.classList.toggle("on", !!markerAt(snapFrame(engine.time))); }
function toggleMarker() {
  if (!totalDuration(project)) return;
  const t = snapFrame(engine.time);
  project.markers = project.markers || [];
  const ex = markerAt(t);
  if (ex) { project.markers = project.markers.filter((m) => m !== ex); toast("Marcador quitado."); }
  else { project.markers.push({ id: uid(), t }); project.markers.sort((a, b) => a.t - b.t); toast("Marcador añadido."); }
  commit(); renderTimeline(); markerBtnState();
}
function jumpMarker(dir) {
  const t = engine.time, list = project.markers || [];
  const m = dir > 0 ? list.find((x) => x.t > t + 0.5 / FPS) : [...list].reverse().find((x) => x.t < t - 0.5 / FPS);
  if (m) goTo(m.t);
}
$("#btn-marker").addEventListener("click", toggleMarker);
// reloj: escribir un instante exacto
timeEl.addEventListener("click", () => {
  const btn = timeEl;
  if (engine.playing) engine.pause();
  const inp = h("input", { class: "time-edit", value: fmtF(engine.time), inputmode: "decimal", "aria-label": "Ir a un instante exacto", title: "mm:ss:ff · también 1:30, 12.5 o 45f" });
  let done = false;
  const finish = (ok) => {
    if (done) return; done = true;
    if (ok) { const t = parseTime(inp.value); if (t == null) toast("No entiendo ese tiempo. Escribe minutos:segundos:fotogramas, por ejemplo 00:12:15."); else goTo(t); }
    inp.replaceWith(btn); btn.textContent = fmtF(engine.time);
  };
  inp.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter") finish(true); else if (e.key === "Escape") finish(false); });
  inp.addEventListener("blur", () => finish(true));
  btn.replaceWith(inp); inp.focus(); inp.select();
});
// pellizcar con dos dedos en las pistas para acercar o alejar
{
  let pinch = null;
  const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  tl.addEventListener("touchstart", (e) => { if (e.touches.length === 2) pinch = { d: dist(e.touches) }; }, { passive: true });
  tl.addEventListener("touchmove", (e) => {
    if (!pinch || e.touches.length !== 2) return;
    e.preventDefault();
    const d = dist(e.touches);
    if (Math.abs(d / pinch.d - 1) > 0.06) { zoom(d / pinch.d); pinch.d = d; }
  }, { passive: false });
  tl.addEventListener("touchend", () => { pinch = null; });
}
$("#btn-zoom-out").addEventListener("click", () => zoom(1 / 1.5));

$("#formats").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-format]"); if (!b) return;
  project.format = b.dataset.format;
  commit();
  renderFormats();
  layoutPreview();
});
function renderFormats() {
  for (const b of $("#formats").children) b.setAttribute("aria-checked", b.dataset.format === project.format);
}

function updateButtons() {
  $("#btn-undo").disabled = !undoStack.length;
  $("#btn-redo").disabled = !redoStack.length;
  const has = totalDuration(project) > 0;
  $("#btn-play").disabled = !has;
  $("#btn-export").disabled = !has;
  const tools = $("#tools");
  tools.querySelector('[data-act="delete"]').disabled = !sel.size;
  tools.querySelector('[data-act="dup"]').disabled = !sel.size;
  tools.querySelector('[data-act="settings"]').disabled = !sel.size;
  tools.querySelector('[data-act="color"]').disabled = !has;
  tools.querySelector('[data-act="split"]').disabled = !has;
}

window.addEventListener("keydown", (e) => {
  if (e.target.matches("input, textarea, select")) return;
  const mod = e.ctrlKey || e.metaKey;
  if (e.code === "Space") { e.preventDefault(); engine.playing ? engine.pause() : engine.play(); }
  else if (mod && e.key.toLowerCase() === "z") { e.preventDefault(); e.shiftKey ? redo() : undo(); }
  else if (mod && e.key.toLowerCase() === "y") { e.preventDefault(); redo(); }
  else if (mod && e.key.toLowerCase() === "d") { e.preventDefault(); duplicateSelected(); }
  else if (mod && e.key.toLowerCase() === "a") { e.preventDefault(); setSelection(project.tracks.flatMap((t) => t.clips.map((c) => c.id))); }
  else if (e.key === "Delete" || e.key === "Backspace") deleteSelected();
  else if (e.key.toLowerCase() === "s" && !mod) splitAtPlayhead();
  else if (e.key.toLowerCase() === "t" && !mod) addText();
  else if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) { e.preventDefault(); layerMove(e.key === "ArrowUp" ? -1 : 1); }
  else if (e.key === "ArrowLeft") goTo(snapFrame(engine.time) - (e.shiftKey ? 1 : 1 / FPS));
  else if (e.key === "ArrowRight") goTo(snapFrame(engine.time) + (e.shiftKey ? 1 : 1 / FPS));
  else if (e.key === "Home") { e.preventDefault(); goTo(0); }
  else if (e.key === "End") { e.preventDefault(); goTo(totalDuration(project)); }
  else if (e.key.toLowerCase() === "m" && !mod) toggleMarker();
  else if (e.key === "[") jumpMarker(-1);
  else if (e.key === "]") jumpMarker(1);
  else if (e.key === "Escape") select(null);
});

export { markerBtnState, renderFormats, updateButtons };
