// Editor de vídeo · importar archivos
import "./vista-previa-gestos.js";
import { $, clamp, toast } from "./utilidades.js";
import { FORMATS } from "../render.js";
import { activeClip, baseTrack, clipLen, normalize, totalDuration, trackFor, uid } from "../model.js";
import { commit, engine, project, saveWarned, select, setSaveWarned } from "./estado.js";
import { fitZoom } from "./linea-tiempo-gestos.js";
import { kindOf, loadMedia } from "../engine.js";
import { renderAll } from "../app.js";
import * as store from "../store.js";

// ---------- importar archivos ----------
const inputs = { main: "#file-media", layer: "#file-layer", music: "#file-music" };
function pick(target) { $(inputs[target]).click(); }
for (const [target, sel] of Object.entries(inputs)) {
  $(sel).addEventListener("change", (e) => { addFiles([...e.target.files], target); e.target.value = ""; });
}

async function importOne(file, knownDuration) {
  const kind = kindOf(file);
  if (!kind) { toast(`«${file.name}» no es un formato compatible.`); return null; }
  const id = uid();
  let rec;
  try { rec = await loadMedia({ id, name: file.name, kind, blob: file, duration: knownDuration }); }
  catch { toast(`Este navegador no puede abrir «${file.name}».`, 4000); return null; }
  project.media.push({ id, name: file.name, kind });
  store.putMedia({ id, name: file.name, kind, blob: file }).catch(() => {
    if (!saveWarned) { setSaveWarned(true); toast("Sin espacio para guardar una copia: si recargas la página perderás el proyecto.", 5000); }
  });
  return rec;
}

const visualDefaults = (kind) => ({ kind, zoom: 1, x: 0, y: 0, opacity: 1, blend: "source-over", vFadeIn: 0, vFadeOut: 0, volume: 1, muted: false, aFadeIn: 0, aFadeOut: 0 });

async function addFiles(files, target) {
  if (!files.length) return;
  toast(files.length > 1 ? `Cargando ${files.length} archivos…` : "Cargando…", 60000);
  store.requestPersist();
  const t = engine.time;
  const base = baseTrack(project);
  const cur = activeClip(base, t);
  let insertAt = cur ? base.clips.indexOf(cur) + 1 : base.clips.length;
  let layerStart = t;
  let first = null, added = 0;
  const wasEmpty = totalDuration(project) === 0;
  for (const file of files) {
    let kind = kindOf(file);
    const asAudio = target === "music" || kind === "audio";
    const rec = await importOne(file);
    if (!rec) continue;
    kind = rec.kind;
    let clip;
    if (asAudio) {
      const dur = totalDuration(project);
      const start = dur > 0 ? clamp(t, 0, Math.max(0, dur - 0.5)) : 0;
      const room = dur > 0 ? Math.max(1, dur - start) : rec.duration;
      clip = { id: uid(), kind: "audio", mediaId: rec.id, start, in: 0, out: Math.min(rec.duration, room), volume: 0.8, muted: false, fadeIn: 0, fadeOut: 1.5 };
      trackFor(project, "audio", clip.start, clipLen(clip)).clips.push(clip);
    } else if (target === "layer") {
      clip = { id: uid(), mediaId: rec.id, ...visualDefaults(kind), start: layerStart, fit: "contain", bg: "none", zoom: 0.55 };
      if (kind === "image") clip.dur = 3; else { clip.in = 0; clip.out = rec.duration; }
      trackFor(project, "video", clip.start, clipLen(clip)).clips.push(clip);
      layerStart += clipLen(clip);
    } else {
      const fm = FORMATS[project.format];
      const ratio = rec.w && rec.h ? (rec.w / rec.h) / (fm.w / fm.h) : 1;
      // Siempre encajado dentro del marco; el usuario lo agranda o lo mueve si quiere.
      clip = { id: uid(), mediaId: rec.id, ...visualDefaults(kind), start: 0, fit: "contain", bg: ratio > 0.97 && ratio < 1.03 ? "black" : "blur" };
      if (kind === "image") clip.dur = 3; else { clip.in = 0; clip.out = rec.duration; }
      base.clips.splice(insertAt++, 0, clip);
    }
    first = first || clip;
    added++;
  }
  $("#toast").hidden = true;
  if (!added) return;
  normalize(project);
  if (wasEmpty) fitZoom();
  commit();
  if (first.kind !== "audio") engine.seek(first.start);
  select(first.id);
  renderAll();
}

window.addEventListener("dragover", (e) => e.preventDefault());
window.addEventListener("drop", (e) => {
  e.preventDefault();
  const files = [...(e.dataTransfer?.files || [])];
  if (files.length) addFiles(files, "main");
});

export { addFiles, importOne, pick, visualDefaults };
