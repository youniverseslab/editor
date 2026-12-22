// Secuencia · línea de tiempo: dibujo de pistas y clips
import "./vista-previa.js";
import { $, fmt, fmtF, h, ic, timeEl } from "./utilidades.js";
import { ADJUST_PRESETS, TRACK_NAMES, clipLen, totalDuration } from "../model.js";
import { EFFECTS } from "../render.js";
import { commit, engine, pps, project, sel } from "./estado.js";
import { media } from "../engine.js";
import { openRecorder } from "./grabar.js";
import { requestDraw } from "./vista-previa.js";
import { updateButtons } from "./reproduccion.js";

// ---------- línea de tiempo ----------
const tl = $("#tl-scroll"), inner = $("#tl-inner");
let expectedScroll = -1;
function setScroll(x) {
  expectedScroll = Math.round(x);
  tl.scrollLeft = x;
}
tl.addEventListener("scroll", () => {
  if (!tl.clientWidth || $("#app").classList.contains("sheet")) return; // la línea de tiempo está oculta
  if (Math.abs(tl.scrollLeft - expectedScroll) <= 1) return;
  expectedScroll = -1;
  if (engine.playing) engine.pause();
  engine.seek(tl.scrollLeft / pps);
  timeEl.textContent = fmtF(engine.time);
  updateButtons();
}, { passive: true });

function tickStep() {
  for (const s of [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300]) if (s * pps >= 64) return s;
  return 600;
}

const ICON = { text: "texto", adjust: "efectos", video: "capa", audio: "audio" };

// Lo que se lee en cada clip: [icono, texto, ¿lo ha escrito la persona? (entonces no se traduce)]
function clipLabel(c, tr) {
  if (c.kind === "text") return ["texto", (c.text || "").replace(/\n/g, " "), true];
  if (c.kind === "adjust") {
    const parts = [ADJUST_PRESETS[c.preset]?.label, c.fx && c.fx !== "none" ? EFFECTS.find(([k]) => k === c.fx)?.[1] : null].filter((x) => x && x !== "Ninguno");
    return ["efectos", parts.join(" + ") || "Color y efectos"];
  }
  const m = media.get(c.mediaId);
  if (c.kind === "audio") return [c.muted ? "mudo" : "audio", m ? m.name : "Audio", true];
  return [c.kind === "video" && c.muted ? "mudo" : null, fmt(clipLen(c)).replace(/^00:/, "") + "s"];
}

function renderTimeline() {
  const vw = tl.clientWidth;
  const P = vw / 2;
  const dur = totalDuration(project);
  inner.style.width = Math.ceil(dur * pps + vw) + "px";

  const ruler = $("#ruler");
  ruler.textContent = "";
  inner.querySelectorAll(".mk-line").forEach((x) => x.remove());
  const step = tickStep();
  for (let t = 0; t <= dur + step; t += step) {
    ruler.append(h("span", { style: `left:${P + t * pps}px` }, `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`));
    for (let k = 1; k < 4; k++) ruler.append(h("i", { style: `left:${P + (t + (step * k) / 4) * pps}px` }));
  }

  const rows = $("#tracks");
  rows.textContent = "";
  for (const tr of project.tracks) {
    const row = h("div", { class: `track ${tr.kind}${tr.main ? " main" : ""}${tr.hidden ? " off" : ""}` });
    row.dataset.track = tr.id;
    const head = h("div", { class: "th" }, h("span", { class: "ti", title: tr.main ? "Pista principal" : TRACK_NAMES[tr.kind] }, ic(tr.main ? "estrella" : ICON[tr.kind])));
    if (tr.kind !== "audio") head.append(h("button", { class: "tb" + (tr.hidden ? " on" : ""), "data-tr-act": "hide", "data-tr": tr.id, title: tr.hidden ? "Mostrar capa" : "Ocultar capa" }, ic(tr.hidden ? "oculto" : "ojo")));
    if (tr.kind === "audio" || tr.kind === "video") head.append(h("button", { class: "tb" + (tr.muted ? " on" : ""), "data-tr-act": "mute", "data-tr": tr.id, title: tr.muted ? "Activar sonido" : "Silenciar pista" }, ic(tr.muted ? "mudo" : "sonido")));
    if (tr.kind === "audio" || tr.kind === "video") head.append(h("button", { class: "tb rec", "data-tr-act": "rec", "data-tr": tr.id, title: tr.kind === "audio" ? "Grabar con el micrófono en esta pista" : "Grabar con la cámara en esta pista" }, ic("grabar")));
    row.append(head);
    for (const c of tr.clips) {
      const isSel = sel.has(c.id);
      const m = media.get(c.mediaId);
      const bg = (c.kind === "video" || c.kind === "image") && m && m.thumb ? `background-image:url(${m.thumb});` : "";
      const [icon, label, own] = clipLabel(c, tr);
      const el = h("div", { class: "clip" + (isSel ? " sel" : "") + (isSel && sel.size > 1 ? " multi" : ""), style: `left:${P + c.start * pps}px;width:${Math.max(4, clipLen(c) * pps)}px;${bg}` },
        h("span", { class: "label", "data-no-i18n": own }, icon && ic(icon), label), h("span", { class: "h l" }), h("span", { class: "h r" }));
      el.dataset.id = c.id;
      row.append(el);
    }
    rows.append(row);
  }

  $("#total").textContent = "/ " + fmtF(dur);
  // marcadores
  for (const mk of project.markers || []) {
    ruler.append(h("b", { class: "mk", style: `left:${P + mk.t * pps}px`, "data-mk": mk.id, title: `Marcador · ${fmtF(mk.t)} (clic derecho para quitarlo)` }));
    inner.querySelectorAll(`.mk-line[data-mk="${mk.id}"]`).forEach((x) => x.remove());
    inner.append(h("div", { class: "mk-line", "data-mk": mk.id, style: `left:${P + mk.t * pps}px` }));
  }
  setScroll(engine.time * pps);
}

// Botones de cada pista: ocultar capa / silenciar.
$("#tracks").addEventListener("click", (e) => {
  const b = e.target.closest("[data-tr-act]"); if (!b) return;
  e.stopPropagation();
  const tr = project.tracks.find((x) => x.id === b.dataset.tr); if (!tr) return;
  if (b.dataset.trAct === "rec") { openRecorder(tr.kind === "audio" ? "mic" : "cam", tr); return; }
  if (b.dataset.trAct === "hide") tr.hidden = !tr.hidden; else tr.muted = !tr.muted;
  commit(); renderTimeline(); requestDraw(); engine.sync(engine.playing);
});

export { inner, renderTimeline, setScroll, tl };
