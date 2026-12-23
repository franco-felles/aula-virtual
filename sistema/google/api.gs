/* ==========================================================
   API WEB  ·  lo que la página (Vercel) le pide al Panel

   Va en el MISMO proyecto de Apps Script que panel.gs, como un segundo archivo
   (Archivos → + → Secuencia de comandos → "api").
   Se publica: Implementar → Nueva implementación → Aplicación web
               Ejecutar como: Yo · Quién tiene acceso: Cualquier persona
   La URL (/exec) va en config.js de la web.

   La web siempre hace POST con JSON {accion, token, ...} y recibe {ok, ...} o {ok:false, error}.
   Seguridad:
     · Alumno: entra con su código; solo si está "Activo" y con grupo en la pestaña Alumnos.
     · Docente: contraseña guardada cifrada (SHA-256 + sal) en Propiedades del script,
       nunca en la hoja ni en la web. Se cambia desde la web o desde Aula → Contraseña docente.
     · Cada login recibe un token que dura 6 h; la web solo ve los datos de quien inició sesión.
   ========================================================== */

const TOKEN_SEG = 6 * 60 * 60;
const VERSION_API = 9;          // 9 = quizzes: límite de veces (MAXINTENTOS) y retomar el intento si se cierra (quizIniciar/quizAvance) · 8 = registro de envíos de enlace + documento (envioVer/envioRegistrar/envioLista) · 7 = poner una imagen en el documento del alumno (docImagen) · 2 = quizzes con mensaje por alternativa y RETRO · 3 = entregas en PDF · 4 = devolver evaluaciones (el alumno descarga su PDF corregido) · 5 = entregas en Excel · 6 = evaluaciones en HTML con revisión del docente (la web avisa si el Panel tiene una versión menor)
const CAB_QUIZ = ["ID", "TITULO", "CLASE", "MOSTRAR", "ABIERTO", "NPREG", "PREGUNTAS", "ACTUALIZADO", "OCULTO", "REPETIR", "PUNTAJE", "ERRORES", "PENALIZAR", "RETRO", "MAXINTENTOS"];
const CAB_RES = ["QUIZ", "CODIGO", "ALUMNO", "GRUPO", "ACIERTOS", "TOTAL", "NOTA", "CORRECCION", "INCIDENTES", "HORA", "DETALLE", "INTENTOS", "DESCUENTO", "CIERRES"];

function doGet() { return salida({ ok: true, app: "Aula Virtual", version: VERSION_API }); }

function doPost(e) {
  let req;
  try { req = JSON.parse((e && e.postData && e.postData.contents) || "{}"); }
  catch (_) { return salida({ ok: false, error: "Solicitud inválida" }); }
  const fn = ACCIONES[req.accion];
  if (!fn) return salida({ ok: false, error: "Acción desconocida" });
  try { return salida(Object.assign({ ok: true }, fn(req) || {})); }
  catch (err) { return salida({ ok: false, error: err && err.message ? err.message : String(err) }); }
}

const ACCIONES = {
  login: apiLogin, loginDocente: apiLoginDocente, companero: apiCompanero, cambiarClave: apiCambiarClave,
  portal: apiPortal, clase: apiClase,
  quizLista: apiQuizLista, quizVer: apiQuizVer, quizGuardar: apiQuizGuardar, quizOpciones: apiQuizOpciones, quizBorrar: apiQuizBorrar,
  quizRendir: apiQuizRendir, quizIniciar: apiQuizIniciar, quizAvance: apiQuizAvance, quizEnviar: apiQuizEnviar, quizCorregir: apiQuizCorregir, quizReiniciar: apiQuizReiniciar,
  pasoVer: apiPasoVer, pasoFijar: apiPasoFijar, docImagen: apiDocImagen,
  envioVer: apiEnvioVer, envioRegistrar: apiEnvioRegistrar, envioLista: apiEnvioLista,
  tareaLista: apiTareaLista, tareaGuardar: apiTareaGuardar, tareaOpciones: apiTareaOpciones, tareaBorrar: apiTareaBorrar,
  tareaVer: apiTareaVer, tareaSubir: apiTareaSubir, tareaPdf: apiTareaPdf, tareaCalificar: apiTareaCalificar, tareaReiniciar: apiTareaReiniciar,
  tareaMiPdf: apiTareaMiPdf, tareaHoja: apiTareaHoja,
  evalVer: apiEvalVer, evalGuardar: apiEvalGuardar, evalLista: apiEvalLista, evalCalificar: apiEvalCalificar, evalReiniciar: apiEvalReiniciar, evalAcceso: apiEvalAcceso, evalImportar: apiEvalImportar
};

/* ======================= SESIÓN ======================= */

/** "U1C01" → "u1c1", "EC2U1" → "ec2u1": tolera ceros y mayúsculas en los IDs escritos a mano. */
const normId = s => String(s || "").toLowerCase().trim().replace(/([a-z])0+(\d)/g, "$1$2");
const normCodigo = s => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const cache = () => CacheService.getScriptCache();

/* ---------- memoria de datos ----------
   Cada pestaña se lee una vez y se guarda ya procesada DS_SEG segundos, así la web no abre la hoja en cada visita.
   Se borra sola cuando editas el Panel (onEdit) o cuando el script cambia algo (invalidarCache). */
const DS_SEG = 300;
const DS = ["alumnos", "clases", "enlaces", "entregas", "quiz", "res", "tareas", "envios"];
function datos(nombre, leer) {
  const k = "ds_" + nombre, hit = cache().get(k);
  if (hit) { try { return JSON.parse(hit); } catch (_) {} }
  const v = leer();
  try { cache().put(k, JSON.stringify(v), DS_SEG); } catch (_) {}     // si pasa de 100 KB simplemente no se guarda
  return v;
}
function invalidarCache(nombres) { cache().removeAll((nombres || DS).map(n => "ds_" + n)); }

function nuevoToken(datos) {
  const t = Utilities.getUuid().replace(/-/g, "") + Utilities.getUuid().replace(/-/g, "");
  cache().put("t_" + t, JSON.stringify(datos), TOKEN_SEG);
  return t;
}
function guardarSesion(token, datos) { cache().put("t_" + token, JSON.stringify(datos), TOKEN_SEG); }

/** Devuelve la sesión del token o lanza "SESION" (la web entonces vuelve al login). */
function sesionDe(req, rol) {
  const raw = req.token && cache().get("t_" + req.token);
  if (!raw) throw new Error("SESION");
  const s = JSON.parse(raw);
  guardarSesion(req.token, s);                     // renueva las 6 h con cada uso
  if (rol && s.rol !== rol) throw new Error("No tienes permiso para esto.");
  return s;
}

function alumnosTodos() { return datos("alumnos", () => leerTabla(hoja(HOJA.alumnos)).filas.filter(f => f.CODIGO)); }
const esActivo = a => a.ESTADO === "Activo" && a.GRUPO;
const pub = a => ({ codigo: a.CODIGO, nombre: a["APELLIDOS Y NOMBRES"], grupo: a.GRUPO, n: a.N, pc: a.PC });

function buscarAlumno(codigo) {
  const c = normCodigo(codigo);
  if (!c) throw new Error("Escribe tu código.");
  const a = alumnosTodos().find(x => normCodigo(x.CODIGO) === c);
  if (!a) throw new Error("No encontramos ese código. Revísalo o avisa a tu docente.");
  if (!esActivo(a)) throw new Error("Tu docente aún no te habilitó (falta asignarte grupo). Avísale.");
  return a;
}

/** Minutos sin uso antes de que la web cierre la sesión (Config → MINUTOS_SESION; por defecto 45, entre 5 y 180). */
function minutosSesion() {
  const n = Number(String(valorConfig("MINUTOS_SESION") || "").replace(",", "."));
  return n > 0 ? Math.min(180, Math.max(5, Math.round(n))) : 45;
}

function apiLogin(req) {
  const a = buscarAlumno(req.codigo);
  const token = nuevoToken({ rol: "alumno", codigos: [a.CODIGO] });
  return { token, rol: "alumno", alumnos: [pub(a)], minutos: minutosSesion() };
}

function apiCompanero(req) {
  const s = sesionDe(req, "alumno");
  const a = buscarAlumno(req.codigo);
  if (s.codigos.indexOf(a.CODIGO) >= 0) throw new Error("Ese alumno ya está en esta sesión.");
  if (s.codigos.length >= 3) throw new Error("Máximo 3 alumnos por computadora.");
  s.codigos.push(a.CODIGO);
  guardarSesion(req.token, s);
  const todos = alumnosTodos();
  return { alumnos: s.codigos.map(c => pub(todos.find(x => x.CODIGO === c))) };
}

/* ---------- contraseña del docente ---------- */

function hashClave(clave, sal) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, sal + "|" + clave, Utilities.Charset.UTF_8)
    .map(b => ((b + 256) % 256).toString(16).padStart(2, "0")).join("");
}
function fijarClave(clave) {
  clave = String(clave || "").trim();
  if (clave.length < 6) throw new Error("La contraseña debe tener al menos 6 caracteres.");
  const sal = Utilities.getUuid();
  PropertiesService.getScriptProperties().setProperty("DOCENTE_CLAVE", sal + ":" + hashClave(clave, sal));
}
function claveCorrecta(clave) {
  const guardada = PropertiesService.getScriptProperties().getProperty("DOCENTE_CLAVE");
  if (!guardada) throw new Error("Aún no hay contraseña de docente. Créala en el Panel: Aula → Contraseña docente.");
  const [sal, h] = guardada.split(":");
  return hashClave(String(clave || "").trim(), sal) === h;
}

function apiLoginDocente(req) {
  const c = cache(), fallos = Number(c.get("fallos_docente") || 0);
  if (fallos >= 8) throw new Error("Demasiados intentos. Espera 10 minutos.");
  if (!claveCorrecta(req.clave)) {
    c.put("fallos_docente", String(fallos + 1), 600);
    throw new Error("Contraseña incorrecta.");
  }
  c.remove("fallos_docente");
  const nombre = String(valorConfig("DOCENTE") || "Docente");
  return { token: nuevoToken({ rol: "docente" }), rol: "docente", nombre, minutos: minutosSesion() };
}

function apiCambiarClave(req) {
  sesionDe(req, "docente");
  if (!claveCorrecta(req.actual)) throw new Error("La contraseña actual no es correcta.");
  fijarClave(req.nueva);
  return {};
}

/** Menú del Panel: crear o reponer la contraseña (sirve si la olvidas). */
function contrasenaDocente() {
  const ui = SpreadsheetApp.getUi();
  const r1 = ui.prompt("Contraseña docente", "Escribe la NUEVA contraseña (mínimo 6 caracteres):", ui.ButtonSet.OK_CANCEL);
  if (r1.getSelectedButton() !== ui.Button.OK) return;
  const r2 = ui.prompt("Contraseña docente", "Repítela:", ui.ButtonSet.OK_CANCEL);
  if (r2.getSelectedButton() !== ui.Button.OK) return;
  if (r1.getResponseText() !== r2.getResponseText()) return aviso("No coinciden. No se cambió nada.");
  try { fijarClave(r1.getResponseText()); aviso("Contraseña guardada."); } catch (e) { aviso(e.message); }
}

/* ======================= PORTAL Y CLASES ======================= */

function clasesTodas() {
  return datos("clases", () => leerTabla(hoja(HOJA.clases), ["CARPETA"]).filas.filter(f => f.ID).map(f => ({
    id: normId(f.ID), tipo: f.TIPO, unidad: f.UNIDAD, n: f.N, tema: f.TEMA, publicada: f.PUBLICADA === true,
    carpeta: (/\/folders\/([\w-]+)/.exec(f._formulas.CARPETA || "") || [])[1] || ""
  })));
}
const clasePublica = c => ({ id: c.id, tipo: c.tipo, unidad: c.unidad, n: c.n, tema: c.tema, publicada: c.publicada });

function apiPortal(req) {
  const s = sesionDe(req);
  const docente = s.rol === "docente";
  const clases = clasesTodas().filter(c => docente || c.publicada).map(clasePublica);
  const res = docente ? [] : resultadosTodos();
  const out = { clases, quizzes: quizzesTodos().filter(q => docente || !q.oculto).map(q => quizParaLista(q, s, res)),
                tareas: tareasParaLista(s, null) };
  if (docente) out.panel = SpreadsheetApp.getActive().getUrl();
  else { const todos = alumnosTodos(); out.alumnos = s.codigos.map(c => pub(todos.find(x => x.CODIGO === c))); }
  return out;
}

/** Quiz tal como sale en el portal o en una clase. Al alumno: quiénes de la sesión ya lo rindieron. */
const quizParaLista = (q, s, res) => ({
  id: q.id, titulo: q.titulo, clase: q.clase, abierto: q.abierto, oculto: q.oculto, repetir: q.repetir, maxIntentos: q.maxIntentos, npreg: q.npreg,
  rendidos: s.rol === "docente" ? undefined : s.codigos.filter(c => res.some(r => r.QUIZ === q.id && r.CODIGO === c)),
  agotados: s.rol === "docente" ? undefined : s.codigos.filter(c => res.some(r => r.QUIZ === q.id && r.CODIGO === c && !puedeRepetir(q, r.INTENTOS)))
});

const TIPO_MIME = {
  "application/vnd.google-apps.presentation": "presentacion", "application/vnd.google-apps.document": "documento",
  "application/vnd.google-apps.spreadsheet": "hoja", "application/vnd.google-apps.form": "encuesta",
  "application/pdf": "pdf", "application/vnd.openxmlformats-officedocument.presentationml.presentation": "presentacion",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "documento",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "hoja"
};
function tipoDeMime(m) {
  if (TIPO_MIME[m]) return TIPO_MIME[m];
  if (/^video\//.test(m)) return "video";
  if (/^image\//.test(m)) return "imagen";
  return "archivo";
}

/** Archivos "para ver" de la carpeta de la clase (no la semilla, no ALUMNOS/, no los que empiezan con _). */
function materialesDe(c) {
  const clave = "mat_" + c.id, enCache = cache().get(clave);
  if (enCache) return JSON.parse(enCache);
  let carpeta = null;
  try { carpeta = c.carpeta ? DriveApp.getFolderById(c.carpeta) : null; } catch (_) {}
  const lista = [];
  if (carpeta) {
    const it = carpeta.getFiles();
    while (it.hasNext()) {
      const f = it.next(), n = f.getName(), nl = n.toLowerCase();
      if (nl.indexOf("semilla") === 0 || nl.indexOf("profesor") === 0 || n.charAt(0) === "_") continue;
      try { if (f.getSharingAccess() !== DriveApp.Access.ANYONE_WITH_LINK) f.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (_) {}
      lista.push({ titulo: n.replace(/\.[a-z0-9]{2,5}$/i, ""), url: f.getUrl(), tipo: tipoDeMime(f.getMimeType()) });
    }
  }
  lista.sort((a, b) => a.titulo.localeCompare(b.titulo, "es", { numeric: true }));
  cache().put(clave, JSON.stringify(lista), 300);    // archivos nuevos en Drive aparecen en ≤ 5 min (o Aula → Actualizar web ahora)
  return lista;
}

/** ¿Esta fila (Entregas…) es del alumno? Por su código; y si el código de la fila quedó roto
 *  (Sheets lo volvió «2.03E+261»), por su nombre. */
const codigoValido = c => /^\d{4}[A-Z]\d{3,5}$/.test(String(c || ""));
const esFilaDe = (f, a) => f.CODIGO === a.CODIGO || (!codigoValido(f.CODIGO) && !!f.ALUMNO && f.ALUMNO === a["APELLIDOS Y NOMBRES"]);

function apiClase(req) {
  const s = sesionDe(req);
  const docente = s.rol === "docente";
  const c = clasesTodas().find(x => x.id === normId(req.id));
  if (!c || (!docente && !c.publicada)) throw new Error("Esta clase no está disponible.");

  const todos = alumnosTodos();
  const misAlumnos = docente ? [] : s.codigos.map(cod => todos.find(x => x.CODIGO === cod)).filter(Boolean);
  const grupos = misAlumnos.map(a => a.GRUPO);

  const enlaces = datos("enlaces", () => leerTabla(hoja(HOJA.enlaces)).filas)
    .filter(f => normId(f.CLASE) === c.id && f.URL)
    .filter(f => docente || !f.PARA || f.PARA === "Todos" || grupos.indexOf(f.PARA) >= 0)
    .sort((a, b) => (Number(a.ORDEN) || 99) - (Number(b.ORDEN) || 99))
    .map(f => ({ titulo: f.TITULO || f.URL, url: f.URL, tipo: f.TIPO || "enlace", para: f.PARA || "Todos" }));

  // Cada alumno puede tener varias copias (una por semilla: un Doc y un Sheet, etc.). `url` = la primera, por compatibilidad.
  const entregas = datos("entregas", () => leerTabla(hoja(HOJA.entregas)).filas).filter(f => normId(f.CLASE) === c.id && f.ENLACE);
  const conArchivos = a => {
    const vistas = {};   // una por semilla: si hubiera copias repetidas, se muestra la primera
    const archivos = entregas.filter(x => esFilaDe(x, a))
      .sort((p, q) => (q.CODIGO === a.CODIGO) - (p.CODIGO === a.CODIGO))
      .filter(x => { const k = x.SEMILLA || x.ENLACE; if (vistas[k]) return false; vistas[k] = true; return true; })
      .map(x => ({ titulo: x.TITULO || "Mi documento", tipo: x.TIPO || "documento", url: x.ENLACE }))
      .sort((p, q) => p.titulo.localeCompare(q.titulo));
    return Object.assign(pub(a), { archivos, url: archivos.length ? archivos[0].url : null });
  };
  const docs = (docente ? todos.filter(esActivo) : misAlumnos).map(conArchivos);

  const res = docente ? [] : resultadosTodos();
  const quizzes = quizzesTodos().filter(q => q.clase === c.id && (docente || !q.oculto)).map(q => quizParaLista(q, s, res));

  return { clase: clasePublica(c), materiales: materialesDe(c), enlaces, docs, quizzes, haySemilla: entregas.length > 0,
           tareas: tareasParaLista(s, c.id) };
}

/* ======================= QUIZ =======================
   Opciones de cada quiz (columnas de la pestaña Quiz):
     CLASE    u1c2 = quiz de esa clase · ec1u1 = EC virtual 1 de la unidad 1 · vacío = repaso general (sale en el portal)
     OCULTO   los alumnos no lo ven en ningún lado
     ABIERTO  acepta respuestas (visible + cerrado = lo ven pero no pueden rendirlo; sí ven su nota)
     REPETIR  puede rendirlo otra vez (se queda la nota más alta)
     MAXINTENTOS  con REPETIR: cuántas veces en total, contando la primera (0 o vacío = sin límite)
     PUNTAJE  al terminar ve su nota
     ERRORES  al terminar ve qué respondió bien y mal, y la respuesta correcta
     PENALIZAR  descuenta 1 punto por cada vez que sale de la pestaña, minimiza o cierra el quiz sin terminar
     RETRO    en la revisión ve el mensaje de cada alternativa (por qué está mal o bien). Necesita ERRORES.
   Cada pregunta: { id, tema, texto, alts: [..], msgs: [..] (mensaje de cada alternativa, opcional), correcta, puntos }
   Puntos: cada pregunta puede tener "puntos"; las que no tienen se reparten lo que falta para 20.
   Si al alumno le tocan solo algunas (MOSTRAR), sus preguntas se escalan para que siempre sumen 20. */

const SI_NO = (v, def) => v === "" || v === undefined || v === null ? def : (v === true || String(v).toUpperCase() === "TRUE");

function tablaFija(nombre, cab) {
  const sh = hoja(nombre), nueva = sh.getLastRow() === 0;
  asegurarCabecera(sh, cab);                       // agrega solas las columnas nuevas a hojas ya existentes
  if (nueva) estiloCabecera(sh, cab.length);
  return sh;
}
/** Límite de veces: 0 = sin límite; si hay límite, mínimo 2 (con 1 bastaría con apagar REPETIR). */
const limiteVeces = v => { const n = Math.floor(Number(v) || 0); return n > 0 ? Math.max(2, n) : 0; };
/** ¿Puede volver a rendirlo quien ya lleva esos intentos? */
const puedeRepetir = (q, intentos) => q.repetir && q.abierto && (!q.maxIntentos || (Number(intentos) || 1) < q.maxIntentos);
function quizzesTodos(fresco) {
  const leer = () => leerTabla(tablaFija("Quiz", CAB_QUIZ)).filas.filter(f => f.ID).map(f => {
    let preguntas = []; try { preguntas = JSON.parse(f.PREGUNTAS || "[]"); } catch (_) {}
    const abierto = SI_NO(f.ABIERTO, false);
    return { id: String(f.ID), titulo: f.TITULO, clase: normId(f.CLASE), mostrar: Number(f.MOSTRAR) || 0, abierto,
             oculto: SI_NO(f.OCULTO, !abierto),    // quizzes antiguos: cerrado = oculto, como antes
             repetir: SI_NO(f.REPETIR, false), puntaje: SI_NO(f.PUNTAJE, true), errores: SI_NO(f.ERRORES, false),
             penalizar: SI_NO(f.PENALIZAR, true), retro: SI_NO(f.RETRO, false),
             maxIntentos: limiteVeces(f.MAXINTENTOS), npreg: preguntas.length, preguntas, _fila: f._fila };
  });
  return fresco ? leer() : datos("quiz", leer);
}
const quizResumen = q => ({ id: q.id, titulo: q.titulo, clase: q.clase, mostrar: q.mostrar, npreg: q.npreg,
  abierto: q.abierto, oculto: q.oculto, repetir: q.repetir, puntaje: q.puntaje, errores: q.errores, penalizar: q.penalizar, retro: q.retro, maxIntentos: q.maxIntentos });

const redondear = (x, d) => { const f = Math.pow(10, d === undefined ? 2 : d); return Math.round(x * f) / f; };
/** Puntos de cada pregunta del banco: las fijas conservan los suyos; las vacías se reparten lo que falta para 20. */
function puntosBase(preguntas) {
  const fijas = preguntas.filter(p => p.puntos > 0), libres = preguntas.length - fijas.length;
  const suma = fijas.reduce((t, p) => t + p.puntos, 0);
  const cada = libres ? Math.max(0, 20 - suma) / libres : 0;
  const out = {}; preguntas.forEach(p => out[p.id] = p.puntos > 0 ? p.puntos : cada);
  return out;
}
/** Lo que vale cada pregunta para ESTE alumno: sus preguntas siempre suman 20. */
function puntosDe(q, ids) {
  const base = puntosBase(q.preguntas);
  const posible = ids.reduce((t, id) => t + (base[id] || 0), 0);
  const out = {}; ids.forEach(id => out[id] = posible > 0 ? (base[id] || 0) * 20 / posible : 20 / ids.length);
  return out;
}

function quizDe(id, fresco) {
  const q = quizzesTodos(fresco).find(x => x.id === String(id || ""));
  if (!q) throw new Error("No existe ese quiz.");
  return q;
}
function resultadosTodos(fresco) {
  const leer = () => leerTabla(tablaFija("Resultados", CAB_RES)).filas.filter(f => f.QUIZ);
  return fresco ? leer() : datos("res", leer);
}
const leerDetalle = r => { try { return JSON.parse(r.DETALLE || "[]"); } catch (_) { return []; } };
const resPublico = r => ({ codigo: r.CODIGO, alumno: r.ALUMNO, grupo: r.GRUPO, aciertos: r.ACIERTOS, total: r.TOTAL, nota: r.NOTA,
  correccion: r.CORRECCION === "" ? null : r.CORRECCION, incidentes: r.INCIDENTES, hora: r.HORA,
  intentos: Number(r.INTENTOS) || 1, descuento: Number(r.DESCUENTO) || 0, cierres: Number(r.CIERRES) || 0, detalle: leerDetalle(r) });

/** Lo que el ALUMNO puede ver de un intento, según las opciones del quiz. */
function revisionDe(detalle, q) {
  const porId = {}; q.preguntas.forEach(p => porId[p.id] = p);
  return detalle.map(d => {
    const p = porId[d.id]; if (!p) return null;
    const orden = (d.orden && d.orden.length ? d.orden : p.alts.map((_, k) => k)).filter(k => p.alts[k] !== undefined);
    const msgs = q.retro && p.msgs ? p.msgs : [];
    return { texto: p.texto, tema: p.tema, ok: d.ok,
             opciones: orden.map(k => {
               const o = { texto: p.alts[k], correcta: k === p.correcta, elegida: k === d.elegida };
               if (msgs[k]) o.msg = msgs[k];
               return o;
             }) };
  }).filter(Boolean);
}
function paraAlumno(q, intento) {
  const out = { intentos: intento.intentos || 1, puntaje: q.puntaje, errores: q.errores, descuento: intento.descuento || 0 };
  if (q.puntaje) Object.assign(out, { aciertos: intento.aciertos, total: intento.total,
    nota: intento.correccion != null && intento.correccion !== "" ? intento.correccion : intento.nota });
  if (q.errores) out.revision = revisionDe(intento.detalle || [], q);
  return out;
}

/** Escribe una fila entera de una sola vez (mucho más rápido que celda por celda). Conserva las columnas no indicadas. */
function escribirFila(sh, t, nFila, cambios) {
  const orig = t.filas.find(f => f._fila === nFila) || {};
  const fila = t.cab.map(c => c in cambios ? cambios[c] : (orig[c] === undefined ? "" : orig[c]));
  sh.getRange(nFila, 1, 1, t.cab.length).setValues([fila]);
}

function apiQuizLista(req) {
  sesionDe(req, "docente");
  const res = resultadosTodos();
  limpiarEnCurso();
  return { quizzes: quizzesTodos().map(q => Object.assign(quizResumen(q), { rindieron: res.filter(r => r.QUIZ === q.id).length })),
           clases: clasesTodas().map(clasePublica), version: VERSION_API };
}

function apiQuizVer(req) {
  sesionDe(req, "docente");
  const q = quizDe(req.id);
  return { quiz: Object.assign(quizResumen(q), { preguntas: q.preguntas }),
           resultados: resultadosTodos().filter(r => r.QUIZ === q.id).map(resPublico),
           enCurso: enCursoDe(q.id),
           alumnos: alumnosTodos().filter(esActivo).map(pub), version: VERSION_API };
}

function filaQuiz(d, id, preguntas) {
  return { ID: id, TITULO: String(d.titulo || "").trim(), CLASE: normId(d.clase), MOSTRAR: Math.max(0, Number(d.mostrar) || 0),
           ABIERTO: !!d.abierto && !d.oculto, OCULTO: !!d.oculto, REPETIR: !!d.repetir, PUNTAJE: d.puntaje !== false, ERRORES: !!d.errores,
           PENALIZAR: d.penalizar !== false, RETRO: !!d.retro && !!d.errores, MAXINTENTOS: limiteVeces(d.maxIntentos), NPREG: preguntas.length, PREGUNTAS: JSON.stringify(preguntas), ACTUALIZADO: new Date() };
}

function apiQuizGuardar(req) {
  sesionDe(req, "docente");
  const d = req.quiz || {};
  if (!String(d.titulo || "").trim()) throw new Error("Ponle un título al quiz.");
  const preguntas = (d.preguntas || []).map((p, i) => {
    const pares = (p.alts || []).map((a, k) => ({ a: String(a || "").trim(), m: String((p.msgs || [])[k] || "").trim(), k })).filter(x => x.a);
    const alts = pares.map(x => x.a), msgs = pares.map(x => x.m);
    const texto = String(p.texto || "").trim();
    if (!texto) throw new Error(`La pregunta ${i + 1} está vacía.`);
    if (alts.length < 2) throw new Error(`La pregunta ${i + 1} necesita al menos 2 alternativas.`);
    const correcta = pares.findIndex(x => x.k === Number(p.correcta));
    if (!(correcta >= 0 && correcta < alts.length)) throw new Error(`Marca la respuesta correcta de la pregunta ${i + 1}.`);
    const pts = p.puntos === "" || p.puntos === null || p.puntos === undefined ? 0 : Number(String(p.puntos).replace(",", "."));
    if (!(pts >= 0)) throw new Error(`Los puntos de la pregunta ${i + 1} no son un número.`);
    const out = { id: p.id || "p" + Utilities.getUuid().slice(0, 8), tema: String(p.tema || "").trim(), texto, alts, correcta,
                  puntos: pts > 0 ? redondear(pts) : null };
    if (msgs.some(Boolean)) out.msgs = msgs;
    return out;
  });
  if (!preguntas.length) throw new Error("El quiz no tiene preguntas.");

  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const sh = tablaFija("Quiz", CAB_QUIZ), t = leerTabla(sh);
    const id = d.id || "qz" + Date.now().toString(36) + Utilities.getUuid().slice(0, 4);
    const fila = filaQuiz(d, id, preguntas);
    const existente = t.filas.find(f => String(f.ID) === id);
    if (existente) escribirFila(sh, t, existente._fila, fila);
    else sh.appendRow(filaDesde(t.cab, fila));
    invalidarCache(["quiz"]);
    return { id, version: VERSION_API };
  } finally { lock.releaseLock(); }
}

/** Cambia solo las opciones (oculto/abierto/repetir/puntaje/errores) sin reenviar las preguntas: 1 llamada. */
function apiQuizOpciones(req) {
  sesionDe(req, "docente");
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const sh = tablaFija("Quiz", CAB_QUIZ), t = leerTabla(sh);
    const f = t.filas.find(x => String(x.ID) === String(req.id || ""));
    if (!f) throw new Error("No existe ese quiz.");
    const o = req.opciones || {}, cambios = { ACTUALIZADO: new Date() };
    if ("oculto" in o) { cambios.OCULTO = !!o.oculto; if (o.oculto) cambios.ABIERTO = false; }
    if ("abierto" in o) { cambios.ABIERTO = !!o.abierto; if (o.abierto) cambios.OCULTO = false; }
    ["repetir", "puntaje", "errores", "penalizar", "retro"].forEach(k => { if (k in o) cambios[k.toUpperCase()] = !!o[k]; });
    if ("maxIntentos" in o) cambios.MAXINTENTOS = limiteVeces(o.maxIntentos);
    if (o.errores === false) cambios.RETRO = false;
    escribirFila(sh, t, f._fila, cambios);
    invalidarCache(["quiz"]);
  } finally { lock.releaseLock(); }
  return { quiz: quizResumen(quizDe(req.id, true)) };
}

function apiQuizBorrar(req) {
  sesionDe(req, "docente");
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const q = quizDe(req.id, true);
    tablaFija("Quiz", CAB_QUIZ).deleteRow(q._fila);
    if (req.conResultados) {
      const sh = tablaFija("Resultados", CAB_RES);
      leerTabla(sh).filas.filter(r => r.QUIZ === q.id).map(r => r._fila).sort((a, b) => b - a).forEach(n => sh.deleteRow(n));
    }
    borrarEnCurso(q.id);
    invalidarCache(["quiz", "res"]);
  } finally { lock.releaseLock(); }
  return {};
}

const barajar = a => { const x = a.slice(); for (let i = x.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = x[i]; x[i] = x[j]; x[j] = t; } return x; };

function alumnoDeSesion(s, codigo) {
  if (s.rol !== "alumno" || s.codigos.indexOf(codigo) < 0) throw new Error("Ese alumno no está en esta sesión.");
  return alumnosTodos().find(x => x.CODIGO === codigo);
}

/* ---------- intento en curso ----------
   Mientras el alumno rinde, su avance se guarda en las Propiedades del script (una por alumno y quiz), no en la hoja:
   es rápido, no choca con los demás y sobrevive si cierra la pestaña, se apaga la PC o entra desde otra.
   { i: ids de sus preguntas, o: orden de alternativas, r: lo que eligió (en orden), n: salidas, c: cierres, s: sello, t: hora }
   sello = la ventana que lo tiene abierto. Si llega otro sello es que cerró y volvió: cuenta 1 cierre. */
const claveCurso = (quiz, codigo) => `curso_${quiz}_${codigo}`;
const props = () => PropertiesService.getScriptProperties();
const DIAS_CURSO = 30;
function leerCurso(quiz, codigo) { try { return JSON.parse(props().getProperty(claveCurso(quiz, codigo)) || "null"); } catch (_) { return null; } }
function guardarCurso(quiz, codigo, x) { x.t = Date.now(); props().setProperty(claveCurso(quiz, codigo), JSON.stringify(x)); }
/** Borra los intentos a medias de un quiz (todos, o solo los de esos códigos). */
function borrarEnCurso(quiz, codigos) {
  const p = props();
  (codigos ? codigos.map(c => claveCurso(quiz, c)) : p.getKeys().filter(k => k.indexOf(`curso_${quiz}_`) === 0)).forEach(k => p.deleteProperty(k));
}
/** Los que quedaron a medias hace más de 30 días ya no sirven. */
function limpiarEnCurso() {
  const p = props(), todo = p.getProperties();
  Object.keys(todo).filter(k => k.indexOf("curso_") === 0).forEach(k => {
    let t = 0; try { t = JSON.parse(todo[k]).t || 0; } catch (_) {}
    if (Date.now() - t > DIAS_CURSO * 86400000) p.deleteProperty(k);
  });
}
/** Docente: quiénes lo tienen a medias. */
function enCursoDe(quiz) {
  const todo = props().getProperties(), pre = `curso_${quiz}_`;
  return Object.keys(todo).filter(k => k.indexOf(pre) === 0).map(k => {
    try { const x = JSON.parse(todo[k]); return { codigo: k.slice(pre.length), hechas: x.r.length, total: x.i.length, salidas: x.n, cierres: x.c, hora: new Date(x.t) }; }
    catch (_) { return null; }
  }).filter(Boolean);
}
/** Lo que ya respondió no cambia (no se puede volver atrás): solo se agregan las respuestas que faltaban. */
function sumarRespuestas(x, respuestas) {
  (respuestas || []).slice(x.r.length, x.i.length).forEach(e => x.r.push(e === null || e === undefined ? null : Number(e)));
}

/** Abre el quiz: dice qué le toca (empezar, retomar o ver su nota). Aún no entrega preguntas ni cuenta nada. */
function apiQuizRendir(req) {
  const s = sesionDe(req, "alumno");
  const a = alumnoDeSesion(s, req.codigo);
  const q = quizDe(req.id);
  if (q.oculto) throw new Error("Este quiz no está disponible.");
  const info = { titulo: q.titulo, repetir: q.repetir, maxIntentos: q.maxIntentos, puntaje: q.puntaje, errores: q.errores, penalizar: q.penalizar };
  const previo = resultadosTodos().find(r => r.QUIZ === q.id && r.CODIGO === a.CODIGO);
  const prev = previo ? paraAlumno(q, resPublico(previo)) : null;
  if (prev && !puedeRepetir(q, prev.intentos)) return Object.assign(info, { yaRendido: prev, abierto: q.abierto });
  if (!q.abierto) throw new Error("Este quiz está cerrado.");
  const total = q.mostrar > 0 ? Math.min(q.mostrar, q.preguntas.length) : q.preguntas.length;
  const x = leerCurso(q.id, a.CODIGO);
  if (x) info.enCurso = { hechas: x.r.length, total: x.i.length, descuento: x.n + x.c };
  return Object.assign(info, { previo: prev, total });
}

/** Empieza el intento o retoma el que quedó a medias (−1 si lo había cerrado). Entrega las preguntas SIN la correcta. */
function apiQuizIniciar(req) {
  const s = sesionDe(req, "alumno");
  const a = alumnoDeSesion(s, req.codigo);
  const q = quizDe(req.id), sello = String(req.sello || "");
  if (!sello) throw new Error("Recarga la página e inténtalo de nuevo.");
  if (q.oculto) throw new Error("Este quiz no está disponible.");
  if (!q.abierto) throw new Error("Este quiz está cerrado.");
  const previo = resultadosTodos().find(r => r.QUIZ === q.id && r.CODIGO === a.CODIGO);
  if (previo && !puedeRepetir(q, previo.INTENTOS)) throw new Error("Ya usaste todas tus veces en este quiz.");
  const porId = {}; q.preguntas.forEach(p => porId[p.id] = p);

  let x = leerCurso(q.id, a.CODIGO);
  if (x && !x.i.every(id => porId[id])) x = null;                          // el docente borró preguntas: empieza de nuevo
  if (x) {
    if (x.s !== sello) {
      if (req.local && req.local.sello === x.s) sumarRespuestas(x, req.local.respuestas);   // lo último que no alcanzó a llegar
      if (x.r.length < x.i.length) x.c++;                                  // si ya había respondido todo, solo faltaba enviar
      x.s = sello;
    }
  } else {
    const total = q.mostrar > 0 ? Math.min(q.mostrar, q.preguntas.length) : q.preguntas.length;
    const elegidas = barajar(q.preguntas).slice(0, total);
    x = { i: elegidas.map(p => p.id), o: elegidas.map(p => barajar(p.alts.map((_, k) => k))), r: [], n: 0, c: 0, s: sello };
  }
  x.i.forEach((id, k) => { if (x.o[k].length !== porId[id].alts.length) x.o[k] = barajar(porId[id].alts.map((_, j) => j)); });
  guardarCurso(q.id, a.CODIGO, x);
  const pts = puntosDe(q, x.i);
  return { titulo: q.titulo, penalizar: q.penalizar, respuestas: x.r, salidas: x.n, cierres: x.c,
    preguntas: x.i.map((id, k) => ({ id, tema: porId[id].tema, texto: porId[id].texto, puntos: redondear(pts[id]),
      opciones: x.o[k].map(i => ({ i, texto: porId[id].alts[i] })) })) };
}

const OTRA_VENTANA = "Esta evaluación se abrió en otra ventana. Continúa allí.";

/** Guarda el avance (tras cada respuesta o salida). Ligero: no lee la hoja. */
function apiQuizAvance(req) {
  const s = sesionDe(req, "alumno");
  if (s.codigos.indexOf(req.codigo) < 0) throw new Error("Ese alumno no está en esta sesión.");
  const x = leerCurso(req.id, req.codigo);
  if (!x) return { sinIntento: true };                                     // ya se envió o el docente lo reinició
  if (x.s !== req.sello) return { otraVentana: true };
  sumarRespuestas(x, req.respuestas);
  x.n = Math.max(x.n, Number(req.salidas) || 0);
  guardarCurso(req.id, req.codigo, x);
  return {};
}

function apiQuizEnviar(req) {
  const s = sesionDe(req, "alumno");
  const a = alumnoDeSesion(s, req.codigo);
  const q = quizDe(req.id), sello = String(req.sello || "");
  const claveEnviado = `env_${q.id}_${a.CODIGO}_${sello}`, yaEnviado = sello && cache().get(claveEnviado);
  if (yaEnviado) return JSON.parse(yaEnviado);                             // reintento: ya se había guardado y se perdió la respuesta
  const x = leerCurso(q.id, a.CODIGO);
  if (!x) throw new Error("No hay un intento abierto. Vuelve a abrir el quiz.");
  if (x.s !== sello) throw new Error(OTRA_VENTANA);
  sumarRespuestas(x, req.respuestas);
  const ids = x.i;
  const porId = {}; q.preguntas.forEach(p => porId[p.id] = p);
  const pts = puntosDe(q, ids);
  const detalle = ids.map((id, k) => {
    const p = porId[id], e = x.r[k] === undefined ? null : x.r[k];
    return { id, orden: x.o[k], elegida: e, ok: !!p && e !== null && e === p.correcta, pts: redondear(pts[id]) };
  });
  const aciertos = detalle.filter(d => d.ok).length, total = ids.length;
  const salidas = Math.max(x.n, Number(req.salidas) || 0), cierres = x.c, incidentes = salidas + cierres;
  const bruta = redondear(ids.reduce((t, id, k) => t + (detalle[k].ok ? pts[id] : 0), 0), 1);
  const descuento = q.penalizar ? incidentes : 0;                        // 1 punto por cada salida o cierre
  const nota = Math.max(0, redondear(bruta - descuento, 1));
  let intentos = 1, mejor = null;

  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const sh = tablaFija("Resultados", CAB_RES), t = leerTabla(sh);
    const previo = t.filas.find(r => r.QUIZ === q.id && r.CODIGO === a.CODIGO);
    const intento = { ACIERTOS: aciertos, TOTAL: total, NOTA: nota, DESCUENTO: descuento, HORA: new Date(), DETALLE: JSON.stringify(detalle) };
    if (previo) {
      // sin mirar "abierto": si el docente lo cierra mientras rinde, igual puede enviar lo que hizo
      const llevaba = Number(previo.INTENTOS) || 1;
      if (!q.repetir || (q.maxIntentos && llevaba >= q.maxIntentos)) throw new Error("Ya usaste todas tus veces en este quiz.");
      intentos = llevaba + 1;
      const cambios = { INTENTOS: intentos, INCIDENTES: (Number(previo.INCIDENTES) || 0) + incidentes, CIERRES: (Number(previo.CIERRES) || 0) + cierres };
      if (nota >= Number(previo.NOTA)) Object.assign(cambios, intento);          // se queda la nota más alta
      else mejor = Number(previo.NOTA);
      escribirFila(sh, t, previo._fila, cambios);
    } else {
      sh.appendRow(filaDesde(t.cab, Object.assign({ QUIZ: q.id, CODIGO: a.CODIGO, ALUMNO: a["APELLIDOS Y NOMBRES"], GRUPO: a.GRUPO,
        CORRECCION: "", INCIDENTES: incidentes, CIERRES: cierres, INTENTOS: 1 }, intento)));
    }
    invalidarCache(["res"]);
  } finally { lock.releaseLock(); }
  const out = paraAlumno(q, { aciertos, total, nota, intentos, detalle, descuento });
  if (q.puntaje && mejor != null) out.mejor = mejor;
  Object.assign(out, { repetir: puedeRepetir(q, intentos), maxIntentos: q.repetir ? q.maxIntentos : 0 });
  try { cache().put(claveEnviado, JSON.stringify(out), 600); } catch (_) {}   // si es muy grande no se guarda: no pasa nada
  borrarEnCurso(q.id, [a.CODIGO]);
  return out;
}

function apiQuizCorregir(req) {
  sesionDe(req, "docente");
  const sh = tablaFija("Resultados", CAB_RES), t = leerTabla(sh);
  const f = t.filas.find(r => r.QUIZ === req.id && r.CODIGO === req.codigo);
  if (!f) throw new Error("No hay resultado para ese alumno.");
  const v = req.correccion === null || req.correccion === "" ? "" : Math.max(0, Math.min(20, Number(req.correccion)));
  escribir(sh, t, f._fila, { CORRECCION: v });
  invalidarCache(["res"]);
  return {};
}

function apiQuizReiniciar(req) {
  sesionDe(req, "docente");
  const codigos = req.codigos || [];
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const sh = tablaFija("Resultados", CAB_RES), t = leerTabla(sh);
    t.filas.filter(r => r.QUIZ === req.id && codigos.indexOf(r.CODIGO) >= 0)
      .map(r => r._fila).sort((a, b) => b - a).forEach(n => sh.deleteRow(n));
    borrarEnCurso(String(req.id), codigos);
    invalidarCache(["res"]);
  } finally { lock.releaseLock(); }
  return {};
}

/* ======================= ENTREGAS (PDF o EXCEL) =======================
   El docente crea una tarea (pestaña Tareas) vinculada a una clase o EC: sale dentro de esa carpeta.
   FORMATO: "pdf" (por defecto) · "excel" (.xlsx, .xls, .ods) · "ambos".
   El alumno sube su trabajo sin cuenta de Google (entra con su código). Se guarda en tu Drive, privado:
     carpeta de la clase / ENTREGAS PDF / <título> / G1-03 - APELLIDOS NOMBRES - <título>.pdf (o .xlsx)
   Excel: el docente lo ve en la web (celdas, colores, fórmulas, tabla dinámica, gráficos) y marca celdas (✓ ✗ 💬);
   las marcas van en ANOTACIONES. «Abrir en Google Sheets» crea una copia convertida (HOJA_ID) para revisarla completa.
   El docente lo abre en la web, lo corrige encima (lápiz, texto, ✓ ✗, sello con la nota) y guarda la nota (0–20)
   en la pestaña EnviosPDF. La versión corregida queda al lado («CORREGIDO - …pdf», con enlace de solo lectura).
   Estado: OCULTO (no la ven) · cerrada (la ven, no pueden subir) · ABIERTO (pueden subir o reemplazar su PDF)
           · DEVUELTO (cerrada; cada alumno ve su nota y descarga su PDF corregido desde la web).
   VER_NOTA: el alumno ve su nota apenas se guarda, sin esperar a que la devuelvas.
   Una vez calificado, el alumno ya no puede reemplazar su PDF (el docente puede reiniciar su entrega). */
const CAB_TAREA = ["ID", "TITULO", "CLASE", "INDICACIONES", "ABIERTO", "OCULTO", "VER_NOTA", "ACTUALIZADO", "DEVUELTO", "FORMATO"];
const CAB_ENVIO = ["TAREA", "CODIGO", "ALUMNO", "GRUPO", "N", "ARCHIVO_ID", "NOMBRE", "KB", "HORA", "VECES",
                   "NOTA", "COMENTARIO", "ANOTACIONES", "CORREGIDO_ID", "CALIFICADO", "TIPO", "EXT", "HOJA_ID"];
const FORMATOS = ["pdf", "excel", "ambos"];
const normFormato = v => { const f = String(v || "").toLowerCase().trim(); return FORMATOS.indexOf(f) >= 0 ? f : "pdf"; };
const MIME_EXT = { pdf: "application/pdf", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                   xlsm: "application/vnd.ms-excel.sheet.macroEnabled.12", xls: "application/vnd.ms-excel",
                   ods: "application/vnd.oasis.opendocument.spreadsheet" };
const MAX_PDF_MB = 10;
const MAX_CELDA = 45000;      // una celda admite 50 000 caracteres; si las anotaciones pasan de esto van a un .json en Drive

function tareasTodas(fresco) {
  const leer = () => leerTabla(tablaFija("Tareas", CAB_TAREA)).filas.filter(f => f.ID).map(f => ({
    id: String(f.ID), titulo: String(f.TITULO || ""), clase: normId(f.CLASE), indicaciones: String(f.INDICACIONES || ""),
    abierto: SI_NO(f.ABIERTO, false), oculto: SI_NO(f.OCULTO, false), verNota: SI_NO(f.VER_NOTA, true),
    devuelto: SI_NO(f.DEVUELTO, false) && !SI_NO(f.ABIERTO, false) && !SI_NO(f.OCULTO, false),
    formato: normFormato(f.FORMATO), _fila: f._fila
  }));
  return fresco ? leer() : datos("tareas", leer);
}
function tareaDe(id, fresco) {
  const t = tareasTodas(fresco).find(x => x.id === String(id || ""));
  if (!t) throw new Error("No existe esa tarea.");
  return t;
}
const tareaPublica = t => ({ id: t.id, titulo: t.titulo, clase: t.clase, indicaciones: t.indicaciones,
                             abierto: t.abierto, oculto: t.oculto, verNota: t.verNota, devuelto: t.devuelto, formato: t.formato });
const tipoEnvio = e => String(e.TIPO || "") === "excel" ? "excel" : "pdf";

/** Entregas sin las anotaciones (pueden ser largas): así caben en la memoria. */
function enviosTodos(fresco) {
  const leer = () => leerTabla(tablaFija("EnviosPDF", CAB_ENVIO)).filas.filter(f => f.TAREA && f.CODIGO)
    .map(f => { const o = Object.assign({}, f); delete o.ANOTACIONES; delete o._formulas; return o; });
  return fresco ? leer() : datos("envios", leer);
}
const vacio = v => v === "" || v === null || v === undefined;
const urlDrive = id => id ? "https://drive.google.com/file/d/" + id + "/view" : null;

const envioDocente = e => ({ codigo: e.CODIGO, nombre: e.NOMBRE, kb: Number(e.KB) || 0, hora: e.HORA, veces: Number(e.VECES) || 1,
  nota: vacio(e.NOTA) ? null : Number(e.NOTA), comentario: String(e.COMENTARIO || ""), calificado: e.CALIFICADO || null,
  corregido: urlDrive(e.CORREGIDO_ID), tipo: tipoEnvio(e), ext: String(e.EXT || "") || (tipoEnvio(e) === "excel" ? "xlsx" : "pdf") });
function envioAlumno(e, t) {
  const out = { nombre: e.NOMBRE, kb: Number(e.KB) || 0, hora: e.HORA, veces: Number(e.VECES) || 1, revisado: !vacio(e.NOTA), tipo: tipoEnvio(e) };
  if ((t.verNota || t.devuelto) && out.revisado) Object.assign(out, { nota: Number(e.NOTA), comentario: String(e.COMENTARIO || ""), corregido: urlDrive(e.CORREGIDO_ID) });
  if (t.devuelto) out.descargar = true;          // la web le muestra «Descargar mi evaluación»
  return out;
}

/** Tareas para el portal (clase = null) o para una carpeta. Al alumno: quiénes de la sesión ya entregaron. */
function tareasParaLista(s, clase) {
  const docente = s.rol === "docente";
  const env = docente ? [] : enviosTodos();
  return tareasTodas().filter(t => (docente || !t.oculto) && (clase === null || t.clase === clase)).map(t => ({
    id: t.id, titulo: t.titulo, clase: t.clase, abierto: t.abierto, oculto: t.oculto, devuelto: t.devuelto, formato: t.formato,
    entregados: docente ? undefined : s.codigos.filter(c => env.some(e => e.TAREA === t.id && e.CODIGO === c))
  }));
}

const limpiarNombre = s => String(s || "").replace(/[\\/:*?"<>|#%\n\r\t]+/g, "-").replace(/\s+/g, " ").trim().slice(0, 90);
function carpetaTarea(t) {
  const c = clasesTodas().find(x => x.id === t.clase);
  let base = null;
  try { base = c && c.carpeta ? DriveApp.getFolderById(c.carpeta) : null; } catch (_) {}
  if (!base) base = carpetaMes();
  return subcarpeta(subcarpeta(base, "ENTREGAS PDF"), limpiarNombre(t.titulo) || t.id);
}
const aPapelera = id => { if (!id) return; try { DriveApp.getFileById(String(id)).setTrashed(true); } catch (_) {} };

/* ---------- docente: crear, editar, estado, borrar ---------- */

function apiTareaLista(req) {
  sesionDe(req, "docente");
  const env = enviosTodos();
  return { tareas: tareasTodas().map(t => Object.assign(tareaPublica(t), {
             entregaron: env.filter(e => e.TAREA === t.id).length,
             calificados: env.filter(e => e.TAREA === t.id && !vacio(e.NOTA)).length })),
           clases: clasesTodas().map(clasePublica), version: VERSION_API };
}

function apiTareaGuardar(req) {
  sesionDe(req, "docente");
  const d = req.tarea || {};
  const titulo = String(d.titulo || "").trim();
  if (!titulo) throw new Error("Ponle un título a la tarea.");
  if (!normId(d.clase)) throw new Error("Elige en qué clase o EC aparece.");
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const sh = tablaFija("Tareas", CAB_TAREA), t = leerTabla(sh);
    const id = d.id || "tp" + Date.now().toString(36) + Utilities.getUuid().slice(0, 4);
    const fila = { ID: id, TITULO: titulo, CLASE: normId(d.clase), INDICACIONES: String(d.indicaciones || "").trim(),
                   ABIERTO: !!d.abierto && !d.oculto, OCULTO: !!d.oculto, VER_NOTA: d.verNota !== false, ACTUALIZADO: new Date(),
                   DEVUELTO: !!d.devuelto && !d.abierto && !d.oculto, FORMATO: normFormato(d.formato) };
    const existente = t.filas.find(f => String(f.ID) === id);
    if (existente) escribirFila(sh, t, existente._fila, fila);
    else sh.appendRow(filaDesde(t.cab, fila));
    invalidarCache(["tareas"]);
    return { id, version: VERSION_API };
  } finally { lock.releaseLock(); }
}

function apiTareaOpciones(req) {
  sesionDe(req, "docente");
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const sh = tablaFija("Tareas", CAB_TAREA), t = leerTabla(sh);
    const f = t.filas.find(x => String(x.ID) === String(req.id || ""));
    if (!f) throw new Error("No existe esa tarea.");
    const o = req.opciones || {}, cambios = { ACTUALIZADO: new Date() };
    if ("oculto" in o) { cambios.OCULTO = !!o.oculto; if (o.oculto) cambios.ABIERTO = false; }
    if ("abierto" in o) { cambios.ABIERTO = !!o.abierto; if (o.abierto) cambios.OCULTO = false; }
    if ("devuelto" in o) { cambios.DEVUELTO = !!o.devuelto; if (o.devuelto) { cambios.ABIERTO = false; cambios.OCULTO = false; } }
    if (cambios.ABIERTO || cambios.OCULTO) cambios.DEVUELTO = false;   // abrir u ocultar quita la devolución
    if ("verNota" in o) cambios.VER_NOTA = !!o.verNota;
    if ("formato" in o) cambios.FORMATO = normFormato(o.formato);
    escribirFila(sh, t, f._fila, cambios);
    invalidarCache(["tareas"]);
  } finally { lock.releaseLock(); }
  return { tarea: tareaPublica(tareaDe(req.id, true)) };
}

/** Borra la tarea. conEnvios: también sus filas de EnviosPDF (los PDF quedan en Drive). */
function apiTareaBorrar(req) {
  sesionDe(req, "docente");
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const t = tareaDe(req.id, true);
    tablaFija("Tareas", CAB_TAREA).deleteRow(t._fila);
    if (req.conEnvios) {
      const sh = tablaFija("EnviosPDF", CAB_ENVIO);
      leerTabla(sh).filas.filter(e => e.TAREA === t.id).map(e => e._fila).sort((a, b) => b - a).forEach(n => sh.deleteRow(n));
    }
    invalidarCache(["tareas", "envios"]);
  } finally { lock.releaseLock(); }
  return {};
}

/* ---------- ver: docente (todas las entregas) o alumno (las suyas) ---------- */

function apiTareaVer(req) {
  const s = sesionDe(req);
  const t = tareaDe(req.id);
  const c = clasesTodas().find(x => x.id === t.clase);
  const clase = c ? clasePublica(c) : null;
  if (s.rol === "docente") {
    return { tarea: tareaPublica(t), clase, version: VERSION_API,
             envios: enviosTodos().filter(e => e.TAREA === t.id).map(envioDocente),
             alumnos: alumnosTodos().filter(esActivo).map(pub) };
  }
  if (t.oculto) throw new Error("Esta tarea no está disponible.");
  const todos = alumnosTodos(), env = enviosTodos();
  return { tarea: tareaPublica(t), clase, max: MAX_PDF_MB,
           mios: s.codigos.map(cod => {
             const a = todos.find(x => x.CODIGO === cod), e = env.find(x => x.TAREA === t.id && x.CODIGO === cod);
             return Object.assign(pub(a), { envio: e ? envioAlumno(e, t) : null });
           }) };
}

/* ---------- alumno: subir su PDF o Excel ---------- */

/** Mira los primeros bytes (no confía en el nombre): PDF, Excel nuevo/ODS (zip) o Excel antiguo (OLE). */
function detectarArchivo(bytes, nombre) {
  const b = i => (bytes[i] + 256) % 256;
  const ext = (/\.([a-z0-9]{2,5})$/i.exec(String(nombre || "")) || [])[1];
  const e = ext ? ext.toLowerCase() : "";
  const inicio = bytes.slice(0, 1024).map(x => String.fromCharCode((x + 256) % 256)).join("");
  if (inicio.indexOf("%PDF") >= 0) return { tipo: "pdf", ext: "pdf" };
  if (b(0) === 0x50 && b(1) === 0x4B) {                                       // zip: xlsx, xlsm, ods (o docx/pptx: no)
    if (e === "xlsx" || e === "xlsm" || e === "ods") return { tipo: "excel", ext: e };
    return null;
  }
  if (b(0) === 0xD0 && b(1) === 0xCF && b(2) === 0x11 && b(3) === 0xE0 && e === "xls") return { tipo: "excel", ext: "xls" };
  return null;
}

function apiTareaSubir(req) {
  const s = sesionDe(req, "alumno");
  const a = alumnoDeSesion(s, req.codigo);
  const t = tareaDe(req.id, true);
  if (t.oculto) throw new Error("Esta tarea no está disponible.");
  if (!t.abierto) throw new Error("La entrega está cerrada. Si necesitas entregar, avísale a tu docente.");
  const b64 = String(req.archivo || req.pdf || "").replace(/^data:[^,]*,/, "");
  if (!b64) throw new Error("No llegó el archivo. Vuelve a elegirlo.");
  const bytes = Utilities.base64Decode(b64);
  if (bytes.length > MAX_PDF_MB * 1024 * 1024) throw new Error(`El archivo pesa más de ${MAX_PDF_MB} MB.`);
  const det = detectarArchivo(bytes, req.nombre);
  const pide = t.formato === "excel" ? "un Excel (.xlsx)" : t.formato === "ambos" ? "un PDF o un Excel (.xlsx)" : "un PDF";
  if (!det || (t.formato !== "ambos" && det.tipo !== t.formato))
    throw new Error(`Esta entrega pide ${pide}. ` + (t.formato === "pdf" ? "Conviértelo a PDF y vuelve a subirlo."
      : "En Google Sheets: Archivo → Descargar → Microsoft Excel (.xlsx)."));

  // Revisa ANTES de crear el archivo (sin candado: Drive tarda y no debe frenar a los demás)
  const antes = enviosTodos(true).find(e => e.TAREA === t.id && e.CODIGO === a.CODIGO);
  if (antes && !vacio(antes.NOTA)) throw new Error("Tu docente ya revisó este trabajo. Si necesitas cambiarlo, avísale.");
  const nombre = `${a.GRUPO}-${String(a.N || "").padStart(2, "0")} - ${a["APELLIDOS Y NOMBRES"]} - ${limpiarNombre(t.titulo)}.${det.ext}`;
  const archivo = carpetaTarea(t).createFile(Utilities.newBlob(bytes, MIME_EXT[det.ext], nombre));

  let viejos = [], fila;
  const lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    const sh = tablaFija("EnviosPDF", CAB_ENVIO), tb = leerTabla(sh);
    const previo = tb.filas.find(e => e.TAREA === t.id && e.CODIGO === a.CODIGO);
    if (previo && !vacio(previo.NOTA)) { archivo.setTrashed(true); throw new Error("Tu docente ya revisó este trabajo. Si necesitas cambiarlo, avísale."); }
    fila = { TAREA: t.id, CODIGO: a.CODIGO, ALUMNO: a["APELLIDOS Y NOMBRES"], GRUPO: a.GRUPO, N: a.N,
             ARCHIVO_ID: archivo.getId(), NOMBRE: limpiarNombre(req.nombre) || "trabajo." + det.ext, KB: Math.round(bytes.length / 1024),
             HORA: new Date(), VECES: previo ? (Number(previo.VECES) || 1) + 1 : 1,
             NOTA: "", COMENTARIO: "", ANOTACIONES: "", CORREGIDO_ID: "", CALIFICADO: "", TIPO: det.tipo, EXT: det.ext, HOJA_ID: "" };
    if (previo) {
      viejos = [previo.ARCHIVO_ID, previo.CORREGIDO_ID, idAnotDrive(previo.ANOTACIONES), previo.HOJA_ID];
      escribirFila(sh, tb, previo._fila, fila);
    } else sh.appendRow(filaDesde(tb.cab, fila));
    invalidarCache(["envios"]);
  } finally { lock.releaseLock(); }
  viejos.forEach(aPapelera);                       // el archivo anterior va a la papelera de tu Drive (se puede recuperar)
  return { envio: envioAlumno(fila, t) };
}

/* ---------- docente: abrir, calificar, reiniciar ---------- */

function filaEnvio(sh, idTarea, codigo) {
  const tb = leerTabla(sh);
  const f = tb.filas.find(e => e.TAREA === String(idTarea || "") && e.CODIGO === codigo);
  if (!f) throw new Error("Ese alumno no tiene entrega en esta tarea.");
  return { tb, f };
}
const idAnotDrive = v => { const m = /^drive:([\w-]+)$/.exec(String(v || "")); return m ? m[1] : ""; };
function leerAnot(v) {
  let txt = String(v || "");
  const id = idAnotDrive(txt);
  if (id) { try { txt = DriveApp.getFileById(id).getBlob().getDataAsString("UTF-8"); } catch (_) { txt = ""; } }
  try { return JSON.parse(txt || "[]"); } catch (_) { return []; }
}

function apiTareaPdf(req) {
  sesionDe(req, "docente");
  const { f } = filaEnvio(tablaFija("EnviosPDF", CAB_ENVIO), req.id, req.codigo);
  let bytes;
  try { bytes = DriveApp.getFileById(String(f.ARCHIVO_ID)).getBlob().getBytes(); }
  catch (_) { throw new Error("No encuentro el archivo en tu Drive (¿lo borraste?). Reinicia su entrega para que lo vuelva a subir."); }
  // pdf = el archivo en base64 (PDF o Excel, según tipo)
  return { pdf: Utilities.base64Encode(bytes), tipo: tipoEnvio(f), ext: String(f.EXT || "") || (tipoEnvio(f) === "excel" ? "xlsx" : "pdf"),
           anot: leerAnot(f.ANOTACIONES), nota: vacio(f.NOTA) ? null : Number(f.NOTA), comentario: String(f.COMENTARIO || ""),
           hoja: f.HOJA_ID ? urlHoja(f.HOJA_ID) : null };
}

/** Guarda nota, comentario y anotaciones. corregido = PDF ya con las marcas (base64); quitarCorregido = ya no hay marcas. */
function apiTareaCalificar(req) {
  sesionDe(req, "docente");
  tareaDe(req.id);
  const nota = vacio(req.nota) ? "" : Number(String(req.nota).replace(",", "."));
  if (nota !== "" && !(nota >= 0 && nota <= 20)) throw new Error("La nota va de 0 a 20.");
  const anot = String(req.anot || "[]");
  const sh = tablaFija("EnviosPDF", CAB_ENVIO);
  const { f } = filaEnvio(sh, req.id, req.codigo);

  // Archivos en Drive primero (sin candado)
  let carpeta = null, original = null;
  try { original = DriveApp.getFileById(String(f.ARCHIVO_ID)); const it = original.getParents(); if (it.hasNext()) carpeta = it.next(); } catch (_) {}
  if (!carpeta) carpeta = carpetaTarea(tareaDe(req.id));
  const base = original ? original.getName() : limpiarNombre(f.ALUMNO) + ".pdf";
  const viejos = [];
  let corregidoId = String(f.CORREGIDO_ID || "");
  if (req.corregido) {
    const nuevo = carpeta.createFile(Utilities.newBlob(Utilities.base64Decode(String(req.corregido)), "application/pdf", "CORREGIDO - " + base));
    try { nuevo.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (_) {}
    viejos.push(corregidoId); corregidoId = nuevo.getId();
  } else if (req.quitarCorregido) { viejos.push(corregidoId); corregidoId = ""; }
  let celda = anot;
  viejos.push(idAnotDrive(f.ANOTACIONES));
  if (anot.length > MAX_CELDA) {
    celda = "drive:" + carpeta.createFile(Utilities.newBlob(anot, "application/json", "_anotaciones - " + base.replace(/\.(pdf|xlsx?|xlsm|ods)$/i, "") + ".json")).getId();
  }

  const calificado = vacio(nota) ? "" : new Date();
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const { tb, f: fila } = filaEnvio(sh, req.id, req.codigo);
    escribirFila(sh, tb, fila._fila, { NOTA: nota, COMENTARIO: String(req.comentario || "").trim(), ANOTACIONES: celda,
                                        CORREGIDO_ID: corregidoId, CALIFICADO: calificado });
    invalidarCache(["envios"]);
  } finally { lock.releaseLock(); }
  viejos.filter(Boolean).forEach(aPapelera);
  return { nota: vacio(nota) ? null : nota, calificado: calificado || null, corregido: urlDrive(corregidoId) };
}

/** Borra la entrega de un alumno para que la vuelva a subir (los archivos van a la papelera de tu Drive). */
function apiTareaReiniciar(req) {
  sesionDe(req, "docente");
  let viejos = [];
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const sh = tablaFija("EnviosPDF", CAB_ENVIO);
    const { f } = filaEnvio(sh, req.id, req.codigo);
    viejos = [f.ARCHIVO_ID, f.CORREGIDO_ID, idAnotDrive(f.ANOTACIONES), f.HOJA_ID];
    sh.deleteRow(f._fila);
    invalidarCache(["envios"]);
  } finally { lock.releaseLock(); }
  viejos.forEach(aPapelera);
  return {};
}

/** Alumno: descarga su evaluación (la copia CORREGIDA si hay marcas; si no, su PDF). Solo con la tarea devuelta. */
function apiTareaMiPdf(req) {
  const s = sesionDe(req, "alumno");
  const a = alumnoDeSesion(s, req.codigo);
  const t = tareaDe(req.id);
  if (!t.devuelto) throw new Error("Tu docente todavía no devuelve las evaluaciones.");
  const e = enviosTodos().find(x => x.TAREA === t.id && x.CODIGO === a.CODIGO);
  if (!e) throw new Error("No tienes entrega en esta tarea.");
  if (tipoEnvio(e) === "excel") {                  // Excel: su archivo tal cual + las marcas del docente (la web las muestra encima)
    let bytes;
    try { bytes = DriveApp.getFileById(String(e.ARCHIVO_ID)).getBlob().getBytes(); }
    catch (_) { throw new Error("No se encuentra tu archivo. Avísale a tu docente."); }
    const { f } = filaEnvio(tablaFija("EnviosPDF", CAB_ENVIO), t.id, a.CODIGO);
    const ext = String(e.EXT || "xlsx");
    return { pdf: Utilities.base64Encode(bytes), tipo: "excel", ext, anot: leerAnot(f.ANOTACIONES),
             nombre: limpiarNombre(t.titulo) + " - " + limpiarNombre(a["APELLIDOS Y NOMBRES"]) + "." + ext };
  }
  let archivo = null, corregido = false;
  if (e.CORREGIDO_ID) { try { archivo = DriveApp.getFileById(String(e.CORREGIDO_ID)); corregido = true; } catch (_) {} }
  if (!archivo) { try { archivo = DriveApp.getFileById(String(e.ARCHIVO_ID)); } catch (_) {} }
  if (!archivo) throw new Error("No se encuentra tu archivo. Avísale a tu docente.");
  return { pdf: Utilities.base64Encode(archivo.getBlob().getBytes()), corregido,
           nombre: (corregido ? "CORREGIDO - " : "") + limpiarNombre(t.titulo) + " - " + limpiarNombre(a["APELLIDOS Y NOMBRES"]) + ".pdf" };
}

/** Docente: abre la entrega de Excel como Google Sheet (copia convertida, privada, junto al original). Se crea una sola vez. */
const urlHoja = id => "https://docs.google.com/spreadsheets/d/" + id + "/edit";
function apiTareaHoja(req) {
  sesionDe(req, "docente");
  const sh = tablaFija("EnviosPDF", CAB_ENVIO);
  const { f } = filaEnvio(sh, req.id, req.codigo);
  if (tipoEnvio(f) !== "excel") throw new Error("Esta entrega no es un Excel.");
  if (f.HOJA_ID) { try { if (!DriveApp.getFileById(String(f.HOJA_ID)).isTrashed()) return { hoja: urlHoja(f.HOJA_ID) }; } catch (_) {} }
  let original;
  try { original = DriveApp.getFileById(String(f.ARCHIVO_ID)); }
  catch (_) { throw new Error("No encuentro el archivo en tu Drive (¿lo borraste?)."); }
  const it = original.getParents(), carpeta = it.hasNext() ? it.next() : carpetaTarea(tareaDe(req.id));
  let copia;
  try {
    copia = Drive.Files.copy({ name: "VISTA - " + original.getName().replace(/\.(xlsx?|xlsm|ods)$/i, ""),
                               mimeType: MimeType.GOOGLE_SHEETS, parents: [carpeta.getId()] }, original.getId());
  } catch (ex) {
    throw new Error("No se pudo convertir a Google Sheets. Revisa que el servicio «Drive API» esté agregado en Apps Script (Servicios → + → Drive API). " + (ex && ex.message || ""));
  }
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const { tb, f: fila } = filaEnvio(sh, req.id, req.codigo);
    escribirFila(sh, tb, fila._fila, { HOJA_ID: copia.id });
    invalidarCache(["envios"]);
  } finally { lock.releaseLock(); }
  return { hoja: urlHoja(copia.id) };
}

/* ======================= MATERIALES POR PARTES =======================
   Un material puede ir "por partes": el docente abre la siguiente desde la misma página
   y los alumnos la ven aparecer (la página pregunta cada pocos segundos).
   Se guarda en Propiedades del script (paso_<material>) y en memoria para responder rápido. */
const PASO_SEG = 6 * 60 * 60;
function clavePaso(material) {
  const k = String(material || "").toLowerCase().replace(/[^a-z0-9-]/g, "");
  if (!k) throw new Error("Falta el material.");
  return "paso_" + k;
}
/* ======================= IMAGEN EN EL DOCUMENTO DEL ALUMNO =======================
   Los alumnos abren su copia sin iniciar sesión en Google, y así Docs no les deja insertar imágenes.
   El Panel (que corre con la cuenta del docente, dueña de las copias) la inserta por ellos:
   reemplaza el primer «[imagen]» que encuentre en el documento o, si no hay, la pone al final. */
const MAX_IMG_MB = 4;
const ANCHO_IMG = { pequena: 190, mediana: 300, grande: 600 };     // píxeles de Docs (la hoja A4 útil mide ~600)

function apiDocImagen(req) {
  const s = sesionDe(req);
  const docente = s.rol === "docente";
  const c = clasesTodas().find(x => x.id === normId(req.id));
  if (!c || (!docente && !c.publicada)) throw new Error("Esta clase no está disponible.");
  const a = docente ? alumnosTodos().find(x => x.CODIGO === req.codigo) : alumnoDeSesion(s, req.codigo);
  if (!a) throw new Error("No se encontró al alumno.");

  const fila = datos("entregas", () => leerTabla(hoja(HOJA.entregas)).filas)
    .filter(f => normId(f.CLASE) === c.id && esFilaDe(f, a) && f.ENLACE && (!f.TIPO || f.TIPO === "documento"))
    .sort((p, q) => (q.CODIGO === a.CODIGO) - (p.CODIGO === a.CODIGO))[0];
  if (!fila) throw new Error("Aún no tienes documento en esta clase. Avísale a tu docente.");
  const docId = fila.ARCHIVO_ID || ((/\/d\/([\w-]+)/.exec(fila.ENLACE) || [])[1]);
  if (!docId) throw new Error("No se pudo ubicar tu documento. Avísale a tu docente.");

  const b64 = String(req.imagen || "").replace(/^data:[^,]*,/, "");
  if (!b64) throw new Error("No llegó la imagen. Vuelve a elegirla.");
  const bytes = Utilities.base64Decode(b64);
  if (bytes.length > MAX_IMG_MB * 1024 * 1024) throw new Error(`La imagen pesa más de ${MAX_IMG_MB} MB.`);
  const b = i => (bytes[i] + 256) % 256;
  const mime = b(0) === 0x89 && b(1) === 0x50 ? "image/png" : b(0) === 0xFF && b(1) === 0xD8 ? "image/jpeg" : b(0) === 0x47 && b(1) === 0x49 ? "image/gif" : "";
  if (!mime) throw new Error("Ese archivo no es una imagen (usa JPG o PNG).");
  const blob = Utilities.newBlob(bytes, mime, "imagen");

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const doc = DocumentApp.openById(docId), body = doc.getBody();
    let img = null, dondeMarca = false;
    const r = body.findText("\\[[Ii][Mm][Aa][Gg][Ee][Nn]\\]");
    if (r) {
      const t = r.getElement().asText(), ini = r.getStartOffset();
      t.deleteText(ini, r.getEndOffsetInclusive());
      try { img = doc.newPosition(t, ini).insertInlineImage(blob); }
      catch (_) { const par = t.getParent(); img = par.insertInlineImage(par.getChildIndex(t), blob); }
      dondeMarca = true;
    } else {
      img = body.appendParagraph("").appendInlineImage(blob);
    }
    const ancho = ANCHO_IMG[req.tamano] || ANCHO_IMG.mediana;
    const w = img.getWidth(), h = img.getHeight();
    if (w && h) { img.setWidth(ancho); img.setHeight(Math.round(h * ancho / w)); }
    if (req.descripcion) img.setAltDescription(String(req.descripcion).slice(0, 200));
    doc.saveAndClose();
    return { donde: dondeMarca ? "marca" : "final", url: fila.ENLACE };
  } finally { lock.releaseLock(); }
}

/* ======================= ENVÍO DE ENLACE + DOCUMENTO (práctica de entrega) =======================
   El alumno practica cómo se entrega un trabajo: pega el enlace de su Google Docs y elige el archivo descargado
   (.docx o .pdf). Solo se REGISTRA el envío (enlace, nombre, formato y peso del archivo): el archivo no se guarda,
   porque el docente ya tiene acceso a las copias. Puede volver a enviar: se cuentan los intentos.
   Pestaña «EnviosDoc»: una fila por alumno y clase. */
const CAB_ENVDOC = ["CLASE", "CODIGO", "ALUMNO", "GRUPO", "ENLACE", "ARCHIVO", "FORMATO", "PESO_KB", "INTENTOS", "PRIMERO", "HORA"];
const idDeDoc = u => (/docs\.google\.com\/document\/(?:u\/\d+\/)?d\/([\w-]{20,})/.exec(String(u || "")) || [])[1] || "";
function envioFilas(clase) { const sh = tablaFija("EnviosDoc", CAB_ENVDOC), t = leerTabla(sh); return { sh, t, filas: t.filas.filter(f => normId(f.CLASE) === clase) }; }
const envioPub = f => ({ codigo: f.CODIGO, alumno: f.ALUMNO, grupo: f.GRUPO, enlace: f.ENLACE, archivo: f.ARCHIVO, formato: f.FORMATO,
                         pesoKb: Number(f.PESO_KB) || 0, intentos: Number(f.INTENTOS) || 0, primero: f.PRIMERO, hora: f.HORA });
function claseVisible(s, id) {
  const c = clasesTodas().find(x => x.id === normId(id));
  if (!c || (s.rol !== "docente" && !c.publicada)) throw new Error("Esta clase no está disponible.");
  return c;
}

function apiEnvioVer(req) {
  const s = sesionDe(req, "alumno"), a = alumnoDeSesion(s, req.codigo), c = claseVisible(s, req.id);
  const f = envioFilas(c.id).filas.find(x => x.CODIGO === a.CODIGO);
  return { envio: f ? envioPub(f) : null };
}

function apiEnvioRegistrar(req) {
  const s = sesionDe(req, "alumno"), a = alumnoDeSesion(s, req.codigo), c = claseVisible(s, req.id);
  const enlace = String(req.enlace || "").trim(), id = idDeDoc(enlace);
  if (!id) throw new Error("Ese no es un enlace de Google Docs. Debe empezar con https://docs.google.com/document/…");
  const suyo = datos("entregas", () => leerTabla(hoja(HOJA.entregas)).filas)
    .filter(f => normId(f.CLASE) === c.id && f.CODIGO === a.CODIGO)
    .map(f => f.ARCHIVO_ID || idDeDoc(f.ENLACE)).filter(Boolean);
  if (suyo.length && suyo.indexOf(id) < 0) throw new Error("Ese enlace es de otro documento. Copia el enlace de TU documento de esta clase (el que abres con «Ir a mi documento»).");
  const archivo = String(req.archivo || "").slice(0, 150), formato = String(req.formato || "").toLowerCase();
  if (!archivo || ["docx", "pdf", "odt"].indexOf(formato) < 0) throw new Error("Falta el documento descargado (.docx o .pdf).");
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const { sh, t, filas } = envioFilas(c.id);
    const f = filas.find(x => x.CODIGO === a.CODIGO);
    const cambios = { ENLACE: enlace, ARCHIVO: archivo, FORMATO: formato, PESO_KB: Math.round((Number(req.peso) || 0) / 1024),
                      INTENTOS: (f ? Number(f.INTENTOS) || 0 : 0) + 1, HORA: new Date() };
    if (f) escribirFila(sh, t, f._fila, cambios);
    else sh.appendRow(filaDesde(t.cab, Object.assign({ CLASE: c.id, CODIGO: a.CODIGO, ALUMNO: a["APELLIDOS Y NOMBRES"], GRUPO: a.GRUPO, PRIMERO: new Date() }, cambios)));
    const g = envioFilas(c.id).filas.find(x => x.CODIGO === a.CODIGO);
    return { envio: envioPub(g) };
  } finally { lock.releaseLock(); }
}

function apiEnvioLista(req) {
  const s = sesionDe(req, "docente"), c = claseVisible(s, req.id);
  return { filas: envioFilas(c.id).filas.map(envioPub), alumnos: alumnosTodos().filter(esActivo).map(pub) };
}

function apiPasoVer(req) {
  sesionDe(req);
  const k = clavePaso(req.material);
  let v = cache().get(k);
  if (v === null) { v = PropertiesService.getScriptProperties().getProperty(k) || "0"; cache().put(k, v, PASO_SEG); }
  return { paso: Number(v) || 0 };
}
function apiPasoFijar(req) {
  sesionDe(req, "docente");
  const k = clavePaso(req.material);
  const v = String(Math.max(0, Math.min(99, Math.floor(Number(req.paso) || 0))));
  PropertiesService.getScriptProperties().setProperty(k, v);
  cache().put(k, v, PASO_SEG);
  return { paso: Number(v) };
}

/* ======================= EVALUACIONES EN HTML (revisión del docente) =======================
   Un material de una EC (eecc/<id>/material/m#ec#.html) guarda aquí lo que responde cada alumno.
   Pestaña «Evaluaciones»: una fila por alumno y evaluación.
     ESTADO: en curso (va respondiendo; se guarda en cada pregunta) · entregado · calificado
     INCIDENTES: veces que cerró, recargó, minimizó o cambió de ventana (1 punto menos cada una)
     RESPUESTAS: JSON con todo lo que respondió · PASO: pregunta en la que va
     REVISION: JSON con los ✓ / ✗ del docente · PUNTAJE: suma de los ✓ · DESCUENTO = INCIDENTES · NOTA = PUNTAJE − DESCUENTO (mínimo 0)
   El alumno solo ve su nota cuando el docente la guarda (ESTADO calificado). */
const CAB_EVAL = ["EVAL", "CODIGO", "ALUMNO", "GRUPO", "ESTADO", "PASO", "INCIDENTES", "INICIO", "HORA", "RESPUESTAS",
                  "REVISION", "PUNTAJE", "DESCUENTO", "NOTA", "CALIFICADO"];
const normEval = v => { const k = String(v || "").toLowerCase().replace(/[^a-z0-9-]/g, ""); if (!k) throw new Error("Falta la evaluación."); return k; };
const leerJSON = (v, def) => { try { return v ? JSON.parse(v) : def; } catch (_) { return def; } };
function evalFilas(id) { const sh = tablaFija("Evaluaciones", CAB_EVAL), t = leerTabla(sh); return { sh, t, filas: t.filas.filter(f => f.EVAL === id) }; }
function evalPublica(f, conRespuestas) {
  const o = { codigo: f.CODIGO, alumno: f.ALUMNO, grupo: f.GRUPO, estado: f.ESTADO || "en curso", paso: Number(f.PASO) || 0,
              incidentes: Number(f.INCIDENTES) || 0, inicio: f.INICIO, hora: f.HORA };
  if (conRespuestas) o.respuestas = leerJSON(f.RESPUESTAS, {});
  return o;
}
/** Grupos con el acceso cerrado a esa evaluación (se guardan en las propiedades del script). */
function evalCerrados(id) { return leerJSON(PropertiesService.getScriptProperties().getProperty("evalCerrados_" + id), []); }
const conNota = (o, f) => Object.assign(o, { puntaje: Number(f.PUNTAJE) || 0, descuento: Number(f.DESCUENTO) || 0, nota: Number(f.NOTA) || 0, calificado: f.CALIFICADO });

/** Alumno: su avance (para continuar donde se quedó) o, si ya fue calificado, su nota. */
function apiEvalVer(req) {
  const s = sesionDe(req, "alumno");
  const a = alumnoDeSesion(s, req.codigo), id = normEval(req.id);
  const f = evalFilas(id).filas.find(x => x.CODIGO === a.CODIGO);
  const cerrada = evalCerrados(id).indexOf(a.GRUPO) >= 0;
  if (cerrada && (!f || !f.ESTADO || f.ESTADO === "en curso")) return { estado: "cerrado", version: VERSION_API };
  if (!f) return { estado: "nuevo", version: VERSION_API };
  const o = evalPublica(f, f.ESTADO === "en curso" || !f.ESTADO);
  if (f.ESTADO === "calificado") conNota(o, f);
  return Object.assign(o, { version: VERSION_API });
}

/** Alumno: guarda su avance; con entregar:true la cierra. Las incidencias nunca bajan. */
function apiEvalGuardar(req) {
  const s = sesionDe(req, "alumno");
  const a = alumnoDeSesion(s, req.codigo), id = normEval(req.id);
  const resp = JSON.stringify(req.respuestas || {});
  if (resp.length > 45000) throw new Error("Las respuestas son demasiado largas.");
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const { sh, t, filas } = evalFilas(id);
    const f = filas.find(x => x.CODIGO === a.CODIGO);
    if (f && f.ESTADO && f.ESTADO !== "en curso") throw new Error("Ya entregaste esta evaluación.");
    // con el acceso cerrado ya no se avanza, pero quien estaba respondiendo sí puede entregar lo que tiene
    if (evalCerrados(id).indexOf(a.GRUPO) >= 0 && !(f && req.entregar)) throw new Error("La evaluación está cerrada para tu grupo.");
    const inc = Math.max(f ? Number(f.INCIDENTES) || 0 : 0, Math.max(0, Math.floor(Number(req.incidentes) || 0)));
    const paso = Math.max(f ? Number(f.PASO) || 0 : 0, Math.max(0, Math.floor(Number(req.paso) || 0)));
    const cambios = { ESTADO: req.entregar ? "entregado" : "en curso", PASO: paso, INCIDENTES: inc, HORA: new Date(), RESPUESTAS: resp };
    if (f) escribirFila(sh, t, f._fila, cambios);
    else sh.appendRow(filaDesde(t.cab, Object.assign({ EVAL: id, CODIGO: a.CODIGO, ALUMNO: a["APELLIDOS Y NOMBRES"], GRUPO: a.GRUPO, INICIO: new Date() }, cambios)));
    return { estado: cambios.ESTADO, incidentes: inc, paso };
  } finally { lock.releaseLock(); }
}

/** Docente: todos los alumnos activos con su estado, respuestas y revisión. */
function apiEvalLista(req) {
  sesionDe(req, "docente");
  const id = normEval(req.id);
  return { filas: evalFilas(id).filas.map(f => Object.assign(conNota(evalPublica(f, true), f), { revision: leerJSON(f.REVISION, {}) })),
           alumnos: alumnosTodos().filter(esActivo).map(pub), cerrados: evalCerrados(id), version: VERSION_API };
}

/** Docente: guarda los ✓ / ✗ y el puntaje; el Panel descuenta 1 punto por incidencia. */
function apiEvalCalificar(req) {
  sesionDe(req, "docente");
  const id = normEval(req.id);
  const puntaje = Math.max(0, Math.min(20, Number(req.puntaje) || 0));
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const { sh, t, filas } = evalFilas(id);
    const f = filas.find(x => x.CODIGO === req.codigo);
    if (!f) throw new Error("Ese alumno no tiene respuestas.");
    if (!f.ESTADO || f.ESTADO === "en curso") throw new Error("El alumno todavía no entrega.");
    const descuento = Number(f.INCIDENTES) || 0;
    const nota = Math.max(0, redondear(puntaje - descuento, 1));
    escribirFila(sh, t, f._fila, { ESTADO: "calificado", REVISION: JSON.stringify(req.revision || {}), PUNTAJE: redondear(puntaje, 2),
                                    DESCUENTO: descuento, NOTA: nota, CALIFICADO: new Date() });
    return { puntaje: redondear(puntaje, 2), descuento, nota };
  } finally { lock.releaseLock(); }
}

/** Docente: guarda como «entregado» lo que un alumno respondió en la versión sin internet (archivo que envió).
    Si ya tenía un intento, solo lo reemplaza con reemplazar:true. */
function apiEvalImportar(req) {
  sesionDe(req, "docente");
  const id = normEval(req.id);
  const a = alumnosTodos().find(x => x.CODIGO === String(req.codigo || ""));
  if (!a) throw new Error("No existe un alumno con ese código.");
  const resp = JSON.stringify(req.respuestas || {});
  if (resp.length > 45000) throw new Error("Las respuestas son demasiado largas.");
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const { sh, t, filas } = evalFilas(id);
    const f = filas.find(x => x.CODIGO === a.CODIGO);
    if (f && !req.reemplazar) throw new Error("Ese alumno ya tiene un intento.");
    const fecha = v => { const d = new Date(v); return isNaN(d) ? new Date() : d; };
    const cambios = { ESTADO: "entregado", PASO: Math.max(0, Math.floor(Number(req.paso) || 0)), INCIDENTES: Math.max(0, Math.floor(Number(req.incidentes) || 0)),
                      INICIO: fecha(req.inicio), HORA: fecha(req.fin), RESPUESTAS: resp, REVISION: "", PUNTAJE: "", DESCUENTO: "", NOTA: "", CALIFICADO: "" };
    if (f) escribirFila(sh, t, f._fila, cambios);
    else sh.appendRow(filaDesde(t.cab, Object.assign({ EVAL: id, CODIGO: a.CODIGO, ALUMNO: a["APELLIDOS Y NOMBRES"], GRUPO: a.GRUPO }, cambios)));
    return { estado: "entregado" };
  } finally { lock.releaseLock(); }
}

/** Docente: abre o cierra la evaluación para uno o varios grupos. */
function apiEvalAcceso(req) {
  sesionDe(req, "docente");
  const id = normEval(req.id), grupos = [].concat(req.grupos || []).map(String);
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    let c = evalCerrados(id).filter(g => grupos.indexOf(g) < 0);
    if (req.cerrar) c = c.concat(grupos);
    PropertiesService.getScriptProperties().setProperty("evalCerrados_" + id, JSON.stringify(c));
    return { cerrados: c };
  } finally { lock.releaseLock(); }
}

/** Docente: borra el intento de esos alumnos para que vuelvan a empezar. */
function apiEvalReiniciar(req) {
  sesionDe(req, "docente");
  const id = normEval(req.id), codigos = req.codigos || [];
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const { sh, filas } = evalFilas(id);
    filas.filter(f => codigos.indexOf(f.CODIGO) >= 0).map(f => f._fila).sort((x, y) => y - x).forEach(n => sh.deleteRow(n));
  } finally { lock.releaseLock(); }
  return {};
}

/* ======================= UTILIDADES ======================= */

function valorConfig(clave) {
  const sh = hoja(HOJA.config);
  if (sh.getLastRow() < 2) return "";
  const fila = sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues().find(r => r[0] === clave);
  return fila ? fila[1] : "";
}

function salida(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
