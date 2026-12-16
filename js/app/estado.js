// Editor de vídeo · estado: proyecto, selección, deshacer y guardado
import "./utilidades.js";
import { Adjuster } from "../gl.js";
import { Engine } from "../engine.js";
import { blankProject, findClip, normalize, totalDuration } from "../model.js";
import { isDesktop } from "./utilidades.js";
import { onTick, requestDraw } from "./vista-previa.js";
import { renderAll } from "../app.js";
import { renderPanel, showPanel } from "./ajustes.js";
import { renderTimeline } from "./linea-tiempo.js";
import { setMultiMode } from "./linea-tiempo-gestos.js";
import { updateButtons } from "./reproduccion.js";
import * as store from "../store.js";

// ---------- estado ----------
let project = blankProject();
let selected = null; // { id } cuando hay exactamente un clip seleccionado
let sel = new Set(); // ids seleccionados (uno o varios)
let pps = 40; // píxeles por segundo
let undoStack = [], redoStack = [], lastSnap = JSON.stringify(project);
let exporting = false;

const engine = new Engine(() => project, onTick);
const previewAdjuster = new Adjuster();

function commit() {
  normalize(project);
  const snap = JSON.stringify(project);
  if (snap === lastSnap) return;
  undoStack.push(lastSnap);
  if (undoStack.length > 80) undoStack.shift();
  redoStack = [];
  lastSnap = snap;
  autosave();
  engine.prepare();
  updateButtons();
}
function restoreSnap(snap) {
  project = JSON.parse(snap);
  lastSnap = snap;
  sel = new Set([...sel].filter((id) => findClip(project, id)));
  selected = sel.size === 1 ? { id: [...sel][0] } : null;
  autosave();
  engine.seek(Math.min(engine.time, totalDuration(project)));
  renderAll();
}
function undo() { if (!undoStack.length) return; redoStack.push(lastSnap); restoreSnap(undoStack.pop()); }
function redo() { if (!redoStack.length) return; undoStack.push(lastSnap); restoreSnap(redoStack.pop()); }

let saveTimer, saveWarned = false;
function autosave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => store.saveProject(project).catch(() => {}), 500);
}

function findSel() { return selected ? findClip(project, selected.id) : null; }
function selClips() { return [...sel].map((id) => findClip(project, id)).filter(Boolean); }
function setSelection(ids, openPanel = false) {
  sel = new Set(ids);
  if (!sel.size) setMultiMode(false);
  selected = sel.size === 1 ? { id: [...sel][0] } : null;
  renderTimeline();
  renderPanel();
  requestDraw();
  updateButtons();
  if (openPanel && sel.size) showPanel(true);
  if (!sel.size && !isDesktop()) showPanel(false);
}
function toggleInSelection(id) {
  const n = new Set(sel);
  n.has(id) ? n.delete(id) : n.add(id);
  setSelection(n);
}
function select(id, openPanel = false) {
  return setSelection(id ? [id] : [], openPanel);
}

// para cambiar estas variables desde otros módulos
function setPps(v) { pps = v; }
function setSaveWarned(v) { saveWarned = v; }
function setSel(v) { sel = v; }
function setSelected(v) { selected = v; }
function setProject(v) { project = v; }
function setUndoStack(v) { undoStack = v; }
function setRedoStack(v) { redoStack = v; }
function setLastSnap(v) { lastSnap = v; }
function setExporting(v) { exporting = v; }

export { autosave, commit, engine, exporting, findSel, pps, previewAdjuster, project, redo, redoStack, saveWarned, sel, selClips, select, setExporting, setLastSnap, setPps, setProject, setRedoStack, setSaveWarned, setSel, setSelected, setSelection, setUndoStack, toggleInSelection, undo, undoStack };
