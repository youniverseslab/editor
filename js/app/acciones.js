// Editor de vídeo · acciones: dividir, duplicar, borrar, añadir texto y ajustes
import "./importar.js";
import { $, clamp, toast } from "./utilidades.js";
import { activeClip, baseTrack, clipEnd, clipLen, moveToNeighbor, newAdjust, normalize, totalDuration, trackFor, uid } from "../model.js";
import { canRecordScreen, chooseSource } from "./grabar.js";
import { commit, engine, findSel, project, redo, sel, selClips, select, setSel, setSelected, setSelection, undo } from "./estado.js";
import { pick } from "./importar.js";
import { renderAll } from "../app.js";
import { renderTimeline } from "./linea-tiempo.js";
import { showPanel } from "./ajustes.js";
import { startTour } from "./ejemplo.js";
import { zoom } from "./linea-tiempo-gestos.js";

// ---------- acciones ----------
function placeNew(kind, clip) {
  trackFor(project, kind, clip.start, clipLen(clip)).clips.push(clip);
  commit();
  renderTimeline();
  select(clip.id, true);
}

function addText() {
  const dur = totalDuration(project);
  const start = clamp(engine.time, 0, Math.max(0, dur - 0.5));
  placeNew("text", {
    id: uid(), kind: "text", text: window.yvTr ? window.yvTr("Tu texto") : "Tu texto", start, dur: dur ? clamp(dur - start, 1, 3) : 3,
    size: project.format === "16:9" ? 0.09 : 0.075, color: "#ffffff", style: "outline", font: "sans", bold: true,
    x: 0.5, y: project.format === "9:16" ? 0.7 : 0.78, align: "center", fade: true,
  });
  setTimeout(() => { const ta = $("#panel-body textarea"); if (ta) { ta.focus(); ta.select(); } }, 250);
}

function addAdjust() {
  const dur = totalDuration(project);
  if (!dur) { toast("Añade primero un vídeo o una foto."); return; }
  const start = clamp(engine.time, 0, Math.max(0, dur - 0.5));
  placeNew("adjust", newAdjust(start, Math.max(1, dur - start), "warm"));
}

function splitClip(f, t) {
  const c = f.clip, b = { ...c, id: uid(), start: t };
  if (c.kind === "video" || c.kind === "audio") {
    const cut = c.in + (t - c.start);
    c.out = cut; b.in = cut;
    if (c.kind === "audio") { c.fadeOut = 0; b.fadeIn = 0; } else { c.aFadeOut = 0; b.aFadeIn = 0; c.vFadeOut = 0; b.vFadeIn = 0; }
  } else {
    b.dur = clipEnd(c) - t; c.dur = t - c.start;
  }
  f.track.clips.splice(f.track.clips.indexOf(c) + 1, 0, b);
  return b.id;
}
const contains = (c, t) => t > c.start + 0.05 && t < clipEnd(c) - 0.05;

function splitAtPlayhead() {
  const t = engine.time;
  let targets = selClips().filter((f) => contains(f.clip, t));
  if (!targets.length) {
    const base = baseTrack(project);
    const c = activeClip(base, t);
    if (c && contains(c, t)) targets = [{ clip: c, track: base }];
  }
  if (!targets.length) { toast("Coloca la línea blanca dentro de un clip para dividirlo."); return; }
  const news = targets.map((f) => splitClip(f, t));
  setSel(new Set(news)); setSelected(news.length === 1 ? { id: news[0] } : null);
  commit();
  renderAll();
  if (news.length > 1) toast(`${news.length} clips divididos.`);
}

function deleteSelected() {
  const list = selClips();
  if (!list.length) { toast("Toca un clip para seleccionarlo."); return; }
  for (const f of list) f.track.clips = f.track.clips.filter((c) => c !== f.clip);
  setSel(new Set()); setSelected(null);
  commit();
  engine.seek(Math.min(engine.time, totalDuration(project)));
  showPanel(false);
  renderAll();
  if (list.length > 1) toast(`${list.length} clips eliminados.`);
}

function duplicateSelected() {
  if (sel.size > 1) {
    const ids = [];
    for (const f of selClips()) {
      const copy = { ...f.clip, id: uid(), start: clipEnd(f.clip) };
      if (f.track.main) f.track.clips.splice(f.track.clips.indexOf(f.clip) + 1, 0, copy);
      else trackFor(project, f.track.kind, copy.start, clipLen(copy)).clips.push(copy);
      ids.push(copy.id);
    }
    commit(); setSelection(ids); renderAll(); toast(`${ids.length} clips duplicados.`);
    return;
  }
  const f = findSel();
  if (!f) return;
  const copy = { ...f.clip, id: uid(), start: clipEnd(f.clip) };
  if (f.track.main) f.track.clips.splice(f.index + 1, 0, copy);
  else trackFor(project, f.track.kind, copy.start, clipLen(copy)).clips.push(copy);
  setSel(new Set([copy.id])); setSelected({ id: copy.id });
  commit();
  renderAll();
}

function moveMain(dir) {
  const f = findSel();
  if (!f || !f.track.main) return;
  const arr = f.track.clips, i = f.index, j = i + dir;
  if (j < 0 || j >= arr.length) return;
  [arr[i], arr[j]] = [arr[j], arr[i]];
  commit();
  engine.seek(f.clip.start);
  renderAll();
}

function layerMove(dir) {
  const f = findSel();
  if (!f) return;
  const audio = f.track.kind === "audio";
  if (f.track.main) {
    if (dir > 0) { toast("La pista principal ya es la más baja de vídeo."); return; }
    // de la pista principal a una capa de encima, en el mismo instante
    const c = f.clip, start = c.start, len = clipLen(c);
    f.track.clips = f.track.clips.filter((x) => x !== c);
    normalize(project);
    const target = trackFor(project, "video", start, len, c.id);
    target.clips.push({ ...c, start });
    commit(); renderAll(); toast("Pasado a una capa encima de la pista principal.");
    return;
  }
  if (moveToNeighbor(project, f.clip.id, dir)) { commit(); renderAll(); toast(dir < 0 ? (audio ? "Subido a la pista de arriba." : "Subido a la capa de arriba.") : (audio ? "Bajado a la pista de abajo." : "Bajado a la capa de abajo.")); }
  else toast(dir < 0 ? (audio ? "Ya está en la pista de audio más alta." : "Ya está en la capa más alta.") : (audio ? "Ya está en la pista de audio más baja." : "Ya está en la capa más baja."));
}

$("#tools").addEventListener("click", (e) => {
  const b = e.target.closest("button"); if (!b) return;
  const act = b.dataset.act;
  if (act === "add") pick("main");
  else if (act === "layer") chooseSource("layer");
  else if (act === "music") chooseSource("music");
  else if (act === "text") addText();
  else if (act === "color") addAdjust();
  else if (act === "split") splitAtPlayhead();
  else if (act === "dup") { if (sel.size) duplicateSelected(); else toast("Toca un clip para duplicarlo."); }
  else if (act === "delete") deleteSelected();
  else if (act === "settings") { if (sel.size) showPanel(true); else toast("Toca un clip para ver sus ajustes."); }
});
$("#btn-empty-add").addEventListener("click", () => pick("main"));
$("#btn-tour").addEventListener("click", startTour);
if ($("#menu-screen") && !canRecordScreen()) $("#menu-screen").hidden = true;
$("#btn-play").addEventListener("click", () => (engine.playing ? engine.pause() : engine.play()));
$("#btn-undo").addEventListener("click", undo);
$("#btn-redo").addEventListener("click", redo);
$("#btn-zoom-in").addEventListener("click", () => zoom(1.5));

export { addAdjust, addText, deleteSelected, duplicateSelected, layerMove, moveMain, splitAtPlayhead, splitClip };
