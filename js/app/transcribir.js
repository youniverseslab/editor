// Editor de vídeo · transcribir a subtítulos o texto en pantalla
import "./grabar.js";
import { chips } from "./ajustes.js";
import { clipEnd, normalize, totalDuration, trackFor, uid } from "../model.js";
import { closeDialog, dialog } from "./dialogos.js";
import { commit, engine, findSel, project, setSelection } from "./estado.js";
import { h, toast } from "./utilidades.js";
import { media } from "../engine.js";
import { mixdown, soundingClips, toMono16k } from "../audio.js";
import { renderAll } from "../app.js";

// ---------- transcribir a subtítulos o texto en pantalla ----------
const LANGS = [["", "Detectar"], ["spanish", "Español"], ["english", "Inglés"], ["portuguese", "Portugués"], ["french", "Francés"], ["italian", "Italiano"], ["german", "Alemán"], ["catalan", "Catalán"]];
let tWorker = null;

// ---- preparación de la voz y limpieza del resultado ----
const FRAME = 0.02; // 20 ms
/** Filtro de graves (quita zumbidos), nivel uniforme y mapa de dónde hay voz. */
function prepareSpeech(pcm, sr = 16000) {
  const out = new Float32Array(pcm.length);
  // paso alto de 1.er orden a ~90 Hz
  const rc = 1 / (2 * Math.PI * 90), dt = 1 / sr, k = rc / (rc + dt);
  let py = 0, px = 0;
  for (let i = 0; i < pcm.length; i++) { const y = k * (py + pcm[i] - px); px = pcm[i]; py = y; out[i] = y; }
  // energía por tramos de 20 ms
  const n = Math.floor(out.length / (sr * FRAME)), fl = Math.floor(sr * FRAME);
  const en = new Float32Array(n);
  for (let f = 0; f < n; f++) { let e = 0; for (let i = f * fl; i < (f + 1) * fl; i++) e += out[i] * out[i]; en[f] = Math.sqrt(e / fl); }
  const sorted = Array.from(en).sort((a, b) => a - b);
  const noise = sorted[Math.floor(n * 0.1)] || 1e-5, loud = sorted[Math.floor(n * 0.95)] || 0.1;
  const thr = Math.max(noise * 2.5, loud * 0.08, 0.004);
  const voiced = new Uint8Array(n);
  for (let f = 0; f < n; f++) voiced[f] = en[f] > thr ? 1 : 0;
  // rellena huecos cortos (pausas entre palabras) y quita chispazos sueltos
  for (let f = 1; f < n; f++) if (!voiced[f]) { let g = f; while (g < n && !voiced[g]) g++; if (g < n && g - f <= 12 && voiced[f - 1]) voiced.fill(1, f, g); f = g; }
  // nivel: la voz a unos −20 dBFS, sin pasar de −1 dBFS en los picos
  let sum = 0, cnt = 0, peak = 0;
  for (let f = 0; f < n; f++) if (voiced[f]) { sum += en[f] * en[f]; cnt++; }
  for (let i = 0; i < out.length; i++) peak = Math.max(peak, Math.abs(out[i]));
  const rms = cnt ? Math.sqrt(sum / cnt) : 0.05;
  const gain = Math.min(0.1 / (rms || 1e-4), 0.89 / (peak || 1), 30);
  for (let i = 0; i < out.length; i++) out[i] *= gain;
  return { pcm: out, voiced };
}

// Frases que Whisper «se inventa» en silencios o con música.
const HALLUCINATIONS = [/amara\.org/i, /subt[ií]tulos? (realizados|hechos|creados)? ?(por|de) /i, /^\W*(gracias por ver|thanks? (you )?for watching|suscr[ií]bete|please subscribe|like and subscribe)\W*$/i,
  /^\W*(\[|\()?(m[uú]sica|music|aplausos|applause|risas|silencio|sil[eê]ncio)(\]|\))?\W*$/i, /^[\s♪♫.…-]*$/, /^\W*(subtitles by|transcription by|transcripci[oó]n (por|de))/i];

/** Une el resultado en rótulos: limpia inventos y repeticiones y ajusta los tiempos a donde de verdad se habla. */
function buildSegments(chunks, maxChars, offset, end, voiced) {
  const n = voiced ? voiced.length : 0;
  const speechIn = (a, b) => { if (!n) return b - a; let c = 0; for (let f = Math.max(0, Math.floor(a / FRAME)); f < Math.min(n, Math.ceil(b / FRAME)); f++) c += voiced[f]; return c * FRAME; };
  const items = [];
  let prevText = "";
  chunks.forEach((ch, i) => {
    let text = (ch.text || "").replace(/\s+/g, " ").trim();
    if (!text || HALLUCINATIONS.some((r) => r.test(text))) return;
    // repeticiones en bucle dentro del mismo trozo («hola hola hola hola…»)
    text = text.replace(/\b(\S+(?:\s+\S+){0,3})(?:\s+\1\b){2,}/gi, "$1");
    if (text.toLowerCase() === prevText.toLowerCase()) return;
    let [s, e] = ch.timestamp || [0, null];
    if (e == null || e <= s) e = chunks[i + 1]?.timestamp?.[0] ?? Math.min(end - offset, s + Math.max(1.5, text.length / 14));
    // sin voz en ese tramo: casi seguro que es un invento
    if (n && speechIn(s, e) < Math.min(0.25, (e - s) * 0.15)) return;
    // recorta silencios al principio y al final
    if (n) {
      let a = Math.floor(s / FRAME), b = Math.min(n - 1, Math.ceil(e / FRAME));
      while (a < b && !voiced[a]) a++;
      while (b > a && !voiced[b]) b--;
      if (b > a) { s = Math.max(s, a * FRAME - 0.1); e = Math.min(e, (b + 1) * FRAME + 0.15); }
    }
    prevText = text;
    items.push({ text, s, e });
  });
  const out = [];
  for (const it of items) {
    // frases por signos de puntuación y luego por longitud
    const sentences = it.text.match(/[^.!?¿¡;:]+[.!?;:]*|[¿¡][^?!]+[?!]?/g) || [it.text];
    const lines = [];
    for (const snt of sentences.map((x) => x.trim()).filter(Boolean)) {
      let cur = "";
      for (const w of snt.split(/\s+/)) { if ((cur + " " + w).trim().length > maxChars && cur) { lines.push(cur); cur = w; } else cur = (cur + " " + w).trim(); }
      if (cur) { if (lines.length && cur.length < 12 && (lines[lines.length - 1] + " " + cur).length <= maxChars * 1.25) lines[lines.length - 1] += " " + cur; else lines.push(cur); }
    }
    // reparte el tiempo según los caracteres, pero contando solo los ratos con voz
    const total = lines.reduce((a, l) => a + l.length, 0) || 1;
    const frames = [];
    if (n) for (let f = Math.floor(it.s / FRAME); f < Math.min(n, Math.ceil(it.e / FRAME)); f++) if (voiced[f]) frames.push(f);
    const timeAt = (frac) => {
      if (frames.length < 5) return it.s + (it.e - it.s) * frac;
      const k = Math.min(frames.length - 1, Math.floor(frac * frames.length));
      return frac >= 1 ? it.e : frames[k] * FRAME;
    };
    let acc = 0;
    lines.forEach((l, k) => {
      const a = k === 0 ? it.s : timeAt(acc / total);
      acc += l.length;
      const b = k === lines.length - 1 ? it.e : timeAt(acc / total);
      out.push({ text: l, start: offset + a, dur: Math.max(0.6, b - a - 0.02) });
    });
  }
  // que no se pisen
  for (let i = 0; i < out.length - 1; i++) if (out[i].start + out[i].dur > out[i + 1].start) out[i].dur = Math.max(0.3, out[i + 1].start - out[i].start - 0.02);
  return out;
}

function openTranscribe(scope) {
  engine.pause();
  const f = findSel();
  const target = scope === "clip" && f && (f.clip.kind === "video" || f.clip.kind === "audio") ? f.clip : null;
  const sounding = soundingClips(project);
  if (!sounding.length && !target) {
    dialog(h("h2", {}, "No hay sonido que transcribir"), h("p", {}, "Añade un vídeo con voz o un audio (y comprueba que no esté silenciado)."),
      h("div", { class: "btns" }, h("button", { class: "primary", onclick: closeDialog }, "Vale")));
    return;
  }
  let lang = "spanish", style = "subs", model = matchMedia("(pointer: coarse)").matches || (navigator.deviceMemory && navigator.deviceMemory < 6) ? "Xenova/whisper-base" : "Xenova/whisper-small";
  dialog(h("h2", {}, target ? "Transcribir este clip" : "Transcribir el proyecto"),
    h("p", {}, "Convierte la voz en textos sincronizados. Se hace en tu dispositivo: el audio no se envía a ningún sitio. La primera vez se descarga el modelo de voz; después funciona sin conexión."),
    chips("Idioma", LANGS, lang, (v) => (lang = v)),
    chips("Cómo mostrarlo", [["subs", "Subtítulos abajo"], ["big", "Texto grande en pantalla"]], style, (v) => (style = v)),
    chips("Modelo", [["Xenova/whisper-tiny", "Muy rápido · 40 MB"], ["Xenova/whisper-base", "Equilibrado · 80 MB"], ["Xenova/whisper-small", "Máxima precisión · 250 MB"]], model, (v) => (model = v)),
    h("p", { class: "hint" }, "Consejo: elige el idioma en vez de «Detectar» y, si hay música, baja su volumen antes de transcribir. «Máxima precisión» es más lento; en móviles puede tardar bastante."),
    h("div", { class: "btns" }, h("button", { class: "ghost", onclick: closeDialog }, "Cancelar"),
      h("button", { class: "primary", onclick: () => runTranscribe(target, lang, style, model) }, "Transcribir")));
}

async function runTranscribe(target, lang, style, model) {
  const bar = h("div"), label = h("p", {}, "Preparando el audio…");
  let cancelled = false;
  dialog(h("h2", {}, "Transcribiendo…"), h("div", { class: "progress indet" }, bar), label,
    h("div", { class: "btns" }, h("button", { class: "ghost", onclick: () => { cancelled = true; if (tWorker) { tWorker.terminate(); tWorker = null; } closeDialog(); } }, "Cancelar")));
  try {
    const from = target ? target.start : 0, to = target ? clipEnd(target) : totalDuration(project);
    const buf = await mixdown(project, media, { from, to, onlyIds: target ? new Set([target.id]) : null, sampleRate: 48000, channels: 1 });
    if (!buf) throw new Error("Este navegador no permite procesar el audio.");
    const prep = prepareSpeech(await toMono16k(buf));
    const pcm = prep.pcm;
    if (!prep.voiced.some((v) => v)) throw new Error("No se oye ninguna voz en ese audio (¿está silenciado o muy bajo?).");
    if (cancelled) return;
    if (!tWorker) tWorker = new Worker(new URL("../transcribe-worker.js", import.meta.url), { type: "module" });
    const result = await new Promise((resolve, reject) => {
      tWorker.onmessage = (e) => {
        const m = e.data;
        if (m.type === "status") label.textContent = m.text;
        else if (m.type === "download") { bar.parentNode.classList.remove("indet"); bar.style.width = Math.round((m.loaded / m.total) * 100) + "%"; label.textContent = `Descargando el modelo de voz… ${(m.loaded / 1048576).toFixed(0)} de ${(m.total / 1048576).toFixed(0)} MB (solo la primera vez)`; if (m.loaded >= m.total) bar.parentNode.classList.add("indet"); }
        else if (m.type === "done") resolve(m);
        else if (m.type === "error") reject(new Error(m.message));
      };
      tWorker.onerror = (e) => reject(new Error(e.message || "No se pudo cargar el reconocimiento de voz."));
      tWorker.postMessage({ audio: pcm, model, language: lang || null }, [pcm.buffer]);
    });
    if (cancelled) return;
    const big = style === "big";
    const segs = buildSegments(result.chunks, big ? 22 : 40, from, to, prep.voiced);
    if (!segs.length) throw new Error("No se ha reconocido ninguna voz en ese audio.");
    const ids = [];
    for (const sg of segs) {
      const clip = { id: uid(), kind: "text", text: sg.text, start: sg.start, dur: sg.dur, fade: false, align: "center", x: 0.5,
        ...(big ? { size: project.format === "16:9" ? 0.1 : 0.085, color: "#ffffff", style: "outline", font: "display", bold: true, y: 0.5 }
                : { size: project.format === "16:9" ? 0.05 : 0.042, color: "#ffffff", style: "box", font: "sans", bold: true, y: project.format === "16:9" ? 0.88 : 0.82 }) };
      trackFor(project, "text", clip.start, clip.dur).clips.push(clip);
      ids.push(clip.id);
    }
    normalize(project);
    commit();
    closeDialog();
    setSelection(ids);
    renderAll();
    toast(`${segs.length} textos creados. Están seleccionados: cambia su estilo a la vez en Ajustes.`, 5000);
  } catch (e) {
    if (cancelled) return;
    const msg = String(e.message || e);
    const net = /fetch|network|Failed to|import|CSP|Content Security/i.test(msg);
    if (!net && window.yvReport) window.yvReport(e, "transcribir");
    dialog(h("h2", {}, "No se pudo transcribir"),
      h("p", {}, net ? "No se pudo descargar el modelo de voz. Necesitas conexión a internet la primera vez (dentro de claude.ai no está disponible: ábrelo en youniverseslab.github.io/editor)." : msg),
      h("div", { class: "btns" }, h("button", { class: "primary", onclick: closeDialog }, "Cerrar")));
  }
}

export { openTranscribe };
