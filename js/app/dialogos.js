// Editor de vídeo · menú y diálogos
import "./ajustes.js";
import { $, h } from "./utilidades.js";
import { askExample, showVideoTutorial, startTour } from "./ejemplo.js";
import { baseTrack, blankProject } from "../model.js";
import { captureFrame } from "./capturar.js";
import { engine, project, setLastSnap, setProject, setRedoStack, setSel, setSelected, setUndoStack } from "./estado.js";
import { layoutPreview } from "./vista-previa.js";
import { openRecorder } from "./grabar.js";
import { openTranscribe } from "./transcribir.js";
import { renderAll } from "../app.js";
import { unloadAll } from "../engine.js";
import * as store from "../store.js";

// ---------- menú y diálogos ----------
const menu = $("#menu");
$("#btn-menu").addEventListener("click", (e) => { e.stopPropagation(); menu.hidden = !menu.hidden; });
document.addEventListener("click", (e) => { if (!menu.hidden && !menu.contains(e.target)) menu.hidden = true; });
menu.addEventListener("click", (e) => {
  const b = e.target.closest("[data-menu]"); if (!b) return;
  menu.hidden = true;
  if (b.dataset.menu === "new") confirmNew();
  if (b.dataset.menu === "help") showHelp();
  if (b.dataset.menu === "tour") startTour();
  if (b.dataset.menu === "video") showVideoTutorial();
  if (b.dataset.menu === "transcribe") openTranscribe("all");
  if (b.dataset.menu === "screen") openRecorder("screen", baseTrack(project));
  if (b.dataset.menu === "frame") captureFrame();
  if (b.dataset.menu === "example") askExample();
});

function dialog(...content) {
  const d = $("#dialog");
  d.textContent = "";
  d.append(...content.filter((x) => x != null && x !== false));
  $("#modal").hidden = false;
}
function closeDialog() { $("#modal").hidden = true; }

function confirmNew() {
  dialog(h("h2", {}, "¿Empezar un proyecto nuevo?"),
    h("p", {}, "Se borrará el proyecto actual y sus archivos de la memoria del navegador. Tus archivos originales no se tocan."),
    h("div", { class: "btns" },
      h("button", { class: "ghost", onclick: closeDialog }, "Cancelar"),
      h("button", { class: "primary", onclick: async () => {
        closeDialog(); engine.pause(); unloadAll(); await store.clearAll().catch(() => {});
        setProject(blankProject()); setUndoStack([]); setRedoStack([]); setLastSnap(JSON.stringify(project)); setSelected(null); setSel(new Set());
        engine.time = 0; renderAll(); layoutPreview();
      } }, "Empezar de nuevo")));
}

function showHelp() {
  dialog(h("h2", {}, "Cómo funciona"),
    h("ul", {},
      h("li", {}, "Elige el formato arriba: 9:16 (Shorts, Reels, TikTok), 16:9 (YouTube) o 1:1."),
      h("li", {}, "«Añadir» mete vídeos y fotos en la pista principal ★, uno detrás de otro."),
      h("li", {}, "«Capa» pone un vídeo o una foto encima de lo que hay, como imagen dentro de imagen o superposición."),
      h("li", {}, "«Color» añade una capa de color y luz que tiñe y corrige lo que tiene debajo."),
      h("li", {}, "«Audio» añade música o sonidos debajo; cada vídeo conserva su sonido con volumen, silencio y fundidos."),
      h("li", {}, "Toca un clip para seleccionarlo; arrastra sus bordes finos para recortarlo (se imantan a la línea blanca) y arrástralo para moverlo o cambiarlo de capa."),
      h("li", {}, "Varios a la vez: arrastra con el clic en una zona vacía o usa Ctrl+clic; en el móvil, mantén pulsado un clip y toca otros. Si son del mismo tipo, puedes cambiar sus ajustes juntos."),
      h("li", {}, "En la vista previa: arrastra para colocar; tira de las esquinas, pellizca o usa la rueda para cambiar el tamaño."),
      h("li", {}, "Arrastra la barra que separa la vista previa de la línea de tiempo para dar más espacio a la imagen o a las pistas (doble clic para restablecer)."),
      h("li", {}, "El proyecto se guarda solo en este navegador. Nada se sube a internet.")),
    h("p", {}, "Atajos: ", h("kbd", {}, "Espacio"), " reproducir · ", h("kbd", {}, "S"), " dividir · ", h("kbd", {}, "T"), " texto · ",
      h("kbd", {}, "Ctrl+D"), " duplicar · ", h("kbd", {}, "Ctrl+A"), " seleccionar todo · ", h("kbd", {}, "Supr"), " eliminar · ", h("kbd", {}, "Ctrl+Z"), " deshacer · ", h("kbd", {}, "← →"), " fotograma a fotograma · ", h("kbd", {}, "Inicio"), " ", h("kbd", {}, "Fin"), " ir al principio o al final · ", h("kbd", {}, "M"), " marcador · ", h("kbd", {}, "[ ]"), " marcador anterior o siguiente · ", h("kbd", {}, "Alt+↑ ↓"), " subir o bajar de pista."),
    h("p", {}, "Toca el reloj para escribir un instante exacto (minutos:segundos:fotogramas) y toca la línea de tiempo para ir a ese punto."),
    h("div", { class: "btns" },
      h("button", { class: "ghost", onclick: () => { closeDialog(); askExample(); } }, "Proyecto de ejemplo"),
      h("button", { class: "ghost", onclick: () => { closeDialog(); showVideoTutorial(); } }, "Videotutorial"),
      h("button", { class: "ghost", onclick: () => { closeDialog(); startTour(); } }, "Guía paso a paso"),
      h("button", { class: "primary", onclick: closeDialog }, "Entendido")));
}

export { closeDialog, dialog };
