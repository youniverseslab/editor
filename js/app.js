// Secuencia (YOUNIVERSES Lab) · editor de vídeo por capas en el navegador · arranque (los demás módulos están en js/app/)
import "./app/capturar.js";
import { $, toast } from "./app/utilidades.js";
import { FORMATS } from "./render.js";
import { addAdjust, addText, splitAtPlayhead, splitClip } from "./app/acciones.js";
import { addFiles } from "./app/importar.js";
import { baseTrack, migrate, normalize, totalDuration } from "./model.js";
import { canRecordScreen, openRecorder } from "./app/grabar.js";
import { captureFrame } from "./app/capturar.js";
import { commit, engine, project, select, setLastSnap, setProject } from "./app/estado.js";
import { exportProject } from "./export.js";
import { fitZoom } from "./app/linea-tiempo-gestos.js";
import { layoutPreview, requestDraw } from "./app/vista-previa.js";
import { loadExample, startTour } from "./app/ejemplo.js";
import { loadMedia, media } from "./engine.js";
import { mixdown, soundingClips } from "./audio.js";
import { openTranscribe } from "./app/transcribir.js";
import { renderFormats, updateButtons } from "./app/reproduccion.js";
import { renderPanel } from "./app/ajustes.js";
import { renderTimeline } from "./app/linea-tiempo.js";
import * as store from "./store.js";

// ---------- arranque ----------
function renderAll() {
  renderFormats();
  renderTimeline();
  renderPanel();
  updateButtons();
  requestDraw();
}

new ResizeObserver(() => { layoutPreview(); renderTimeline(); }).observe(document.body);
window.addEventListener("orientationchange", () => setTimeout(() => { layoutPreview(); renderTimeline(); }, 300));

// La fuente «Moderna» de los textos es Inter (la trae el kit): se carga antes de dibujar, para que el lienzo no use otra.
async function loadFonts() {
  if (!document.fonts) return;
  const all = Promise.all(["500 20px Inter", "800 20px Inter"].map((f) => document.fonts.load(f, "Añ"))).catch(() => {});
  await Promise.race([all, new Promise((r) => setTimeout(r, 1500))]);
  all.then(requestDraw);
}

async function boot() {
  loadFonts();
  renderAll();
  layoutPreview();
  try {
    let saved = await store.loadProject();
    if (saved) {
      saved = migrate(saved);
      if (saved.media && saved.media.length) {
        toast("Recuperando tu proyecto…", 60000);
        const blobs = new Map((await store.allMedia()).map((r) => [r.id, r]));
        const ok = new Set();
        for (const m of saved.media) {
          const r = blobs.get(m.id);
          if (!r) continue;
          try { await loadMedia(r); ok.add(m.id); } catch {}
        }
        saved.media = saved.media.filter((m) => ok.has(m.id));
        for (const tr of saved.tracks) tr.clips = tr.clips.filter((c) => !c.mediaId || ok.has(c.mediaId));
      }
      setProject(normalize(saved));
    }
    setLastSnap(JSON.stringify(project));
    $("#toast").hidden = true;
    fitZoom();
  } catch (e) { console.warn(e); }
  engine.prepare();
  renderAll();
  layoutPreview();
  engine.seek(0);
  deepLink();
}
boot();

// Enlaces directos desde las páginas de cada función: ?formato=9:16, ?abrir=transcribir, ?grabar=pantalla|camara|micro
function deepLink() {
  const q = new URLSearchParams(location.search);
  if (![...q.keys()].length) return;
  const f = q.get("formato");
  if (f && FORMATS[f] && totalDuration(project) === 0) { project.format = f; commit(); renderAll(); layoutPreview(); }
  const g = q.get("grabar");
  if (g) openRecorder(g === "pantalla" ? (canRecordScreen() ? "screen" : "screen") : g === "micro" ? "mic" : "cam", g === "micro" ? null : baseTrack(project));
  if (q.get("abrir") === "transcribir") {
    if (soundingClips(project).length) openTranscribe("all");
    else toast(window.yvTr ? window.yvTr("Añade un vídeo con voz y luego usa ⋯ → «Transcribir a subtítulos».") : "Añade un vídeo con voz y luego usa ⋯ → «Transcribir a subtítulos».", 6000);
  }
  history.replaceState(null, "", location.pathname + location.hash); // que no se repita al recargar
}

// Para pruebas automáticas.
window.__yv = {
  get project() { return project; }, engine, addFiles, startTour, loadExample, splitAtPlayhead, addText, addAdjust, select, commit, renderAll,
  exportProject: (q, o = {}) => exportProject({ engine, project, quality: q, ...o }),
  mixdown: () => mixdown(project, media), splitClip, captureFrame, openRecorder, openTranscribe,
};

export { renderAll };
