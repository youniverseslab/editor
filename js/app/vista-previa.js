// Editor de vídeo · vista previa: dibujo del fotograma
import "./estado.js";
import { $, fmtF, timeEl } from "./utilidades.js";
import { FORMATS, renderFrame } from "../render.js";
import { engine, exporting, pps, previewAdjuster, project, sel } from "./estado.js";
import { markerBtnState, updateButtons } from "./reproduccion.js";
import { onMediaChange } from "../engine.js";
import { setScroll } from "./linea-tiempo.js";
import { totalDuration } from "../model.js";

// ---------- vista previa ----------
const canvas = $("#preview");
const pctx = canvas.getContext("2d", { alpha: false });
let boxes = [];
let drawQueued = false;

function layoutPreview() {
  const stage = $("#stage");
  const f = FORMATS[project.format];
  const pad = 20;
  const aw = stage.clientWidth - pad, ah = stage.clientHeight - pad;
  if (aw <= 0 || ah <= 0) return;
  const s = Math.min(aw / f.w, ah / f.h);
  const cw = Math.floor(f.w * s), ch = Math.floor(f.h * s);
  const wrap = $("#canvas-wrap");
  wrap.style.width = cw + "px"; wrap.style.height = ch + "px";
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const k = Math.min(1, 1280 / Math.max(f.w, f.h), (cw * dpr) / f.w);
  const iw = Math.round(f.w * k), ih = Math.round(f.h * k);
  if (canvas.width !== iw || canvas.height !== ih) { canvas.width = iw; canvas.height = ih; }
  requestDraw();
}

function requestDraw() {
  if (drawQueued) return;
  drawQueued = true;
  requestAnimationFrame(() => { drawQueued = false; drawPreview(); });
}
let lastPreviewDraw = 0;
function drawPreview() {
  if (exporting && performance.now() - lastPreviewDraw < 150) return;
  lastPreviewDraw = performance.now();
  const r = renderFrame(pctx, canvas.width, canvas.height, project, engine.time, (c, tr) => engine.sourceFor(c, tr),
    { selectedIds: exporting || engine.playing ? null : sel, handles: sel.size === 1, noFade: !engine.playing, adjuster: previewAdjuster });
  if (r !== false) boxes = r;
  $("#empty").hidden = totalDuration(project) > 0;
}
onMediaChange(() => { if (!engine.playing) engine.sync(false); requestDraw(); });

function onTick(t, forceUi, noScroll) {
  requestDraw();
  timeEl.textContent = fmtF(t);
  if ((engine.playing || forceUi) && !noScroll) setScroll(t * pps);
  markerBtnState();
  if (forceUi) updateButtons();
  $("#btn-play").textContent = engine.playing ? "❚❚" : "▶";
}

export { boxes, canvas, layoutPreview, onTick, requestDraw };
