# aula-virtual

Portal de *Herramientas Informáticas*. Los datos (alumnos, clases, copias, enlaces, quizzes y notas) viven en el **Panel Aula Virtual** (Google Sheets + Apps Script, en tu Drive). La web solo muestra lo que el Panel le permite ver a quien inició sesión.

## Estructura

```
index.html                  portal (única página en la raíz)
clases/
  clase.html                visor de carpeta (sirve para clases y EC: ?id=u1c1 · ?id=ec1u1)
  u1c1/material/m1c1.html   material 1 de la clase 1 (unidad 1)
  u1c2/  u1c4/  u1c5/  u1c7/  u1c8/   u2c1/ … u2c8/
eecc/
  quiz.html                 evaluación virtual (alumno rinde · docente ve resultados)
  ec1u1/material/  ec2u1/  ec3u1/   ec1u2/  ec2u2/  ec3u2/
  tarea.html                entrega en PDF o Excel (alumno sube su archivo · docente lo corrige y pone nota)
docente/
  quizzes.html              crear y editar quizzes
  tareas.html               crear y administrar entregas (PDF o Excel)
conexion/
  acceso.html               login (alumno: código · docente: contraseña)
  aula.js                   sesión, conexión con el Panel, cierre por inactividad
  config.js                 URL del Panel publicado (/exec)
  hoja.js                   vista previa de Excel (celdas, fórmulas, tabla dinámica, gráficos) para las entregas
  estilo.css  img/          diseño, logo, icono, ilustración del login
  materiales.json           índice de materiales (automático)
sistema/                    no se publica en la web
  google/panel.gs  api.gs   código del Panel (Apps Script)
  manifiesto.js             genera conexion/materiales.json
  plantillas/presentacion.html
  LEEME.md                  instalación y uso del Panel
```

## Orden de cada unidad

`C1 · C2 · EC1 · C4 · C5 · EC2 · C7 · C8 · EC3`: la 3, la 6 y la 9 son evaluaciones continuas.

| Sesión | ID | Carpeta del repo | Carpeta de Drive |
|---|---|---|---|
| Clase 4, unidad 1 | `u1c4` | `clases/u1c4/material/` | `NOV 2026/U1/C4 - Tema/` |
| EC 2, unidad 1 | `ec2u1` | `eecc/ec2u1/material/` | `NOV 2026/U1/EC2 - Tema/` |

En el Panel se crean con **Aula → Nueva clase / EC**: `u1 4` o `u1 ec2`.

## Qué va dónde

**Material de clase** es todo lo que no es un enlace:

| Tengo… | Va en… |
|---|---|
| HTML propio: presentación, interactivo, juego, lectura… | `clases/<id>/material/m<#>c<#>.html` (EC: `eecc/<id>/material/m<#>ec<#>.html`) |
| Imágenes / .js / .css de esos HTML | `…/material/recursos/` |
| PPT, PDF, video, Form o sílabo ya hecho (todos ven el mismo, sin copias) | Carpeta de la clase en Drive con un nombre normal, o **Aula → Compartir archivo en una clase (sin copias)** (sirve también para archivos de otra carpeta, como BIBLIOTECA) |
| Documento que **cada alumno trabaja** (aunque esté vacío) | Drive, archivo que empieza por `SEMILLA` o `profesor` → **Aula → Generar copias**. Puede haber varias semillas (un Doc y un Sheet): el alumno ve una por una con su nombre (`SEMILLA - Práctica Excel` → «Práctica Excel»). Se pueden agregar después de crear la clase; Generar copias solo crea lo que falta |

**Enlaces** (Doc o Sheet compartido, YouTube, una web, Kahoot…) van en el Panel, pestaña **Enlaces**.

**Quizzes** se crean en la web: **Mis quizzes**, vinculados a una clase o EC, o como **repaso general** (sale en el inicio, en «Repasos»). Cada alternativa puede llevar un mensaje (💬) que el alumno ve al revisar si se activa «Ve por qué se equivocó».

### Ficha de cada material

El alumno no ve `m1c1`: ve lo que diga la ficha del `<head>`:

```html
<meta name="material-titulo" content="Partes de la computadora">
<meta name="material-tipo" content="interactivo">
<meta name="material-descripcion" content="Explora en 3D cada componente.">
<script src="../../../conexion/aula.js" data-proteger></script>
```

- **Tipos**: `presentacion` · `interactivo` · `juego` · `lectura` · `video` · `practica`.
- **Orden**: el número después de la `m` (m1, m2, m3…).
- **Presentaciones en HTML**: copia `sistema/plantillas/presentacion.html`. Se navega con flechas o deslizando, y la tecla F pone pantalla completa.
- **Botón "Ir a mi documento"** dentro de un material:
  ```js
  const docs = await Aula.miDocumento();     // la clase sale de la carpeta del archivo
  docs.filter(d => d.url).forEach(d => window.open(d.url, "_blank", "noopener"));
  ```

`conexion/materiales.json` se regenera solo con GitHub Actions al subir cambios a `clases/` o `eecc/`. A mano: `node sistema/manifiesto.js`.

## Accesos

- **Alumno**: escribe su código. Solo entra si en el Panel está **Activo y con grupo**. Si comparte PC, su compañero se agrega desde el portal y cada uno ve su propio documento.
- **Docente**: contraseña cifrada en Apps Script. Se cambia desde el portal o, si la olvidas, en el Panel con **Aula → Contraseña docente**.
- La sesión vive solo en esa pestaña y se cierra tras **20 minutos sin uso**.

## Quizzes

- Cada quiz es una **EC virtual** (EC1–EC3 de una unidad, sale dentro de la carpeta de esa EC) o un **quiz de clase** (sale dentro de la carpeta de la clase). Sin clase, sale en el inicio.
- Estado: **Oculto** (no lo ven) · **Cerrado** (lo ven, no pueden rendirlo, sí ven su nota) · **Abierto**. Se cambia desde la lista, sin entrar al editor.
- Opciones por quiz: **repetir** (se queda la nota más alta; eliges cuántas veces en total, de 2 a 10, o sin límite), **ver su puntaje** al terminar (por defecto sí), **ver sus errores** con la respuesta correcta (por defecto no).
- Preguntas de 2 a 5 alternativas. Cada alumno recibe **10 al azar por defecto** (editable); preguntas y alternativas salen en orden aleatorio.
- **Puntos por pregunta** (opcional): las que no tienen puntos se reparten lo que falta para 20. El editor avisa si faltan o sobran. Si al alumno le tocan solo algunas, su nota se ajusta a 20.
- **Descuento por salir**: −1 punto por cada vez que cambia de pestaña, minimiza o cierra el quiz sin terminar (activado por defecto). Se le advierte al empezar, con una animación, y se le avisa en el momento.
- **Pantalla completa**: el quiz entra al pulsar «Comenzar» y sale al terminar. Si el alumno sale con Esc, la pregunta se tapa hasta que vuelva (no descuenta). En iPhone no existe: funciona sin ella.
- **Retomar**: el avance se guarda en el Panel tras cada respuesta. Si cierra, recarga o se apaga la PC, al volver a entrar (también desde otra PC) continúa en la misma pregunta. En resultados ves quién lo tiene a medias. Requiere `api.gs` versión **9** publicado como **Nueva versión**.
- **Importar desde .txt**: botón «Subir archivo .txt» (o arrastrar). «Descargar plantilla» trae el formato explicado: `1.` pregunta, `a)` alternativas, `*` la correcta, `[2]` puntos, `TEMA:`, `TITULO:`, `MOSTRAR:`. También acepta el CSV del quiz antiguo.
- El alumno **nunca recibe las respuestas correctas** mientras rinde: corrige el Panel. Se detecta el cambio de pestaña.
- Las notas quedan en la pestaña **Resultados** del Panel y se pueden **descargar en CSV (Excel)** desde la página de resultados. La corrección de nota y el reinicio se hacen desde la web.

## Entregas en PDF

Para que el alumno **suba su trabajo en PDF sin cuenta de Google** (entra con su código) y tú lo corrijas en el navegador.

- Se crean en **Entregas en PDF** (botón del inicio, modo docente): título, clase o EC donde aparece, indicaciones y si el alumno **ve su nota y la corrección**. Estado: **Oculta** · **Abierta** · **Cerrada** (la ven, no suben) · **Devuelta** (cerrada; cada alumno ve su nota y pulsa «Descargar mi evaluación» para bajar su PDF con tus marcas y el sello). Con «Ven su nota apenas la guardes» apagado, la nota se ve recién al devolver.
- El alumno la ve dentro de su carpeta («Entregas en PDF»), elige su PDF (máx. 10 MB) y lo envía. Puede cambiarlo mientras esté abierta y **no** lo hayas calificado. Si comparten PC, cada uno sube el suyo.
- Se guarda en tu Drive: `carpeta de la clase / ENTREGAS PDF / <título> / G1-03 - APELLIDOS NOMBRES - <título>.pdf` (privado).
- **Corregir**: «Ver entregas y calificar» → clic en el alumno. Herramientas: mover, lápiz, resaltador, texto, ✓, ✗, **sello con la nota** (al ponerlo queda seleccionado: en la barra azul ajustas su tamaño y la nota que muestra; vacío = la nota de arriba), borrar, deshacer (Ctrl+Z), colores, grosor y zoom. «Guardar y siguiente →» pasa a la próxima entrega que aún no tiene nota (salta las ya calificadas).
- Al guardar: la nota (0–20) y el comentario quedan en la pestaña **EnviosPDF**, y una copia del PDF **con tus marcas** se guarda junto al original como «CORREGIDO - …» (el original no se toca). Puedes volver a abrirlo y seguir editando las marcas.
- **Descargar notas (Excel)**: CSV con grupo, N°, código, alumno, nota, comentario y estado (también los que no entregaron). El botón ⬇ del visor descarga el PDF corregido; «🗑 Eliminar entrega» borra el PDF de un alumno que se equivocó de archivo (va a la papelera de tu Drive y puede volver a subirlo).
- Requiere el `api.gs` nuevo (versión 3) publicado como **Nueva versión**; si no, la web avisa.

## Entregas en Excel

Igual que las de PDF, pero el alumno sube su **hoja de cálculo** (.xlsx; también .xls u .ods). Al crear la entrega eliges **¿Qué suben los alumnos?** → *PDF*, *Excel (.xlsx)* o *PDF o Excel*.

- **Alumno**: en Google Sheets, **Archivo → Descargar → Microsoft Excel (.xlsx)** y lo sube en la entrega (máx. 10 MB). La web le explica cómo.
- **Docente** («Ver entregas y calificar» → clic en el alumno): ves su archivo como en Sheets, con sus pestañas, colores, celdas combinadas, **filas inmovilizadas**, **casillas**, **desplegables** (▼), **formato condicional** aplicado, la **tabla dinámica** (se calcula con sus datos, porque Google no guarda el resultado en el .xlsx) y los **gráficos**.
  - Clic en una celda → la barra **fx** muestra su **fórmula** (nombres en español; botón ES/EN), su resultado, y si tiene desplegable o formato condicional.
  - **Ver fórmulas** las muestra dentro de las celdas; **Señalar fórmulas** marca en verde las celdas con fórmula.
  - **Resumen** (panel derecho): lo que hizo en cada hoja (inmovilizado, reglas de formato condicional con su color, desplegables con sus opciones, casillas marcadas, tabla dinámica con filas/valores, gráfico con su tipo y datos, celdas «Nota/Total» que calcula el archivo). Clic en un elemento y lo señala en la hoja.
  - **Marcas**: selecciona una celda y pon ✓, ✗ o 💬 comentario (teclas 1 y 2). Se guardan con la nota y el comentario. Al **devolver**, el alumno pulsa «Ver mi evaluación» y ve su hoja con tus marcas (y puede descargar su archivo).
  - **Google Sheets ↗**: crea una sola vez una copia convertida en tu Drive (`VISTA - …`, junto al original) para revisarla completa.
- Ojo: el .xlsx de Google **no guarda los colores de los desplegables («chips»)**; si una tarea pide eso, revísalo con un enlace o en clase.
- Requiere el `api.gs` versión **5** publicado como **Nueva versión** y el servicio **Drive API** (el mismo que ya usa «Importar alumnos»).

Instalación del Panel: [`sistema/LEEME.md`](sistema/LEEME.md).
