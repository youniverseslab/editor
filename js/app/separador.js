// Editor de vídeo · barra de separación entre la imagen y las pistas
import "./reproduccion.js";
import { $, clamp, isDesktop } from "./utilidades.js";
import { layoutPreview } from "./vista-previa.js";
import { renderTimeline } from "./linea-tiempo.js";

// ---------- barra de separación: más espacio para la imagen o para las pistas ----------
const splitter = $("#splitter");
const appEl = $("#app");
const defaultTl = () => (matchMedia("(max-height: 560px) and (orientation: landscape)").matches ? 140 : isDesktop() ? 220 : 196);
function tlLimits() {
  const fixed = appEl.clientHeight - $("#timeline").clientHeight; // lo que ocupan las demás filas
  return { min: 70, max: Math.max(120, appEl.clientHeight - (fixed - $("#stage").clientHeight) - 120) };
}
function setTlHeight(px, save = true) {
  const { min, max } = tlLimits();
  const v = Math.round(clamp(px, min, max));
  appEl.style.setProperty("--tl-h", v + "px");
  if (save) try { localStorage.setItem("yv-tl-h", String(v)); } catch {}
  layoutPreview(); renderTimeline();
}
try { const saved = +localStorage.getItem("yv-tl-h"); if (saved) appEl.style.setProperty("--tl-h", saved + "px"); } catch {}
let split = null;
splitter.addEventListener("pointerdown", (e) => {
  e.preventDefault();
  splitter.setPointerCapture(e.pointerId);
  split = { y: e.clientY, h: $("#timeline").clientHeight };
  splitter.classList.add("drag");
});
splitter.addEventListener("pointermove", (e) => {
  if (!split) return;
  setTlHeight(split.h - (e.clientY - split.y), false);
});
const endSplit = () => {
  if (!split) return;
  split = null; splitter.classList.remove("drag");
  setTlHeight($("#timeline").clientHeight);
};
splitter.addEventListener("pointerup", endSplit);
splitter.addEventListener("pointercancel", endSplit);
splitter.addEventListener("dblclick", () => { try { localStorage.removeItem("yv-tl-h"); } catch {} setTlHeight(defaultTl(), false); });
splitter.addEventListener("keydown", (e) => {
  if (e.key === "ArrowUp") { e.preventDefault(); setTlHeight($("#timeline").clientHeight + 24); }
  if (e.key === "ArrowDown") { e.preventDefault(); setTlHeight($("#timeline").clientHeight - 24); }
});
