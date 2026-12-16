// Editor de vídeo · tutorial y proyecto de ejemplo
import "./dialogos.js";
import { autosave, engine, project, setLastSnap, setProject, setRedoStack, setSel, setSelected, setSelection, setUndoStack } from "./estado.js";
import { blankProject, normalize, totalDuration, uid } from "../model.js";
import { closeDialog, dialog } from "./dialogos.js";
import { fitZoom } from "./linea-tiempo-gestos.js";
import { h, isDesktop, toast } from "./utilidades.js";
import { importOne } from "./importar.js";
import { layoutPreview } from "./vista-previa.js";
import { renderAll } from "../app.js";
import { runTour, tourSteps } from "../tour.js";
import { showPanel } from "./ajustes.js";
import { unloadAll } from "../engine.js";
import * as store from "../store.js";

// ---------- tutorial y proyecto de ejemplo ----------
function showVideoTutorial() {
  engine.pause();
  const v = h("video", { src: new URL("ejemplo/videotutorial.mp4", location.href).href, controls: true, autoplay: true, playsInline: true, class: "vt" });
  dialog(h("h2", {}, "Videotutorial"),
    h("p", {}, "Cómo usar el editor en menos de 30 segundos."),
    v,
    h("div", { class: "btns" },
      h("button", { class: "ghost", onclick: () => { v.pause(); closeDialog(); askExample(); } }, "Abrir como proyecto"),
      h("button", { class: "ghost", onclick: () => { v.pause(); closeDialog(); startTour(); } }, "Guía paso a paso"),
      h("button", { class: "primary", onclick: () => { v.pause(); closeDialog(); } }, "Cerrar")));
}

function startTour() {
  engine.pause();
  setSelection([]);
  showPanel(false);
  runTour(tourSteps({ desktop: isDesktop() }), {
    onExample: () => askExample(),
    onEnd: () => { try { localStorage.setItem("yv-tour", "1"); } catch {} },
  });
}

function askExample() {
  if (totalDuration(project) > 0) {
    dialog(h("h2", {}, "¿Abrir el proyecto de ejemplo?"),
      h("p", {}, "Es el vídeo explicativo de la web, montado con capas de vídeo, textos, color y música para que veas cómo está hecho. Sustituirá a tu proyecto actual."),
      h("div", { class: "btns" }, h("button", { class: "ghost", onclick: closeDialog }, "Cancelar"),
        h("button", { class: "primary", onclick: () => { closeDialog(); loadExample(); } }, "Abrir ejemplo")));
  } else loadExample();
}

async function loadExample() {
  const bar = h("div");
  dialog(h("h2", {}, "Cargando el ejemplo…"), h("div", { class: "progress" }, bar), h("p", {}, "Son unos pocos megas; solo la primera vez."));
  try {
    const base = new URL("ejemplo/", location.href);
    const spec = await (await fetch(new URL("proyecto.json", base))).json();
    engine.pause(); unloadAll(); await store.clearAll().catch(() => {});
    setProject(blankProject()); project.format = spec.format;
    setUndoStack([]); setRedoStack([]); setSel(new Set()); setSelected(null);
    const ids = {};
    const keys = Object.keys(spec.files);
    for (let i = 0; i < keys.length; i++) {
      const name = spec.files[keys[i]];
      let res = await fetch(new URL(name, base)).catch(() => null);
      if ((!res || !res.ok) && base !== localBase) res = await fetch(new URL(name, localBase));
      if (!res.ok) throw new Error(`No se pudo descargar ${name}`);
      const blob = await res.blob();
      const rec = await importOne(new File([blob], name, { type: blob.type }));
      if (!rec) throw new Error(`No se pudo abrir ${name}`);
      ids[keys[i]] = rec.id;
      bar.style.width = Math.round(((i + 1) / keys.length) * 100) + "%";
    }
    project.tracks = spec.tracks.map((tr) => ({ ...tr, id: uid(), clips: tr.clips.map((c) => ({ ...c, id: uid(), ...(c.media ? { mediaId: ids[c.media] } : {}) })) }));
    normalize(project);
    setLastSnap(JSON.stringify(project));
    autosave();
    engine.prepare();
    fitZoom();
    closeDialog();
    renderAll(); layoutPreview();
    engine.seek(0);
    toast("Ejemplo cargado: dale a ▶ para verlo y toca cualquier clip para ver cómo está hecho.", 4500);
  } catch (e) {
    dialog(h("h2", {}, "No se pudo cargar el ejemplo"), h("p", {}, String(e.message || e)),
      h("div", { class: "btns" }, h("button", { class: "primary", onclick: closeDialog }, "Cerrar")));
  }
}

export { askExample, loadExample, showVideoTutorial, startTour };
