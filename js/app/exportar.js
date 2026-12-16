// Editor de vídeo · exportar
import "./ejemplo.js";
import { $, fmt, h, toast } from "./utilidades.js";
import { chips } from "./ajustes.js";
import { closeDialog, dialog } from "./dialogos.js";
import { engine, project, select, setExporting } from "./estado.js";
import { exportFast, fastExportSupport } from "../export-fast.js";
import { exportProject, exportSupport, outputSize } from "../export.js";
import { media } from "../engine.js";
import { mixdown, toWav } from "../audio.js";
import { totalDuration } from "../model.js";

// ---------- exportar ----------
// Dentro de claude.ai la página no puede descargar archivos directamente: usa su capacidad «downloads».
let claudeDownloads = null;
try {
  if (window.claude && typeof window.claude.use === "function")
    window.claude.use("downloads").then((d) => (claudeDownloads = d)).catch(() => {});
} catch {}

$("#btn-export").addEventListener("click", () => {
  if (!totalDuration(project)) return;
  engine.pause();
  const sup = exportSupport();
  let kind = sup ? "video" : "audio", quality = "1080", fast = null;
  const dur = totalDuration(project);
  const info = h("p", {});
  const qWrap = h("div");
  const refresh = () => {
    qWrap.textContent = "";
    if (kind !== "audio") qWrap.append(chips("Calidad", [["1080", "1080p · máxima"], ["720", "720p · más ligero"]], quality, (v) => (quality = v)));
    info.textContent = kind === "audio"
      ? "Se mezcla todo el sonido en un archivo WAV. Tarda solo unos segundos."
      : fast ? "Se creará un MP4 en tu dispositivo con la exportación rápida: suele tardar menos de lo que dura el vídeo y puedes usar otras pestañas mientras tanto."
      : `Se creará un ${sup.ext.toUpperCase()} en tu dispositivo. Tardará unos ${fmt(dur)} (lo que dura el vídeo). Deja esta pestaña a la vista: si cambias de pestaña, se pausa y sigue al volver.`;
  };
  fastExportSupport(...Object.values(outputSize(project.format, "1080"))).then((f) => { fast = f; refresh(); }).catch(() => {});
  const types = [["video", "Vídeo con sonido"], ["mute", "Vídeo sin sonido"], ["black", "Sonido con vídeo en negro"], ["audio", "Solo audio (WAV)"]].filter(([k]) => sup || k === "audio");
  refresh();
  dialog(h("h2", {}, "Exportar"),
    chips("Qué quieres exportar", types, kind, (v) => { kind = v; refresh(); }),
    qWrap, info,
    !sup ? h("p", {}, "Este navegador no permite grabar vídeo; sí puedes exportar el audio.") : null,
    h("div", { class: "btns" },
      h("button", { class: "ghost", onclick: closeDialog }, "Cancelar"),
      h("button", { class: "primary", onclick: () => { engine.unlock(); kind === "audio" ? runAudioExport() : runExport(quality, kind); } }, "Exportar")));
});

async function runAudioExport() {
  dialog(h("h2", {}, "Mezclando el audio…"), h("div", { class: "progress indet" }, h("div")), h("p", {}, "Un momento."));
  try {
    const buf = await mixdown(project, media);
    if (!buf) throw new Error("Este navegador no permite mezclar audio.");
    const blob = toWav(buf);
    showResult({ blob, ext: "wav", mime: "audio/wav", audioOnly: true, duration: buf.duration });
  } catch (e) {
    dialog(h("h2", {}, "No se pudo exportar el audio"), h("p", {}, String(e.message || e)),
      h("div", { class: "btns" }, h("button", { class: "primary", onclick: closeDialog }, "Cerrar")));
  }
}

async function runExport(quality, kind = "video") {
  const bar = h("div");
  const label = h("p", {}, "Preparando…");
  const ctrl = new AbortController();
  // detalles en vivo (se abren con un clic): método, fase, tiempo, velocidad y lo que queda
  const live = h("div", { class: "det-grid" });
  const det = h("details", { class: "exp-det" }, h("summary", {}, "Detalles"), live);
  dialog(h("h2", {}, "Exportando…"), h("div", { class: "progress" }, bar), label, det,
    h("div", { class: "btns" }, h("button", { class: "ghost", onclick: () => ctrl.abort() }, "Cancelar")));
  const dur0 = totalDuration(project), size0 = outputSize(project.format, quality);
  const st = { method: "Preparando", stage: "prep", p: 0, t0: performance.now(), tStage: performance.now() };
  const STAGES = { prep: "preparando los vídeos", audio: "mezclando el sonido", video: "creando la imagen", mux: "guardando el MP4", normal: "grabando en tiempo real" };
  const paint = () => {
    const el = (performance.now() - st.t0) / 1000, se = (performance.now() - st.tStage) / 1000;
    const rows = [
      `Método: ${st.method}`,
      `Fase: ${STAGES[st.stage] || st.stage}`,
      `Vídeo: ${fmt(dur0)} · ${size0.W}×${size0.H} · ${quality}p · 30 fps`,
      `Tiempo: ${Math.round(el)} s`,
    ];
    if ((st.stage === "video" || st.stage === "normal") && st.p > 0.02) {
      const left = (se / st.p) * (1 - st.p);
      rows.push(`Velocidad: ×${((st.p * dur0) / Math.max(se, 0.1)).toFixed(1)} (vídeo exportado por segundo)`, `Queda: unos ${Math.max(1, Math.round(left))} s`);
    }
    fillRows(live, rows);
  };
  const ivLive = setInterval(paint, 500); paint();
  let wake = null;
  try { wake = await navigator.wakeLock?.request("screen"); } catch {}
  setExporting(true);
  const t0 = performance.now();
  select(null);
  let result = null, error = null;
  // vigilante: si la exportación rápida deja de avanzar (algunos navegadores o archivos la bloquean), se cancela y se usa la normal
  let lastTick = Date.now(), stage = "prep";
  const onProgress = (p, sg) => { if (sg !== st.stage) st.tStage = performance.now(); st.stage = sg; st.p = p; onProgress2(p, sg); };
  const onProgress2 = (p, st) => { lastTick = Date.now(); stage = st; bar.style.width = Math.round(p * 100) + "%"; label.textContent = st === "audio" ? "Mezclando el sonido…" : st === "mux" ? "Guardando el MP4…" : `${Math.round(p * 100)} %`; };
  const cancelled = new Promise((res) => ctrl.signal.addEventListener("abort", () => res("cancel"), { once: true }));
  const log = []; // lo que ha pasado, para poder contarlo si algo falla
  /** Ejecuta una exportación vigilada: si deja de avanzar o se cancela, se suelta enseguida. */
  const watched = async (start, limits) => {
    lastTick = Date.now(); stage = "prep";
    let iv;
    const watchdog = new Promise((res) => { iv = setInterval(() => {
      const limit = limits[stage] || limits.def;
      if (Date.now() - lastTick > limit) res("stall");
    }, 1000); });
    const run = start(); run.catch(() => {});
    try { return await Promise.race([run, watchdog, cancelled]); } finally { clearInterval(iv); }
  };
  const resetEngine = () => {
    engine.visualOnly = false; engine.skipMedia = null; engine.onWaiting = null; engine.onEnded = null;
    try { engine.pause(); } catch {}
    try { const a = engine.ensureAudio(); engine.master.disconnect(); engine.master.connect(a.destination); } catch {}
  };
  try {
    // 1) exportación rápida (con la tarjeta gráfica y, si se atasca, por software)
    for (const software of [false, true]) {
      if (result || ctrl.signal.aborted) break;
      const f = await Promise.race([fastExportSupport(...Object.values(outputSize(project.format, quality)), software).catch(() => null), cancelled]);
      if (!f || f === "cancel") { log.push((software ? "rápida-sw" : "rápida") + ": no disponible"); continue; }
      st.method = software ? "rápida (procesador)" : "rápida (tarjeta gráfica)"; st.t0f = performance.now();
      const fastCtrl = new AbortController();
      const r = await watched(() => exportFast({ engine, project, media, quality, software, signal: fastCtrl.signal, visual: kind !== "black", audio: kind !== "mute", onProgress }),
        { audio: 90000, mux: 90000, def: 20000 }).catch((e) => { log.push((software ? "rápida-sw" : "rápida") + ": " + (e.message || e)); return null; });
      if (r === "stall" || r === "cancel") {
        fastCtrl.abort(); resetEngine();
        if (r === "stall") {
          log.push((software ? "rápida-sw" : "rápida") + ": atascada en " + stage);
          console.warn("La exportación rápida se atascó en la fase:", stage);
          bar.style.width = "0%"; label.textContent = software ? "Pruebo con la exportación normal…" : "Reintentando de otra forma…";
        }
      } else if (r) result = r;
    }
  } catch (e) { console.warn("Exportación rápida no disponible, se usa la normal:", e); log.push("rápida: " + (e.message || e)); result = null; }
  try {
    // 2) exportación normal (en tiempo real), también vigilada
    if (!result && !ctrl.signal.aborted) {
      stage = "normal"; st.method = "normal (en tiempo real)"; st.stage = "normal"; st.tStage = performance.now(); st.p = 0;
      const r = await watched(() => exportProject({ engine, project, quality, signal: ctrl.signal, visual: kind !== "black", audio: kind !== "mute",
        onProgress: (p) => { st.p = p; lastTick = Date.now(); bar.style.width = Math.round(p * 100) + "%"; label.textContent = `${Math.round(p * 100)} %`; },
        onPause: (paused) => { lastTick = Date.now() + 3600e3; if (paused) label.textContent = "En pausa: vuelve a esta pestaña para continuar."; else lastTick = Date.now(); } }),
        { def: 25000 });
      if (r === "stall") { resetEngine(); log.push("normal: no avanza"); throw new Error("La exportación no avanza en este navegador."); }
      if (r === "cancel") resetEngine(); else result = r;
    }
  } catch (e) { error = e; }
  if (ctrl.signal.aborted) { result = null; error = null; }
  if (error) error.details = log;
  setExporting(false);
  clearInterval(ivLive);
  try { wake && wake.release(); } catch {}
  engine.seek(0);
  if (error) {
    const ua = navigator.userAgentData ? navigator.userAgentData.brands.filter((b) => !/Not/.test(b.brand)).map((b) => b.brand + " " + b.version).join(", ") + " · " + (navigator.userAgentData.platform || "") : navigator.userAgent;
    dialog(h("h2", {}, "No se pudo exportar"), h("p", {}, String(error.message || error)),
      h("p", { class: "hint" }, "Prueba a recargar la página y exportar otra vez, o con la calidad 720p. Si sigue fallando, mándanos una captura de este mensaje."),
      h("pre", { class: "diag" }, [ua, ...(error.details || [])].join("\n")),
      h("div", { class: "btns" }, h("button", { class: "primary", onclick: closeDialog }, "Cerrar")));
    return;
  }
  if (!result) { closeDialog(); return; }
  result.took = (performance.now() - t0) / 1000;
  result.details = { method: st.method, log, quality, duration: dur0 };
  showResult(result);
}

const stamp = () => new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "").replace(/(\d{8})(\d{4})/, "$1-$2");

/** Botones para guardar un archivo, según lo que permita el navegador (o claude.ai). */
function saveButtons(name, blob, mime, ext, what = "archivo") {
  const list = [];
  const file = new File([blob], name, { type: mime });
  if (claudeDownloads) {
    list.push(h("button", { class: "primary", onclick: async () => {
      try { await claudeDownloads.save({ filename: name, data: blob }); toast("Guardado."); }
      catch (e) { if (e && e.code !== "declined") toast("No se pudo guardar: " + (e.message || e.code), 4000); }
    } }, `Guardar ${what}`));
    return list;
  }
  if (window.showSaveFilePicker) {
    list.push(h("button", { class: "primary", onclick: async () => {
      try {
        const handle = await window.showSaveFilePicker({ suggestedName: name, types: [{ description: what, accept: { [mime]: ["." + ext] } }] });
        const w = await handle.createWritable(); await w.write(blob); await w.close();
        toast("Guardado en tu PC.");
      } catch (e) { if (e.name !== "AbortError") toast("No se pudo guardar: " + e.message, 4000); }
    } }, "Guardar en el PC…"));
  }
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    list.push(h("button", { class: window.showSaveFilePicker ? "ghost" : "primary", onclick: async () => {
      try { await navigator.share({ files: [file], title: name }); } catch {}
    } }, "Compartir / Guardar"));
  }
  const url = URL.createObjectURL(blob);
  list.push(h("a", { class: "ghost", href: url, download: name, style: "text-decoration:none;color:inherit" }, "Descargar"));
  return list;
}

function showResult({ blob, ext, mime, width, height, audioOnly, duration, fast, took, codec, details }) {
  const name = `youniverses-${stamp()}.${ext}`;
  const url = URL.createObjectURL(blob);
  const mb = (blob.size / 1048576).toFixed(1);
  const what = audioOnly ? "audio" : "vídeo";
  dialog(h("h2", {}, audioOnly ? "¡Audio listo!" : "¡Vídeo listo!"),
    h("p", {}, audioOnly ? `${name} · ${fmt(duration)} · ${mb} MB` : `${name} · ${width}×${height} · ${mb} MB`),
    took && !audioOnly ? h("p", { class: "hint" }, `${fast ? "Exportación rápida" : "Exportación normal (en tiempo real)"} · ${Math.round(took)} s`) : null,
    took && !audioOnly ? exportDetails({ blob, name, width, height, took, codec, details }) : null,
    audioOnly ? h("audio", { src: url, controls: true, style: "width:100%;margin-top:.6rem" }) : h("video", { src: url, controls: true, playsInline: true }),
    ext === "webm" ? h("p", {}, "Tu navegador solo graba en WebM. YouTube lo acepta; si necesitas MP4, exporta desde Chrome, Edge o Safari.") : null,
    h("div", { class: "btns" }, ...saveButtons(name, blob, mime, ext, what),
      h("button", { class: "ghost", onclick: () => { closeDialog(); URL.revokeObjectURL(url); } }, "Cerrar")));
}

/** Detalles de una exportación terminada, con un botón para copiarlos (por ejemplo, para mandarlos si algo va lento). */
/** Pinta filas «Etiqueta: valor» como una tabla de dos columnas (etiqueta en gris, valor en claro). */
function fillRows(el, rows) {
  el.textContent = "";
  for (const r of rows) {
    const i = r.indexOf(": ");
    el.append(h("span", { class: "k" }, i > 0 ? r.slice(0, i) : ""), h("span", { class: "v" }, i > 0 ? r.slice(i + 2) : r));
  }
  return el;
}

function exportDetails({ blob, name, width, height, took, codec, details = {} }) {
  const dur = details.duration || 0;
  const ua = navigator.userAgentData ? navigator.userAgentData.brands.filter((b) => !/Not/.test(b.brand)).map((b) => b.brand + " " + b.version).join(", ") + " · " + (navigator.userAgentData.platform || "") : navigator.userAgent;
  const rows = [
    `Archivo: ${name}`,
    `Peso: ${(blob.size / 1048576).toFixed(1)} MB` + (dur ? ` · ${((blob.size * 8) / dur / 1e6).toFixed(1)} Mbit/s de media` : ""),
    `Vídeo: ${fmt(dur)} · ${width}×${height} · ${details.quality || ""}p · 30 fps`,
    `Formato: ${codec || blob.type}`,
    `Método: ${details.method || "—"}`,
    `Tiempo: ${Math.round(took)} s` + (dur ? ` · ×${(dur / took).toFixed(1)} (${dur > took ? "más rápido" : "más lento"} que el vídeo)` : ""),
    `Procesadores: ${navigator.hardwareConcurrency || "?"}` + (navigator.deviceMemory ? ` · memoria ~${navigator.deviceMemory} GB` : ""),
    `Navegador: ${ua}`,
    ...(details.log && details.log.length ? ["Intentos: " + details.log.join(" | ")] : []),
  ];
  const text = rows.join("\n");
  return h("details", { class: "exp-det" }, h("summary", {}, "Detalles de la exportación"),
    fillRows(h("div", { class: "det-grid" }), rows),
    h("button", { class: "ghost small", onclick: async (e) => {
      try { await navigator.clipboard.writeText(text); e.target.textContent = "Copiado ✓"; } catch { e.target.textContent = "Selecciona el texto y cópialo"; }
    } }, "Copiar detalles"));
}

export { saveButtons, stamp };
