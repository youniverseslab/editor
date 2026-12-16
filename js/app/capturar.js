// Editor de vídeo · capturar fotograma
import "./transcribir.js";
import { $, fmt, h, toast } from "./utilidades.js";
import { Adjuster } from "../gl.js";
import { activeClip, baseTrack, clipEnd, normalize, totalDuration, trackFor, uid } from "../model.js";
import { closeDialog, dialog } from "./dialogos.js";
import { commit, engine, project, select } from "./estado.js";
import { importOne, visualDefaults } from "./importar.js";
import { outputSize } from "../export.js";
import { renderAll } from "../app.js";
import { renderFrame } from "../render.js";
import { saveButtons, stamp } from "./exportar.js";
import { splitClip } from "./acciones.js";

// ---------- capturar fotograma ----------
async function captureFrame() {
  if (!totalDuration(project)) return;
  engine.pause();
  const { W, H } = outputSize(project.format, "1080");
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const ctx = c.getContext("2d", { alpha: false });
  const adj = new Adjuster();
  // Espera a que los vídeos estén colocados en este instante (si no, saldría negro).
  engine.sync(false);
  for (let i = 0; i < 60; i++) {
    if (engine.activeReady() && renderFrame(ctx, W, H, project, engine.time, (cl, tr) => engine.sourceFor(cl, tr), { adjuster: adj, noFade: false }) !== false) break;
    await new Promise((r) => setTimeout(r, 50));
    engine.sync(false);
  }
  renderFrame(ctx, W, H, project, engine.time, (cl, tr) => engine.sourceFor(cl, tr), { adjuster: adj, force: true, noFade: false });
  const blob = await new Promise((r) => c.toBlob(r, "image/png"));
  const name = `fotograma-${stamp()}-${fmt(engine.time).replace(/[:.]/g, "")}.png`;
  const url = URL.createObjectURL(blob);
  const addAs = async (where) => {
    closeDialog();
    const rec = await importOne(new File([blob], name, { type: "image/png" }));
    if (!rec) return;
    const t = engine.time;
    const clip = { id: uid(), mediaId: rec.id, ...visualDefaults("image"), dur: 2, fit: "contain", bg: "black", start: t };
    if (where === "main") {
      // Congela la imagen: corta el clip principal por aquí y mete el fotograma en medio.
      const base = baseTrack(project);
      const cur = activeClip(base, t);
      let at = base.clips.length;
      if (cur) {
        at = base.clips.indexOf(cur) + 1;
        if (t > cur.start + 0.05 && t < clipEnd(cur) - 0.05) splitClip({ clip: cur, track: base }, t);
      }
      base.clips.splice(at, 0, clip);
    } else {
      clip.fit = "contain"; clip.bg = "none"; clip.zoom = 0.6;
      trackFor(project, "video", t, 2).clips.push(clip);
    }
    normalize(project);
    commit();
    select(clip.id);
    renderAll();
    toast(where === "main" ? "Fotograma insertado en la pista principal (2 s)." : "Fotograma añadido como capa.");
  };
  dialog(h("h2", {}, "Fotograma capturado"),
    h("p", {}, `${W}×${H} · en ${fmt(engine.time)}`),
    h("img", { src: url, alt: "Fotograma", class: "frame-prev" }),
    h("div", { class: "btns" },
      ...saveButtons(name, blob, "image/png", "png", "imagen"),
      h("button", { class: "ghost", onclick: () => addAs("main") }, "Insertar en la pista principal"),
      h("button", { class: "ghost", onclick: () => addAs("layer") }, "Añadir como capa"),
      h("button", { class: "ghost", onclick: () => { closeDialog(); URL.revokeObjectURL(url); } }, "Cerrar")));
}
$("#btn-frame").addEventListener("click", captureFrame);

export { captureFrame };
