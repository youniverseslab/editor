// Secuencia · grabar con micrófono o cámara
import "./exportar.js";
import { activeClip, baseTrack, clipEnd, clipLen, normalize, totalDuration, trackFor, uid } from "../model.js";
import { closeDialog, dialog } from "./dialogos.js";
import { commit, engine, project, select } from "./estado.js";
import { fixWebmDuration } from "../webmfix.js";
import { fmt, h, ic, toast } from "./utilidades.js";
import { importOne, pick, visualDefaults } from "./importar.js";
import { renderAll } from "../app.js";
import { splitClip } from "./acciones.js";
import { stamp } from "./exportar.js";
import { toggle } from "./ajustes.js";

// ---------- grabar con micrófono o cámara ----------
function chooseSource(target) {
  const cam = target === "layer";
  dialog(h("h2", {}, cam ? "Añadir una capa" : "Añadir audio"),
    h("div", { class: "choice" },
      h("button", { onclick: () => { closeDialog(); pick(target); } }, h("b", {}, ic(cam ? "imagen" : "audio"), cam ? "Elegir vídeo o foto" : "Elegir archivo de audio"), h("span", {}, "De tu dispositivo")),
      h("button", { onclick: () => { closeDialog(); openRecorder(cam ? "cam" : "mic", null); } }, h("b", {}, ic(cam ? "video" : "micro"), cam ? "Grabar con la cámara" : "Grabar con el micrófono"), h("span", {}, cam ? "Se añade encima, donde está la línea blanca" : "Se añade donde está la línea blanca")),
      cam && canRecordScreen() ? h("button", { onclick: () => { closeDialog(); openRecorder("screen", null); } }, h("b", {}, ic("pantalla"), "Grabar la pantalla"), h("span", {}, "Una pantalla, ventana o pestaña, con su sonido y tu voz")) : null),
    h("div", { class: "btns" }, h("button", { class: "ghost", onclick: closeDialog }, "Cancelar")));
}

function recMime(video) {
  // H.264 primero: el móvil lo graba y lo reproduce con el chip de vídeo (sin tirones). VP8 antes que VP9 por ligereza.
  const list = video
    ? ["video/mp4;codecs=avc1.42E01F,mp4a.40.2", "video/mp4;codecs=avc1,mp4a.40.2", "video/mp4", "video/webm;codecs=h264,opus", "video/webm;codecs=vp8,opus", "video/webm;codecs=vp9,opus", "video/webm"]
    : ["audio/mp4;codecs=mp4a.40.2", "audio/mp4", "audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus"];
  for (const m of list) { try { if (MediaRecorder.isTypeSupported(m)) return m; } catch {} }
  return "";
}

function isBrave() { return !!(navigator.brave && navigator.brave.isBrave); }
function canRecordScreen() { return !!(navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia) && !matchMedia("(pointer: coarse)").matches; }

/** Explica por qué no se pudo usar la cámara, el micrófono o la pantalla, y cómo arreglarlo. */
function mediaErrorDialog(kind, e, retry) {
  const name = (e && e.name) || "Error";
  const what = kind === "cam" ? "la cámara" : kind === "screen" ? "la pantalla" : "el micrófono";
  const inFrame = window.self !== window.top;
  const tips = [];
  if (inFrame) tips.push("Esta vista está dentro de otra página y no puede pedir permisos. Abre el editor directamente en youniverseslab.github.io/editor.");
  else if (name === "NotAllowedError" || name === "SecurityError") {
    if (kind === "screen") tips.push("Has cancelado la selección o el navegador no tiene permiso para grabar la pantalla.", "En Mac: Ajustes del Sistema → Privacidad y seguridad → Grabación de pantalla → activa tu navegador y reinícialo.");
    else {
      tips.push(`El permiso para usar ${what} está bloqueado.`);
      if (isBrave()) tips.push("En Brave: pulsa el icono de ajustes a la izquierda de la dirección web → «Configuración del sitio» → permite Cámara y Micrófono, y recarga la página. Si sigue sin ir, revisa brave://settings/content/camera y brave://settings/content/microphone.");
      else tips.push("Pulsa el candado o el icono de ajustes a la izquierda de la dirección web, permite Cámara y Micrófono y recarga la página.");
      tips.push("Comprueba también que el sistema deja usarlos al navegador. En Windows: Configuración → Privacidad y seguridad → Cámara / Micrófono → «Permitir que las aplicaciones de escritorio accedan». En Mac: Ajustes del Sistema → Privacidad y seguridad → Cámara / Micrófono.");
    }
  } else if (name === "NotReadableError" || name === "AbortError" || name === "TrackStartError") tips.push(`${what[0].toUpperCase() + what.slice(1)} está ocupada por otra aplicación (Zoom, Teams, OBS, otra pestaña…) o el sistema no la deja usar. Ciérrala y vuelve a intentarlo.`);
  else if (name === "NotFoundError" || name === "DevicesNotFoundError") tips.push(`No se ha encontrado ${what}. Comprueba que está conectada y activada.`);
  else tips.push(`No se pudo usar ${what}.`);
  dialog(h("h2", {}, kind === "cam" ? "No se puede usar la cámara" : kind === "screen" ? "No se puede grabar la pantalla" : "No se puede usar el micrófono"),
    ...tips.map((t) => h("p", {}, t)),
    h("p", { class: "hint" }, `Detalle técnico: ${name}${e && e.message ? " · " + e.message : ""}`),
    h("div", { class: "btns" }, h("button", { class: "ghost", onclick: closeDialog }, "Cerrar"), retry ? h("button", { class: "primary", onclick: () => { closeDialog(); retry(); } }, "Reintentar") : null));
}

/** Pide la cámara o el micrófono probando opciones cada vez más sencillas. */
async function getMedia(kind, facing) {
  const voice = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
  const tries = kind === "cam"
    ? [{ video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30, max: 30 } }, audio: voice },
       { video: { facingMode: facing }, audio: true }, { video: true, audio: true }, { video: true, audio: false }]
    : [{ audio: voice }, { audio: true }];
  let last;
  for (const c of tries) {
    try { return await navigator.mediaDevices.getUserMedia(c); }
    catch (e) { last = e; if (e && (e.name === "NotAllowedError" || e.name === "SecurityError")) break; }
  }
  throw last;
}

/** kind: "mic", "cam" o "screen". track: pista donde colocarlo (o null para elegir sola). */
async function openRecorder(kind, track) {
  engine.pause();
  const video = kind !== "mic", screen = kind === "screen";
  if (!navigator.mediaDevices || typeof MediaRecorder === "undefined" || (screen ? !navigator.mediaDevices.getDisplayMedia : !navigator.mediaDevices.getUserMedia)) {
    dialog(h("h2", {}, "No disponible"), h("p", {}, screen
      ? "Este navegador no permite grabar la pantalla (en móviles y tabletas no está disponible). Usa la grabación de pantalla de tu teléfono y añade el vídeo."
      : "Este navegador no permite grabar. Prueba con Chrome, Edge, Firefox o Safari actualizados."),
      h("div", { class: "btns" }, h("button", { class: "primary", onclick: closeDialog }, "Vale")));
    return;
  }
  let facing = "user", stream = null, extra = [], rec = null, chunks = [], t0 = 0, timer = 0, startAt = engine.time, playAlong = totalDuration(project) > 0, withMic = true;
  const time = h("div", { class: "rec-time" }, "00:00.0");
  const meter = h("div", { class: "rec-meter" }, h("i"));
  const preview = video ? h("video", { class: "rec-video", autoplay: true, muted: true, playsInline: true }) : null;
  const recBtn = h("button", { class: "rec-btn", "aria-label": "Grabar" });
  const flip = kind === "cam" ? h("button", { class: "ghost", onclick: () => { facing = facing === "user" ? "environment" : "user"; start(); } }, ic("girar"), "Cambiar cámara") : null;
  const along = kind === "mic" && totalDuration(project) > 0 ? toggle("Reproducir el proyecto mientras grabo (usa auriculares para que no se oiga en la grabación)", playAlong, (v) => (playAlong = v)) : null;
  const micToggle = screen ? toggle("Grabar también mi voz con el micrófono", withMic, (v) => (withMic = v)) : null;
  const choose = screen ? h("button", { class: "primary", onclick: () => start() }, "Elegir qué grabar") : null;
  const status = h("p", { class: "hint" }, screen ? "Elige una pantalla, una ventana o una pestaña. Si es una pestaña, marca «Compartir audio» para grabar también su sonido."
    : video ? "Pulsa el botón rojo para empezar." : "Pulsa el botón rojo para empezar a grabar tu voz.");
  if (screen) recBtn.hidden = true;
  let ac = null, raf = 0;

  const stop = () => {
    cancelAnimationFrame(raf); clearInterval(timer);
    for (const s of [stream, ...extra]) if (s) s.getTracks().forEach((t) => t.stop());
    extra = [];
    if (ac) ac.close().catch(() => {});
    ac = null;
  };
  async function start() {
    stop();
    try {
      if (screen) {
        const disp = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 30, max: 30 }, width: { max: 1920 }, height: { max: 1080 } },
          // sonido del sistema tal cual: sin el filtro de voz (eco, ruido, volumen automático), que lo empobrece y lo deja apagado
          audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 2, sampleRate: 48000 }, selfBrowserSurface: "exclude", surfaceSwitching: "include", systemAudio: "include" });
        extra.push(disp);
        let mic = null;
        if (withMic) { try { mic = await getMedia("mic"); extra.push(mic); } catch {} }
        // Mezcla el sonido de la pantalla y el del micrófono en una sola pista.
        const auds = [disp, mic].filter((s) => s && s.getAudioTracks().length);
        try { ac = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 48000, latencyHint: "playback" }); }
        catch { ac = new (window.AudioContext || window.webkitAudioContext)(); }
        const dest = ac.createMediaStreamDestination();
        dest.channelCount = 2;
        for (const s of auds) ac.createMediaStreamSource(s).connect(dest);
        // Solo con el sonido de la pantalla se graba su pista tal cual (sin pasar por la mezcla, que lo remuestrea);
        // con micrófono hace falta mezclar las dos en una.
        const audTracks = auds.length === 1 && auds[0] === disp ? disp.getAudioTracks() : auds.length ? dest.stream.getAudioTracks() : [];
        stream = new MediaStream([...disp.getVideoTracks(), ...audTracks]);
        disp.getVideoTracks()[0].addEventListener("ended", () => { if (rec && rec.state === "recording") rec.stop(); });
        if (choose) choose.hidden = true;
        if (micToggle) micToggle.hidden = true;
        recBtn.hidden = false;
        status.textContent = auds.length ? "Listo. Pulsa el botón rojo para empezar." : "Listo (sin sonido). Pulsa el botón rojo para empezar.";
      } else stream = await getMedia(kind, facing);
    } catch (e) {
      stop();
      if (screen && e && e.name === "NotAllowedError" && !/system|permission denied by system/i.test(e.message || "")) { status.textContent = "No se ha elegido nada. Pulsa «Elegir qué grabar» para intentarlo de nuevo."; return; }
      mediaErrorDialog(kind, e, () => openRecorder(kind, track));
      return;
    }
    if (preview) { preview.srcObject = stream; preview.classList.toggle("mirror", kind === "cam" && facing === "user"); preview.play().catch(() => {}); }
    // Medidor de nivel del sonido
    try {
      if (stream.getAudioTracks().length) {
        const mctx = ac || new (window.AudioContext || window.webkitAudioContext)();
        if (!ac) ac = mctx;
        const an = mctx.createAnalyser(); an.fftSize = 512;
        mctx.createMediaStreamSource(new MediaStream(stream.getAudioTracks())).connect(an);
        const data = new Uint8Array(an.fftSize);
        const loop = () => { an.getByteTimeDomainData(data); let m = 0; for (const v of data) m = Math.max(m, Math.abs(v - 128)); meter.firstChild.style.width = Math.min(100, m / 1.28) + "%"; raf = requestAnimationFrame(loop); };
        loop();
      }
    } catch {}
  }
  const finish = async (blob, dur) => {
    stop();
    closeDialog();
    toast("Preparando la grabación…", 20000);
    blob = await fixWebmDuration(blob, dur * 1000);
    const ext = (blob.type.includes("mp4") ? "mp4" : blob.type.includes("ogg") ? "ogg" : "webm");
    const prefix = screen ? "pantalla" : video ? "camara" : "microfono";
    const name = `${prefix}-${stamp()}.${video ? ext : ext === "mp4" ? "m4a" : ext}`;
    const recd = await importOne(new File([blob], name, { type: blob.type }), dur);
    if (!recd) return;
    let clip;
    if (video) {
      clip = { id: uid(), mediaId: recd.id, ...visualDefaults("video"), start: startAt, in: 0, out: recd.duration || dur, fit: "contain", bg: screen ? "black" : "blur", muted: false };
      if (track && track.main) {
        const base = baseTrack(project), cur = activeClip(base, startAt);
        let at = base.clips.length;
        if (cur) { at = base.clips.indexOf(cur) + 1; if (startAt > cur.start + 0.05 && startAt < clipEnd(cur) - 0.05) splitClip({ clip: cur, track: base }, startAt); }
        base.clips.splice(at, 0, clip);
      } else {
        clip.bg = "none"; clip.zoom = 0.5;
        const fits = track && track.clips.every((x) => clipEnd(x) <= clip.start || x.start >= clip.start + clipLen(clip));
        (fits ? track : trackFor(project, "video", clip.start, clipLen(clip))).clips.push(clip);
      }
    } else {
      clip = { id: uid(), kind: "audio", mediaId: recd.id, start: startAt, in: 0, out: recd.duration || dur, volume: 1, muted: false, fadeIn: 0, fadeOut: 0 };
      const fits = track && track.clips.every((x) => clipEnd(x) <= clip.start || x.start >= clip.start + clipLen(clip));
      (fits ? track : trackFor(project, "audio", clip.start, clipLen(clip))).clips.push(clip);
    }
    normalize(project);
    commit();
    select(clip.id);
    renderAll();
    toast(screen ? "Pantalla grabada y añadida." : video ? "Vídeo grabado y añadido." : "Audio grabado y añadido.");
  };
  recBtn.onclick = () => {
    if (!stream) return;
    if (!rec) {
      const mime = recMime(video && stream.getVideoTracks().length > 0);
      const opts = { ...(mime ? { mimeType: mime } : {}), ...(video ? { videoBitsPerSecond: screen ? 6_000_000 : 4_000_000 } : {}), audioBitsPerSecond: screen ? 256_000 : 128_000 };
      try { rec = new MediaRecorder(stream, opts); } catch { try { rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined); } catch { rec = new MediaRecorder(stream); } }
      chunks = [];
      rec.ondataavailable = (e) => e.data && e.data.size && chunks.push(e.data);
      rec.onstop = () => { const dur = (performance.now() - t0) / 1000; if (engine.playing) engine.pause(); finish(new Blob(chunks, { type: rec.mimeType || mime || (video ? "video/webm" : "audio/webm") }), dur); };
      startAt = engine.time;
      if (playAlong && kind === "mic") { engine.unlock(); engine.play(); }
      rec.start(1000);
      t0 = performance.now();
      timer = setInterval(() => (time.textContent = fmt((performance.now() - t0) / 1000)), 100);
      recBtn.classList.add("on"); recBtn.setAttribute("aria-label", "Parar");
      status.textContent = screen ? "Grabando… pulsa de nuevo para parar (o «Dejar de compartir» en el navegador)." : "Grabando… pulsa de nuevo para parar.";
      if (flip) flip.disabled = true;
    } else if (rec.state === "recording") rec.stop();
  };
  dialog(h("h2", {}, screen ? "Grabar la pantalla" : video ? "Grabar con la cámara" : "Grabar con el micrófono"),
    preview, micToggle, choose, meter, time, recBtn, status, along,
    h("div", { class: "btns" }, flip, h("button", { class: "ghost", onclick: () => { if (rec && rec.state === "recording") { rec.onstop = null; rec.stop(); } stop(); closeDialog(); } }, "Cancelar")));
  if (!screen) start();
}

export { canRecordScreen, chooseSource, openRecorder };
