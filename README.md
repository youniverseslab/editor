# Editor de vídeo · YOUNIVERSES Lab

Editor de vídeo en el navegador: capas, textos, música, subtítulos automáticos y exportación en el propio dispositivo.

👉 **https://youniverseslab.github.io/editor**

Se publica en la ruta `/editor` de la web del Lab y usa algunos archivos comunes de la web principal
([youniverseslab.github.io](https://github.com/youniverseslab/youniverseslab.github.io)): `/site.js` (idioma, instalar como app),
`/i18n.js` (traducción al inglés) y los iconos.

Sin dependencias ni instalación: HTML, CSS y JavaScript.

## Cómo está organizado el código

Módulos ES (`import`/`export`) en `js/`; `index.html` carga solo `js/app.js`.

- `js/app.js`: arranque. El resto de la interfaz está en `js/app/`, un módulo por función: `utilidades`, `estado` (proyecto, selección, deshacer y guardado), `vista-previa`, `linea-tiempo`, `linea-tiempo-gestos`, `vista-previa-gestos`, `importar`, `acciones`, `reproduccion`, `separador`, `ajustes`, `dialogos`, `ejemplo` (tutorial y proyecto de ejemplo), `exportar`, `grabar`, `transcribir` y `capturar`.
- El motor está en los demás archivos de `js/`: `engine`, `render`, `model`, `export`, `export-fast`, `audio`, `gl`, `demux`, `mp4mux`, `frames`, `webmfix`, `store`, `tour` y el worker `transcribe-worker`.
- `js/app.js` se separó así el 16/12/2026 sin cambiar nada de cómo se ve ni de cómo funciona. Dos reglas para no romperlo:
  - **Orden:** cada módulo de `js/app/` importa primero el anterior (`import "./anterior.js";`), y `app.js` importa primero `capturar.js`. Así el código se ejecuta en el mismo orden que cuando era un solo archivo. Un módulo nuevo se mete en esa cadena.
  - **Variables compartidas:** un módulo no puede reasignar una variable importada. Las que se cambian desde otros módulos (`project`, `sel`, `selected`, `undoStack`, `redoStack`, `lastSnap`, `exporting`, `pps`, `saveWarned` en `estado.js` y `multiMode` en `linea-tiempo-gestos.js`) tienen su función `set…` (por ejemplo, `setProject(blankProject())`).
