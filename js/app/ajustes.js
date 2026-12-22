// Secuencia · panel de ajustes del clip seleccionado
import "./separador.js";
import { $, fmt, h, ic, isDesktop, toast } from "./utilidades.js";
import { ADJUST_PRESETS, BLENDS, applyPreset, clipLen, totalDuration } from "../model.js";
import { EFFECTS, TRANSITIONS } from "../render.js";
import { commit, engine, findSel, project, sel, selClips, setSelection } from "./estado.js";
import { deleteSelected, duplicateSelected, layerMove, moveMain } from "./acciones.js";
import { layoutPreview, requestDraw } from "./vista-previa.js";
import { media } from "../engine.js";
import { openTranscribe } from "./transcribir.js";
import { outputSize } from "../export.js";
import { renderAll } from "../app.js";
import { renderTimeline } from "./linea-tiempo.js";

// ---------- panel de ajustes ----------
function showPanel(open) {
  $("#panel").classList.toggle("open", !!open);
  const landscapePhone = matchMedia("(max-height: 520px) and (orientation: landscape)").matches;
  $("#app").classList.toggle("sheet", !!open && !isDesktop() && !landscapePhone);
  layoutPreview();
  if (!open) renderTimeline();
}
$("#panel-close").addEventListener("click", () => showPanel(false));

function slider(label, value, min, max, step, show, onInput) {
  const out = h("span", {}, show(value));
  const inp = h("input", { type: "range", min, max, step, value,
    oninput: () => { const v = parseFloat(inp.value); out.textContent = show(v); onInput(v); requestDraw(); },
    onchange: () => { commit(); renderTimeline(); } });
  return h("div", { class: "field" }, h("label", {}, label, out), inp);
}
function chips(label, options, value, onPick) {
  const wrap = h("div", { class: "chips" });
  for (const [v, l] of options) {
    wrap.append(h("button", { class: v === value ? "on" : "", "data-v": v, onclick: () => {
      for (const b of wrap.children) b.classList.toggle("on", b.dataset.v === v);
      onPick(v); commit(); requestDraw(); renderTimeline();
    } }, l));
  }
  return h("div", { class: "field" }, label ? h("div", { class: "lbl" }, label) : null, wrap);
}
function toggle(label, value, onSet) {
  const inp = h("input", { type: "checkbox", checked: !!value, onchange: () => { onSet(inp.checked); commit(); requestDraw(); renderTimeline(); } });
  return h("div", { class: "field" }, h("label", { class: "toggle" }, inp, label));
}
function numField(label, value, min, step, onSet) {
  const inp = h("input", { type: "number", min, step, value: (+value).toFixed(1), onchange: () => { onSet(Math.max(min, parseFloat(inp.value) || min)); commit(); renderAll(); } });
  return h("div", { class: "field" }, h("label", {}, label), inp);
}
function colorField(label, value, onSet) {
  const colors = ["#ffffff", "#000000", "#ffd400", "#ff4d4d", "#6c5ce7", "#2fd3a0", "#3ba3ff", "#ff7ac6", "#d9a066", "#1b2a6b"];
  const sw = h("div", { class: "swatches" });
  const picker = h("input", { type: "color", value, oninput: () => { onSet(picker.value); requestDraw(); }, onchange: () => { commit(); renderPanel(); } });
  for (const c of colors) sw.append(h("button", { class: c === value ? "on" : "", style: `background:${c}`, "aria-label": c,
    onclick: () => { onSet(c); commit(); renderPanel(); requestDraw(); } }));
  sw.append(picker);
  return h("div", { class: "field" }, h("div", { class: "lbl" }, label), sw);
}
const section = (t) => h("h3", { class: "sec" }, t);
let soundToo = true; // las transiciones también funden el audio del vídeo
const actions = (...btns) => h("div", { class: "actions" }, ...btns);
const pct = (v) => Math.round(v * 100) + "%";
const secs = (v) => (v > 0 ? v.toFixed(1) + " s" : "No");
const signed = (v) => (v > 0 ? "+" : "") + Math.round(v * 100);
const syncAudio = () => engine.sync(engine.playing);

let panelOf = ""; // de qué clips son los ajustes que se ven
function renderPanel() {
  const body = $("#panel-body");
  const same = panelOf === (panelOf = [...sel].join()), y = body.scrollTop;
  body.textContent = "";
  // al cambiar un ajuste se queda donde estaba; al pasar a otro clip, empieza arriba
  queueMicrotask(() => { body.scrollTop = same ? y : 0; });
  const f = findSel();
  const title = $("#panel-title");
  if (sel.size > 1) { renderMultiPanel(); return; }
  if (!f) {
    title.textContent = "Proyecto";
    const o = outputSize(project.format, "1080");
    body.append(
      h("p", { class: "hint" }, `Formato ${project.format} · ${o.W}×${o.H} · ${fmt(totalDuration(project))}`),
      section("Cómo se apilan las capas"),
      h("ul", { class: "hint layers-help" },
        h("li", {}, ic("texto"), " ", h("b", {}, "Textos"), " — siempre encima de todo."),
        h("li", {}, ic("efectos"), " ", h("b", {}, "Color y efectos"), " — tiñe, corrige y aplica efectos (VHS, glitch…) a lo que tiene debajo."),
        h("li", {}, ic("capa"), " ", h("b", {}, "Vídeo e imagen"), " — las capas de arriba se superponen a las de abajo. ", ic("estrella"), " es la pista principal."),
        h("li", {}, ic("audio"), " ", h("b", {}, "Audio"), " — música y sonidos, mezclados con el sonido de los vídeos.")),
      h("p", { class: "hint" }, "Toca un clip para editarlo. Arrastra un clip seleccionado arriba o abajo para cambiarlo de capa. Con ", ic("ojo"), " ocultas una capa y con ", ic("sonido"), " la silencias."),
    );
    return;
  }
  panelFor(f.clip, f.track, false, [f.clip]);
}

const CAT = (c) => (c.kind === "video" || c.kind === "image" ? "visual" : c.kind);
const CAT_NAME = { visual: "vídeos y fotos", text: "textos", adjust: "capas de color y luz", audio: "audios" };

function renderMultiPanel() {
  const body = $("#panel-body"), title = $("#panel-title");
  body.textContent = "";
  const list = selClips();
  const cats = new Set(list.map((f) => CAT(f.clip)));
  if (cats.size === 1) {
    const clips = list.map((f) => f.clip);
    // Un «clip» que reparte cada cambio entre todos los seleccionados.
    const s = new Proxy({}, {
      get: (_, k) => clips[0][k],
      set: (_, k, v) => { for (const c of clips) c[k] = v; return true; },
    });
    panelFor(s, { main: list.every((f) => f.track.main) }, true, clips);
    return;
  }
  title.textContent = `${list.length} elementos`;
  const count = {};
  for (const f of list) count[CAT(f.clip)] = (count[CAT(f.clip)] || 0) + 1;
  body.append(
    h("p", { class: "hint" }, Object.entries(count).map(([k, n]) => `${n} ${CAT_NAME[k]}`).join(" · ")),
    h("p", { class: "hint" }, "Son de tipos distintos. Si seleccionas solo textos, solo audios o solo vídeos y fotos, podrás cambiar sus ajustes a la vez."),
    actions(h("button", { onclick: () => setSelection([]) }, "Quitar selección"), h("button", { class: "danger", onclick: deleteSelected }, `Eliminar ${list.length}`)),
  );
}

function panelFor(s, tr, multi, clips) {
  const body = $("#panel-body"), title = $("#panel-title");
  const n = clips.length;
  const kinds = new Set(clips.map((c) => c.kind));
  const only = (k) => kinds.size === 1 && kinds.has(k);
  const pre = multi ? `${n} × ` : "";
  const isAudio = s.kind === "audio";
  const layerBtns = multi ? [] : tr.main
    ? [h("button", { onclick: () => moveMain(-1) }, ic("anterior"), "Antes"), h("button", { onclick: () => moveMain(1) }, "Después", ic("siguiente")), h("button", { onclick: () => layerMove(-1) }, ic("arriba"), "Pasar a una capa")]
    : [h("button", { onclick: () => layerMove(-1) }, ic("arriba"), isAudio ? "Pista de arriba" : "Capa de arriba"), h("button", { onclick: () => layerMove(1) }, ic("abajo"), isAudio ? "Pista de abajo" : "Capa de abajo")];
  const common = multi
    ? [h("button", { onclick: () => setSelection([]) }, "Quitar selección"), h("button", { class: "danger", onclick: deleteSelected }, `Eliminar ${n}`)]
    : [h("button", { onclick: duplicateSelected }, "Duplicar"), h("button", { class: "danger", onclick: deleteSelected }, "Eliminar")];

  if (s.kind === "video" || s.kind === "image") {
    const m = media.get(s.mediaId);
    title.textContent = pre + (only("image") ? "Foto" : only("video") ? "Vídeo" : "Vídeos y fotos") + (multi ? "" : tr.main ? " · pista principal" : " · capa");
    body.append(h("p", { class: "hint" }, multi ? "Los cambios se aplican a todos los seleccionados." : (m ? m.name : "") + " · " + fmt(clipLen(s))));
    if (only("image")) body.append(numField("Duración (segundos)", s.dur, 0.2, 0.1, (v) => (s.dur = v)));
    if (!tr.main && !multi) body.append(numField("Empieza en el segundo", s.start, 0, 0.1, (v) => (s.start = v)));

    if (!tr.main) {
      body.append(section("Capa: opacidad y fusión"));
      body.append(slider("Opacidad", s.opacity ?? 1, 0, 1, 0.01, pct, (v) => (s.opacity = v)));
      body.append(chips("Fusión con lo de debajo", BLENDS, s.blend || "source-over", (v) => (s.blend = v)));
      body.append(h("p", { class: "hint" }, "Para overlays (polvo, luces, grano, partículas…) ponlos en una capa encima: con fondo negro usa «Pantalla» o «Sumar luz»; con fondo blanco, «Multiplicar». Gasta mucho menos que los efectos."));
      body.append(actions(h("button", { onclick: () => {
        const apply = (c) => { c.blend = "screen"; c.opacity = 0.85; c.fit = "cover"; c.zoom = 1; c.x = 0; c.y = 0; };
        if (multi) selClips().forEach((f) => !f.track.main && apply(f.clip)); else apply(s);
        commit(); renderPanel(); requestDraw(); toast("Listo: a pantalla completa y en modo «Pantalla».");
      } }, ic("efectos"), "Usar como overlay")));
    }
    body.append(section("Imagen"));
    body.append(chips("Encaje", [["cover", "Rellenar"], ["contain", "Ajustar"]], s.fit, (v) => { s.fit = v; renderPanel(); }));
    if (tr.main && s.fit === "contain") body.append(chips("Fondo", [["blur", "Desenfocado"], ["black", "Negro"], ["white", "Blanco"]], s.bg || "blur", (v) => (s.bg = v)));
    body.append(slider("Tamaño", s.zoom || 1, 0.1, 4, 0.01, pct, (v) => (s.zoom = v)));
    body.append(h("div", { class: "row2" },
      slider("Horizontal", s.x || 0, -1.5, 1.5, 0.01, pct, (v) => (s.x = v)),
      slider("Vertical", s.y || 0, -1.5, 1.5, 0.01, pct, (v) => (s.y = v))));
    if (tr.main) body.append(slider("Opacidad", s.opacity ?? 1, 0, 1, 0.01, pct, (v) => (s.opacity = v)));

    body.append(section("Transiciones"));
    const tIn = s.tIn || (s.vFadeIn > 0 ? "fade" : "none"), tOut = s.tOut || (s.vFadeOut > 0 ? "fade" : "none");
    const nameIn = { black: "Desde negro", white: "Desde blanco" }, nameOut = { black: "A negro", white: "A blanco" };
    body.append(chips("Entrada", TRANSITIONS.map(([k, l]) => [k, nameIn[k] || l]), tIn, (v) => {
      s.tIn = v; s.vFadeIn = 0; if (!(s.tInDur > 0)) s.tInDur = 0.6;
      if (soundToo && s.kind === "video") s.aFadeIn = v === "none" ? 0 : s.tInDur;
      renderPanel();
    }));
    if (tIn !== "none") body.append(slider("Duración de la entrada", s.tInDur || 0.6, 0.1, 3, 0.1, secs, (v) => { s.tInDur = v; if (soundToo && s.kind === "video") s.aFadeIn = v; }));
    body.append(chips("Salida", TRANSITIONS.map(([k, l]) => [k, nameOut[k] || l]), tOut, (v) => {
      s.tOut = v; s.vFadeOut = 0; if (!(s.tOutDur > 0)) s.tOutDur = 0.6;
      if (soundToo && s.kind === "video") s.aFadeOut = v === "none" ? 0 : s.tOutDur;
      // En la pista principal, el clip siguiente entra con la misma transición (p. ej. a negro → desde negro).
      if (!multi && tr.main) {
        const next = tr.clips[tr.clips.indexOf(clips[0]) + 1];
        if (next && ["black", "white", "zoom", "glitch", "fade"].includes(v) && (!next.tIn || next.tIn === "none" || next.tIn === tOut)) {
          next.tIn = v; next.tInDur = s.tOutDur; next.vFadeIn = 0;
          if (soundToo && next.kind === "video") next.aFadeIn = s.tOutDur;
        }
      }
      renderPanel();
    }));
    if (tOut !== "none") body.append(slider("Duración de la salida", s.tOutDur || 0.6, 0.1, 3, 0.1, secs, (v) => { s.tOutDur = v; if (soundToo && s.kind === "video") s.aFadeOut = v; }));
    if (only("video")) body.append(toggle("Fundir también el sonido con la transición", soundToo, (v) => { soundToo = v; }));

    if (only("video")) {
      body.append(section(multi ? "Sonido de los vídeos" : "Sonido del vídeo"));
      if (!multi) body.append(actions(h("button", { onclick: () => openTranscribe("clip") }, ic("subtitulos"), "Transcribir a texto")));
      body.append(toggle(multi ? "Silenciar su sonido" : "Silenciar el sonido de este clip", s.muted, (v) => { s.muted = v; syncAudio(); }));
      body.append(slider("Volumen", s.volume ?? 1, 0, 2, 0.05, pct, (v) => { s.volume = v; syncAudio(); }));
      body.append(h("div", { class: "row2" },
        slider("Fundido de entrada", s.aFadeIn || 0, 0, 5, 0.1, secs, (v) => (s.aFadeIn = v)),
        slider("Fundido de salida", s.aFadeOut || 0, 0, 5, 0.1, secs, (v) => (s.aFadeOut = v))));
    }
    body.append(actions(...layerBtns,
      h("button", { onclick: () => { s.zoom = tr.main ? 1 : 0.55; s.x = 0; s.y = 0; commit(); renderPanel(); requestDraw(); } }, "Centrar"),
      ...common));
  } else if (s.kind === "text") {
    title.textContent = pre + (multi ? "Textos" : "Texto");
    if (multi) body.append(h("p", { class: "hint" }, "Los cambios de estilo se aplican a todos los textos seleccionados."));
    else {
      const ta = h("textarea", { value: s.text, oninput: () => { s.text = ta.value; requestDraw(); }, onchange: () => { commit(); renderTimeline(); } });
      body.append(h("div", { class: "field" }, h("label", {}, "Texto"), ta));
    }
    body.append(slider("Tamaño", s.size, 0.02, 0.3, 0.005, (v) => Math.round(v * 1000) / 10, (v) => (s.size = v)));
    body.append(colorField("Color", s.color, (v) => (s.color = v)));
    body.append(chips("Estilo", [["outline", "Contorno"], ["box", "Caja"], ["shadow", "Sombra"]], s.style, (v) => (s.style = v)));
    body.append(chips("Fuente", [["sans", "Moderna"], ["display", "Impacto"], ["serif", "Clásica"], ["round", "Redonda"], ["mono", "Máquina"]], s.font, (v) => (s.font = v)));
    body.append(chips("Alineación", [["left", "Izquierda"], ["center", "Centro"], ["right", "Derecha"]], s.align || "center", (v) => (s.align = v)));
    body.append(toggle("Negrita", s.bold, (v) => (s.bold = v)));
    body.append(toggle("Aparecer y desaparecer suavemente", s.fade !== false, (v) => (s.fade = v)));
    body.append(h("div", { class: "row2" },
      slider("Horizontal", s.x, 0.02, 0.98, 0.01, pct, (v) => (s.x = v)),
      slider("Vertical", s.y, 0.02, 0.98, 0.01, pct, (v) => (s.y = v))));
    body.append(multi ? numField("Duran (s)", s.dur, 0.2, 0.1, (v) => (s.dur = v))
      : h("div", { class: "row2" }, numField("Empieza (s)", s.start, 0, 0.1, (v) => (s.start = v)), numField("Dura (s)", s.dur, 0.2, 0.1, (v) => (s.dur = v))));
    body.append(actions(...layerBtns, ...common));
  } else if (s.kind === "adjust") {
    title.textContent = pre + "Color, luz y efectos";
    body.append(h("p", { class: "hint" }, "Afecta a todas las capas de vídeo e imagen que tiene debajo, no a los textos."));
    body.append(chips("Estilo", Object.entries(ADJUST_PRESETS).map(([k, v]) => [k, v.label]), s.preset, (v) => { applyPreset(s, v); renderPanel(); }));
    body.append(section("Luz"));
    body.append(slider("Brillo", s.bright, -0.5, 0.5, 0.01, signed, (v) => (s.bright = v)));
    body.append(slider("Contraste", s.contrast, -0.6, 1, 0.01, signed, (v) => (s.contrast = v)));
    body.append(slider("Viñeta", s.vignette, 0, 1, 0.01, pct, (v) => (s.vignette = v)));
    body.append(section("Color"));
    body.append(slider("Saturación", s.sat, -1, 1, 0.01, signed, (v) => (s.sat = v)));
    body.append(slider("Temperatura", s.temp, -1, 1, 0.01, signed, (v) => (s.temp = v)));
    body.append(slider("Tinte", s.tint, -1, 1, 0.01, signed, (v) => (s.tint = v)));
    body.append(section("Efecto"));
    body.append(chips("", EFFECTS, s.fx || "none", (v) => { s.fx = v; if (s.fxAmt == null) s.fxAmt = 0.7; renderPanel(); }));
    if (s.fx && s.fx !== "none") body.append(slider("Intensidad del efecto", s.fxAmt ?? 0.7, 0, 1, 0.01, pct, (v) => (s.fxAmt = v)));
    body.append(section("Capa de color"));
    body.append(colorField("Color", s.color, (v) => (s.color = v)));
    body.append(slider("Intensidad", s.colorAmt, 0, 1, 0.01, pct, (v) => (s.colorAmt = v)));
    body.append(chips("Fusión", BLENDS.filter(([k]) => k !== "source-over").concat([["source-over", "Normal"]]), s.colorBlend, (v) => (s.colorBlend = v)));
    body.append(section("Tiempo"));
    body.append(h("div", { class: "row2" },
      slider("Entra en", s.fadeIn || 0, 0, 3, 0.1, secs, (v) => (s.fadeIn = v)),
      slider("Sale en", s.fadeOut || 0, 0, 3, 0.1, secs, (v) => (s.fadeOut = v))));
    body.append(multi ? numField("Duran (s)", s.dur, 0.2, 0.1, (v) => (s.dur = v))
      : h("div", { class: "row2" }, numField("Empieza (s)", s.start, 0, 0.1, (v) => (s.start = v)), numField("Dura (s)", s.dur, 0.2, 0.1, (v) => (s.dur = v))));
    body.append(actions(...layerBtns, ...common));
  } else {
    const m = media.get(s.mediaId);
    title.textContent = pre + "Audio";
    body.append(h("p", { class: "hint" }, multi ? "Los cambios se aplican a todos los audios seleccionados." : (m ? m.name : "") + " · " + fmt(clipLen(s))));
    if (!multi) body.append(actions(h("button", { onclick: () => openTranscribe("clip") }, ic("subtitulos"), "Transcribir a texto")));
    body.append(toggle(multi ? "Silenciarlos" : "Silenciar este audio", s.muted, (v) => { s.muted = v; syncAudio(); }));
    body.append(slider("Volumen", s.volume ?? 1, 0, 2, 0.05, pct, (v) => { s.volume = v; syncAudio(); }));
    body.append(h("div", { class: "row2" },
      slider("Fundido de entrada", s.fadeIn || 0, 0, 5, 0.1, secs, (v) => (s.fadeIn = v)),
      slider("Fundido de salida", s.fadeOut || 0, 0, 5, 0.1, secs, (v) => (s.fadeOut = v))));
    if (!multi) body.append(numField("Empieza en el segundo", s.start, 0, 0.1, (v) => (s.start = v)));
    body.append(section("Mezcla con los vídeos"));
    const videos = project.tracks.filter((x) => x.kind === "video").flatMap((x) => x.clips).filter((c) => c.kind === "video");
    if (videos.length) {
      const avg = videos.reduce((a, c) => a + (c.muted ? 0 : c.volume ?? 1), 0) / videos.length;
      body.append(slider("Sonido original de los vídeos", avg, 0, 2, 0.05, pct, (v) => { videos.forEach((c) => { c.volume = v; c.muted = v === 0; }); syncAudio(); }));
      body.append(actions(
        h("button", { onclick: () => { videos.forEach((c) => (c.muted = true)); commit(); renderAll(); syncAudio(); } }, "Silenciar vídeos"),
        h("button", { onclick: () => { videos.forEach((c) => { c.muted = false; c.volume = 1; }); commit(); renderAll(); syncAudio(); } }, "Restaurar vídeos")));
    } else body.append(h("p", { class: "hint" }, "Aún no hay vídeos con sonido."));
    body.append(actions(...layerBtns, ...common));
  }
}

export { chips, renderPanel, showPanel, toggle };
