/* ==========================================================
   PANEL AULA VIRTUAL  ·  Apps Script del "Panel Aula Virtual"

   Se pega en: Panel Aula Virtual → Extensiones → Apps Script.
   Requiere el servicio avanzado "Drive API" (Servicios → + → Drive API)
   para leer los PDF de la institución.

   Menú "Aula" (aparece al abrir la hoja):
     · Configurar panel ............ crea pestañas, listas desplegables y formato (1.ª vez)
     · Importar alumnos (PDF) ...... lee los PDF de <MES>/LISTAS
     · Importar alumnos (texto) .... lee lo pegado en la pestaña "Importar"
     · Nueva clase / EC ............ crea la carpeta y su fila en "Clases"
     · Compartir archivo ........... un archivo de Drive que TODOS ven (solo lectura), sin copia por alumno
     · Generar copias .............. copia la semilla de cada clase para cada alumno
     · Actualizar laboratorio ...... recalcula "Comparte con" y el mapa de PCs
     · Limpiar copias borradas ..... quita de Entregas lo que mandaste a la papelera
     · Reparar códigos ............. códigos convertidos en número (2026E0258 → 2,03E+261) y copias repetidas
     · Copiado automático .......... cada 15 min crea las copias que falten (solo clases PUBLICADAS)
     · Actualizar web ahora ........ borra la memoria de la web (lo nuevo se ve al instante)
     · Web rápida .................. el Panel escribe conexion/datos.json en GitHub: la web carga al instante
     · Publicar en la web ahora .... sube esos datos públicos en el momento
     · Reiniciar para grupo nuevo .. guarda una copia del Panel y lo deja vacío para el grupo siguiente
     · Contraseña docente .......... crea o repone tu clave de la web (api.gs)

   Estructura en Drive:
     AULA VIRTUAL/                 (carpeta donde está este Panel)
       BIBLIOTECA/                 semillas reutilizables
       NOV 2026/                   carpeta del mes (Config → MES)
         LISTAS/                   PDF de la institución
         U1/ C1 - Tema/            SEMILLA - profesor  +  ALUMNOS/ (copias)
         U1/ EC1 - Tema/           (igual que una clase)
         U2/ ...
   Orden de cada unidad: C1 · C2 · EC1 · C4 · C5 · EC2 · C7 · C8 · EC3
   IDs: u1c4 = clase 4 de la unidad 1 · ec2u1 = evaluación continua 2 de la unidad 1
   ========================================================== */

const HOJA = {
  config: "Config", alumnos: "Alumnos", clases: "Clases", entregas: "Entregas",
  enlaces: "Enlaces", lab: "Laboratorio", importar: "Importar"
};

const CABECERAS = {
  Alumnos:  ["CODIGO", "APELLIDOS Y NOMBRES", "N LISTA", "ESTADO", "GRUPO", "N", "PC", "COMPARTE CON", "ORIGEN", "NOTA"],
  Clases:   ["ID", "TIPO", "UNIDAD", "N", "TEMA", "CARPETA", "PUBLICADA", "COPIAS", "NOTA"],
  Entregas: ["CLASE", "CODIGO", "GRUPO", "N", "ALUMNO", "ENLACE", "ARCHIVO_ID", "CREADO", "SEMILLA", "TITULO", "TIPO"],
  Enlaces:  ["CLASE", "ORDEN", "TIPO", "TITULO", "URL", "PARA"]
};

const ESTADOS = ["Pendiente", "Activo", "No asiste", "Retirado"];
const TIPOS_ENLACE = ["enlace", "documento", "hoja", "presentacion", "encuesta", "video", "web", "juego"];
const MESES = ["ENE", "FEB", "MAR", "ABR", "MAY", "JUN", "JUL", "AGO", "SET", "OCT", "NOV", "DIC"];
const MESES_LARGOS = ["ENERO", "FEBRERO", "MARZO", "ABRIL", "MAYO", "JUNIO", "JULIO", "AGOSTO",
                      "SETIEMBRE", "OCTUBRE", "NOVIEMBRE", "DICIEMBRE"];
const LIMITE_MS = 5 * 60 * 1000;   // Apps Script corta a los 6 min; paramos antes

/* ======================= MENÚ ======================= */

function onOpen() {
  SpreadsheetApp.getUi().createMenu("Aula")
    .addItem("Configurar panel (primera vez)", "configurarPanel")
    .addSeparator()
    .addItem("Importar alumnos (PDF en LISTAS)", "importarAlumnosPDF")
    .addItem("Importar alumnos (texto pegado en «Importar»)", "importarAlumnosTexto")
    .addSeparator()
    .addItem("Asignar grupo a los seleccionados…", "asignarGrupoSeleccion")
    .addSeparator()
    .addItem("Nueva clase / EC…", "nuevaClase")
    .addItem("Compartir archivo en una clase (sin copias)…", "compartirArchivo")
    .addItem("Generar copias", "generarCopias")
    .addItem("Limpiar copias borradas", "limpiarCopias")
    .addItem("Reparar códigos y copias repetidas…", "repararCodigos")
    .addItem("Copiado automático (activar / desactivar)", "alternarCopiasAuto")
    .addItem("Actualizar web ahora", "refrescarWeb")
    .addItem("Web rápida (activar / desactivar)", "alternarWebRapida")
    .addItem("Publicar en la web ahora", "publicarWebAhora")
    .addSeparator()
    .addItem("Actualizar laboratorio", "actualizarLaboratorio")
    .addItem("Abrir carpeta del mes", "abrirCarpetaMes")
    .addSeparator()
    .addItem("Reiniciar para un grupo nuevo…", "reiniciarGrupo")
    .addItem("Contraseña docente…", "contrasenaDocente")
    .addToUi();
}

/* ======================= CONFIGURACIÓN ======================= */

function configurarPanel() {
  const ss = SpreadsheetApp.getActive();

  // Config
  const cfg = hoja(HOJA.config);
  if (cfg.getLastRow() < 2) {
    const raiz = DriveApp.getFileById(ss.getId()).getParents().next();
    const hoy = new Date();
    cfg.getRange(1, 1, 5, 3).setValues([
      ["CLAVE", "VALOR", "PARA QUÉ"],
      ["MES", MESES[hoy.getMonth()] + " " + hoy.getFullYear(), "Nombre de la carpeta del mes actual (ej. NOV 2026)"],
      ["GRUPOS", "G1,G2", "Grupos separados por coma"],
      ["PCS", 30, "Cantidad de PC de la sede (lo cambias al llegar)"],
      ["RAIZ_ID", raiz.getId(), "Carpeta AULA VIRTUAL (no tocar)"]
    ]);
    estiloCabecera(cfg, 3);
    cfg.setColumnWidth(2, 200); cfg.setColumnWidth(3, 380);
  }
  // Claves que se agregaron después (no pisa lo que ya escribiste)
  const existentes = cfg.getRange(1, 1, cfg.getLastRow(), 1).getValues().map(r => r[0]);
  [["DOCENTE", "Docente", "Tu nombre como aparece en la web"],
   ["MINUTOS_SESION", 45, "Minutos sin uso antes de que la web cierre la sesión (5 a 180). Vale desde el próximo ingreso"]].forEach(f => { if (existentes.indexOf(f[0]) < 0) cfg.appendRow(f); });

  // Tablas
  Object.keys(CABECERAS).forEach(n => {
    const sh = hoja(n);
    asegurarCabecera(sh, CABECERAS[n]);
    estiloCabecera(sh, CABECERAS[n].length);
  });

  const grupos = config().grupos;
  const al = hoja(HOJA.alumnos);
  validacionLista(al, colDe(al, "ESTADO"), ESTADOS);
  validacionLista(al, colDe(al, "GRUPO"), grupos);
  al.setColumnWidth(colDe(al, "APELLIDOS Y NOMBRES"), 320);
  al.setColumnWidth(colDe(al, "COMPARTE CON"), 260);
  al.getRange(2, colDe(al, "COMPARTE CON"), al.getMaxRows() - 1, 1).setFontColor("#9a3412");

  const cl = hoja(HOJA.clases);   // las casillas PUBLICADA se crean fila por fila (si no, appendRow escribe al final de la hoja)
  cl.setColumnWidth(colDe(cl, "TEMA"), 280);

  const en = hoja(HOJA.enlaces);
  validacionLista(en, colDe(en, "TIPO"), TIPOS_ENLACE);
  validacionLista(en, colDe(en, "PARA"), ["Todos"].concat(grupos));
  en.getRange(2, 1, en.getMaxRows() - 1, 1).setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInRange(cl.getRange("A2:A"), true).setAllowInvalid(false).build());
  en.setColumnWidth(colDe(en, "TITULO"), 260); en.setColumnWidth(colDe(en, "URL"), 320);

  const imp = hoja(HOJA.importar);
  if (imp.getLastRow() === 0) imp.getRange("A1").setValue("Pega aquí (desde la celda A2) el texto copiado del PDF de la institución y usa Aula → Importar alumnos (texto).");

  hoja(HOJA.lab);
  ["Hoja 1", "Sheet1", "Hoja1"].forEach(n => { const s = ss.getSheetByName(n); if (s && s.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(s); });

  carpetaMes(); // crea la carpeta del mes si no existe
  ss.setActiveSheet(al);
  aviso("Panel listo. Siguiente paso: deja los PDF de la institución en " + config().mes + "/LISTAS y usa Aula → Importar alumnos (PDF).");
}

/* ======================= IMPORTAR ALUMNOS ======================= */

function importarAlumnosPDF() {
  const listas = subcarpeta(carpetaMes(), "LISTAS");
  const it = listas.getFilesByType(MimeType.PDF);
  const lotes = [];
  while (it.hasNext()) {
    const f = it.next();
    lotes.push({ origen: "PDF " + f.getName(), texto: pdfATexto(f) });
  }
  if (!lotes.length) return aviso("No hay PDF en " + config().mes + "/LISTAS.");
  fusionarAlumnos(lotes);
}

function importarAlumnosTexto() {
  const imp = hoja(HOJA.importar);
  if (imp.getLastRow() < 2) return aviso("Pega el texto en la pestaña «Importar» desde la celda A2.");
  const texto = imp.getRange(2, 1, imp.getLastRow() - 1, Math.max(1, imp.getLastColumn()))
    .getDisplayValues().map(f => f.join(" ")).join("\n");
  fusionarAlumnos([{ origen: "Texto pegado", texto }]);
}

/** Convierte el PDF a Google Doc temporal (Drive lo lee), extrae el texto y lo borra. */
function pdfATexto(file) {
  const tmp = Drive.Files.copy({ name: "_tmp_" + file.getName(), mimeType: MimeType.GOOGLE_DOCS },
                               file.getId(), { ocrLanguage: "es" });
  try { return DocumentApp.openById(tmp.id).getBody().getText(); }
  finally { DriveApp.getFileById(tmp.id).setTrashed(true); }
}

/** Saca { mes, alumnos:[{n, codigo, nombre}] } del texto del "Registro de evaluación". */
function leerRegistro(texto) {
  const t = texto.toUpperCase().replace(/ /g, " ");
  const alumnos = [];
  const re = /(?:^|\s)(\d{1,3})\s+(\d{4}[A-Z]\d{4})\s+([A-ZÁÉÍÓÚÑÜ][A-ZÁÉÍÓÚÑÜ'.\- ]*[A-ZÁÉÍÓÚÑÜ])/g;
  let m;
  while ((m = re.exec(t))) alumnos.push({ n: Number(m[1]), codigo: m[2], nombre: m[3].replace(/\s+/g, " ").trim() });
  const mm = /MES\s+([A-ZÁÉÍÓÚ]+)/.exec(t), aa = /AÑO\s+(\d{4})/.exec(t);
  let mes = "";
  if (mm && aa) { const i = MESES_LARGOS.indexOf(mm[1].replace("SEPTIEMBRE", "SETIEMBRE")); if (i >= 0) mes = MESES[i] + " " + aa[1]; }
  return { mes, alumnos };
}

function fusionarAlumnos(lotes) {
  const sh = hoja(HOJA.alumnos);
  codigoComoTexto(sh);   // si no, 2026E0258 se guarda como número gigante
  const tabla = leerTabla(sh);
  const porCodigo = {};
  tabla.filas.forEach(f => porCodigo[f.CODIGO] = f);

  let nuevos = 0, total = 0;
  const vistos = {}, avisos = [];
  const mesCfg = config().mes;
  lotes.forEach(l => {
    const r = leerRegistro(l.texto);
    if (r.mes && r.mes !== mesCfg) avisos.push(`«${l.origen}» es de ${r.mes} y el Panel está en ${mesCfg}.`);
    if (!r.alumnos.length) avisos.push(`No encontré alumnos en «${l.origen}».`);
    r.alumnos.forEach(a => {
      total++; vistos[a.codigo] = true;
      const f = porCodigo[a.codigo];
      if (f) {
        escribir(sh, tabla, f._fila, { "N LISTA": a.n, NOTA: f.NOTA === "Ya no figura en la lista" ? "" : f.NOTA });
      } else {
        sh.appendRow(filaDesde(tabla.cab, { CODIGO: a.codigo, "APELLIDOS Y NOMBRES": a.nombre, "N LISTA": a.n,
                                            ESTADO: "Pendiente", ORIGEN: l.origen }));
        porCodigo[a.codigo] = { _fila: sh.getLastRow() }; nuevos++;
      }
    });
  });

  // Quien vino de un PDF y ya no aparece en ninguno
  if (lotes.every(l => l.origen.indexOf("PDF") === 0)) {
    tabla.filas.forEach(f => {
      if (String(f.ORIGEN).indexOf("PDF") === 0 && !vistos[f.CODIGO])
        escribir(sh, tabla, f._fila, { NOTA: "Ya no figura en la lista" });
    });
  }
  ordenarAlumnos();
  actualizarLaboratorio();
  invalidarCache();
  aviso(`Leídos ${total} alumnos · ${nuevos} nuevos.` + (avisos.length ? "\n\n⚠ " + avisos.join("\n⚠ ") : "") +
        "\n\nAhora asigna GRUPO (y PC) en la pestaña Alumnos cuando los conozcas.");
}

function ordenarAlumnos() {
  const sh = hoja(HOJA.alumnos);
  SpreadsheetApp.flush();   // asegura que las filas recién agregadas entren al orden
  if (sh.getLastRow() > 2)
    sh.getRange(2, 1, sh.getLastRow() - 1, sh.getLastColumn()).sort({ column: colDe(sh, "APELLIDOS Y NOMBRES"), ascending: true });
}

/* ======================= GRUPOS, PCs Y LABORATORIO ======================= */

/** Al editar Alumnos: asignar grupo activa al alumno y renumera; cambios de PC refrescan el mapa. */
function onEdit(e) {
  const sh = e.range.getSheet();
  const MEM = { Alumnos: "alumnos", Clases: "clases", Enlaces: "enlaces", Entregas: "entregas", Quiz: "quiz", Resultados: "res",
                Tareas: "tareas", EnviosPDF: "envios" };
  if (MEM[sh.getName()]) { try { invalidarCache([MEM[sh.getName()]]); } catch (_) {} }   // la web ve el cambio al instante
  if (sh.getName() !== HOJA.alumnos || e.range.getRow() < 2) return;
  const cGrupo = colDe(sh, "GRUPO"), cPC = colDe(sh, "PC"), cEstado = colDe(sh, "ESTADO");
  const c = e.range.getColumn();
  if (c <= cGrupo && cGrupo <= e.range.getLastColumn()) {
    const unaCelda = e.range.getNumRows() === 1 && e.range.getNumColumns() === 1;
    for (let r = e.range.getRow(); r <= e.range.getLastRow(); r++) {
      const grupo = sh.getRange(r, cGrupo).getValue();
      const est = sh.getRange(r, cEstado);
      if (grupo && est.getValue() !== "Retirado") est.setValue("Activo");    // si le das grupo, asistió
      // Cambió de grupo (o lo quitaste): pierde su número y se renumera en el grupo nuevo
      const cambio = unaCelda ? String(e.oldValue || "") !== String(e.value || "") : !grupo;
      if (cambio) sh.getRange(r, colDe(sh, "N")).clearContent();
    }
    numerarGrupos();
  }
  if ([cGrupo, cPC, cEstado].some(x => e.range.getColumn() <= x && x <= e.range.getLastColumn())) actualizarLaboratorio();
  try { invalidarCache(["alumnos"]); } catch (_) {}      // número de orden / PC recién calculados
}

/** Menú: selecciona alumnos (cualquier celda de sus filas, puedes usar Ctrl o Shift para varias) y asígnales un grupo de una vez.
 *  Quedan Activos, reciben su número dentro del grupo y el Laboratorio se actualiza. Vacío = quitar el grupo. */
function asignarGrupoSeleccion() {
  const ui = SpreadsheetApp.getUi(), ss = SpreadsheetApp.getActive(), sh = ss.getActiveSheet();
  if (sh.getName() !== HOJA.alumnos) return aviso("Primero ve a la pestaña Alumnos y selecciona las filas de los alumnos.");
  const filas = [];
  (ss.getActiveRangeList() ? ss.getActiveRangeList().getRanges() : [sh.getActiveRange()]).forEach(r => {
    for (let f = r.getRow(); f <= r.getLastRow(); f++) if (f >= 2 && f <= sh.getLastRow() && filas.indexOf(f) < 0) filas.push(f);
  });
  if (!filas.length) return aviso("Selecciona una o varias filas de alumnos (desde la fila 2).");

  const grupos = config().grupos;
  const resp = ui.prompt("Asignar grupo", `${filas.length} alumno(s) seleccionado(s).\n\nEscribe el grupo (${grupos.join(", ")}).\nDéjalo vacío para QUITAR el grupo.`, ui.ButtonSet.OK_CANCEL);
  if (resp.getSelectedButton() !== ui.Button.OK) return;
  const t = resp.getResponseText().trim().toUpperCase();
  const g = grupos.find(x => x.toUpperCase() === t || x.toUpperCase() === "G" + t) || "";
  if (t && !g) return aviso(`«${t}» no es un grupo. Grupos válidos: ${grupos.join(", ")} (se cambian en Config → GRUPOS).`);

  const cG = colDe(sh, "GRUPO"), cE = colDe(sh, "ESTADO"), cN = colDe(sh, "N");
  let cambiados = 0;
  filas.forEach(f => {
    if (String(sh.getRange(f, cG).getValue()) === g) return;                 // ya estaba en ese grupo: conserva su número
    sh.getRange(f, cG).setValue(g);
    sh.getRange(f, cN).clearContent();                                       // se renumera dentro del grupo nuevo
    const est = sh.getRange(f, cE).getValue();
    if (g && est !== "Retirado") sh.getRange(f, cE).setValue("Activo");          // si le das grupo, asistió
    if (!g && est === "Activo") sh.getRange(f, cE).setValue("Pendiente");
    cambiados++;
  });
  numerarGrupos();
  actualizarLaboratorio();
  invalidarCache(["alumnos"]);
  aviso(g ? `${cambiados} alumno(s) pasaron a ${g} (Activos y numerados).` + (filas.length > cambiados ? `\n${filas.length - cambiados} ya estaban en ${g}.` : "")
          : `Se quitó el grupo a ${cambiados} alumno(s) (vuelven a Pendiente).`);
}

/** Da número de orden dentro de cada grupo (1, 2, 3…) a los activos que aún no tienen. Nunca cambia uno ya dado. */
function numerarGrupos() {
  const sh = hoja(HOJA.alumnos);
  const tabla = leerTabla(sh);
  const max = {};
  tabla.filas.forEach(f => { if (f.GRUPO && f.N) max[f.GRUPO] = Math.max(max[f.GRUPO] || 0, Number(f.N)); });
  tabla.filas.filter(f => f.GRUPO && !f.N && f.ESTADO === "Activo")
    .sort((a, b) => String(a["APELLIDOS Y NOMBRES"]).localeCompare(String(b["APELLIDOS Y NOMBRES"])))
    .forEach(f => { max[f.GRUPO] = (max[f.GRUPO] || 0) + 1; escribir(sh, tabla, f._fila, { N: max[f.GRUPO] }); });
}

const numPC = v => { const m = /\d+/.exec(String(v || "")); return m ? Number(m[0]) : null; };

function actualizarLaboratorio() {
  const cfg = config();
  const sh = hoja(HOJA.alumnos);
  const tabla = leerTabla(sh);
  const mapa = {};   // grupo -> pc -> [nombres]
  const activos = tabla.filas.filter(f => f.GRUPO && numPC(f.PC) && f.ESTADO === "Activo");
  activos.forEach(f => {
    const g = mapa[f.GRUPO] = mapa[f.GRUPO] || {};
    (g[numPC(f.PC)] = g[numPC(f.PC)] || []).push(f["APELLIDOS Y NOMBRES"]);
  });

  // Columna COMPARTE CON + color
  const cComp = colDe(sh, "COMPARTE CON");
  tabla.filas.forEach(f => {
    const lista = (f.GRUPO && numPC(f.PC) && f.ESTADO === "Activo") ? mapa[f.GRUPO][numPC(f.PC)] : [];
    const otros = (lista || []).filter(n => n !== f["APELLIDOS Y NOMBRES"]);
    sh.getRange(f._fila, cComp).setValue(otros.join(" + "));
    sh.getRange(f._fila, 1, 1, tabla.cab.length).setBackground(otros.length ? "#fef3c7" : null);
  });

  // Mapa del laboratorio
  const lab = hoja(HOJA.lab);
  lab.clear();
  const grupos = cfg.grupos;
  const usadas = activos.map(f => numPC(f.PC));
  const total = Math.max(Number(cfg.pcs) || 0, usadas.length ? Math.max.apply(null, usadas) : 0);
  const filas = [["PC"].concat(grupos)];
  const fondos = [Array(grupos.length + 1).fill(null)];
  for (let p = 1; p <= total; p++) {
    const fila = ["PC " + String(p).padStart(2, "0")], fondo = [null];
    grupos.forEach(g => {
      const n = (mapa[g] && mapa[g][p]) || [];
      fila.push(n.length ? (n.length > 1 ? "⚠ " : "") + n.join(" + ") : "— libre");
      fondo.push(n.length > 1 ? "#fde68a" : n.length ? null : "#f3f4f6");
    });
    filas.push(fila); fondos.push(fondo);
  }
  lab.getRange(1, 1, filas.length, filas[0].length).setValues(filas).setBackgrounds(fondos);
  estiloCabecera(lab, filas[0].length);
  grupos.forEach((g, i) => lab.setColumnWidth(i + 2, 360));
}

/* ======================= CLASES ======================= */

function nuevaClase() {
  const ui = SpreadsheetApp.getUi();
  const r1 = ui.prompt("Nueva clase o EC",
    "Escribe:\n  u1 4      → clase 4 de la unidad 1\n  u1 ec2    → evaluación continua 2 de la unidad 1\n\n" +
    "Clases: 1, 2, 4, 5, 7, 8 · EC: 1, 2, 3 (van en el lugar de la 3, 6 y 9)\n" +
    "También puedes crear una clase normal 3, 6 o 9 (te pedirá confirmar).", ui.ButtonSet.OK_CANCEL);
  if (r1.getSelectedButton() !== ui.Button.OK) return;
  const t = r1.getResponseText().toLowerCase().replace(/\s+/g, "");
  let m, info;
  if ((m = /^u(\d)c?(\d{1,2})$/.exec(t))) info = { tipo: "Clase", unidad: Number(m[1]), n: Number(m[2]) };
  else if ((m = /^u(\d)ec(\d)$/.exec(t))) info = { tipo: "EC", unidad: Number(m[1]), n: Number(m[2]) };
  else if ((m = /^ec(\d)u(\d)$/.exec(t))) info = { tipo: "EC", unidad: Number(m[2]), n: Number(m[1]) };
  else return aviso("No entendí «" + r1.getResponseText() + "». Ejemplos: u1 4  ·  u1 ec2");
  if (info.tipo === "Clase" && (info.n < 1 || info.n > 9)) return aviso("Las clases van de la 1 a la 9.");
  // 3, 6 y 9 suelen ser EC, pero se permite una clase normal en ese lugar (p. ej. u1 6) si se confirma.
  if (info.tipo === "Clase" && info.n % 3 === 0 &&
      ui.alert("¿Clase normal en el lugar de una EC?",
        `La «clase ${info.n}» suele ser la EC${info.n / 3}.\n\n` +
        `Sí → crear la clase normal u${info.unidad}c${info.n} (aparece junto a la EC${info.n / 3}, antes que ella).\n` +
        `No → cancelar (para la evaluación escribe: u${info.unidad} ec${info.n / 3}).`, ui.ButtonSet.YES_NO) !== ui.Button.YES) return;
  if (info.tipo === "EC" && (info.n < 1 || info.n > 3)) return aviso("Las EC van de la 1 a la 3.");
  info.id = info.tipo === "EC" ? `ec${info.n}u${info.unidad}` : `u${info.unidad}c${info.n}`;

  const cl = hoja(HOJA.clases), tabla = leerTabla(cl);
  if (tabla.filas.some(f => f.ID === info.id)) return aviso(info.id + " ya existe en la pestaña Clases.");

  const r2 = ui.prompt("Tema", "Tema de " + info.id + " (puedes dejarlo vacío):", ui.ButtonSet.OK_CANCEL);
  if (r2.getSelectedButton() !== ui.Button.OK) return;
  info.tema = r2.getResponseText().trim();

  const r3 = ui.prompt("Semilla",
    "¿Creo una semilla vacía para editar?\n  doc · hoja · presentacion\nDéjalo vacío si vas a subir/copiar tu propio archivo " +
    "(llámalo «SEMILLA …» o «profesor»).", ui.ButtonSet.OK_CANCEL);
  if (r3.getSelectedButton() !== ui.Button.OK) return;

  const mes = carpetaMes();
  const carpeta = subcarpeta(subcarpeta(mes, "U" + info.unidad), (info.tipo === "EC" ? "EC" : "C") + info.n + (info.tema ? " - " + info.tema : ""));
  subcarpeta(carpeta, "ALUMNOS");

  const tipoSemilla = r3.getResponseText().trim().toLowerCase();
  const nombreSemilla = "SEMILLA - profesor - " + info.id + (info.tema ? " - " + info.tema : "");
  let semilla = null;
  if (/^doc/.test(tipoSemilla)) semilla = DocumentApp.create(nombreSemilla).getId();
  else if (/^hoja|^sheet|^excel/.test(tipoSemilla)) semilla = SpreadsheetApp.create(nombreSemilla).getId();
  else if (/^pres|^diap|^slide/.test(tipoSemilla)) semilla = SlidesApp.create(nombreSemilla).getId();
  if (semilla) DriveApp.getFileById(semilla).moveTo(carpeta);

  cl.appendRow(filaDesde(tabla.cab, {
    ID: info.id, TIPO: info.tipo, UNIDAD: info.unidad, N: info.n, TEMA: info.tema,
    CARPETA: `=HYPERLINK("${carpeta.getUrl()}","abrir carpeta")`, PUBLICADA: false, COPIAS: 0
  }));
  cl.getRange(cl.getLastRow(), colDe(cl, "PUBLICADA")).insertCheckboxes();
  invalidarCache(["clases"]);
  aviso(`Creada ${info.id}.\n\n` + (semilla ? "Edita la semilla en su carpeta" : "Pon tu archivo semilla en su carpeta") +
        " y luego usa Aula → Generar copias.");
}

/** Todas las semillas de la carpeta: archivos cuyo nombre empieza con «SEMILLA» o «profesor» (puede haber varias: un Doc y un Sheet…). */
function semillasDe(carpeta) {
  const out = [], it = carpeta.getFiles();
  while (it.hasNext()) {
    const f = it.next(), n = f.getName().toLowerCase();
    if (n.indexOf("semilla") === 0 || n.indexOf("profesor") === 0) out.push(f);
  }
  return out.sort((a, b) => a.getName().localeCompare(b.getName()));
}

/** Nombre que verá el alumno: «SEMILLA - Práctica Excel» → «Práctica Excel». Sin texto extra → el tipo de archivo. */
function etiquetaSemilla(f, idClase) {
  let t = f.getName().replace(/\.[a-z0-9]{2,5}$/i, "")
    .replace(/^(semilla|profesor)\b[\s\-–_:]*/i, "").replace(/^(profesor)\b[\s\-–_:]*/i, "");
  if (idClase) t = t.replace(new RegExp("^" + idClase + "\\b[\\s\\-–_:]*", "i"), "");
  t = t.trim();
  const tipo = tipoDeMime(f.getMimeType());
  return t || ({ documento: "Documento", hoja: "Hoja de cálculo", presentacion: "Presentación" })[tipo] || "Mi documento";
}

function carpetaDeClase(fila) {
  const m = /HYPERLINK\("[^"]*\/folders\/([\w-]+)/.exec(fila._formulas.CARPETA || "");
  return m ? DriveApp.getFolderById(m[1]) : null;
}

/* ======================= COMPARTIR (sin copias) =======================
   Para material que todos ven igual (sílabo, PDF, PPT…): un solo archivo, solo lectura, nada de copias.
   · Si el archivo YA está en la carpeta de la clase: se le quita «SEMILLA»/«profesor»/«_» del nombre
     (así Generar copias lo ignora) y sale en «Material de clase».
   · Si está en otro lado (BIBLIOTECA, Mi unidad…): no se mueve; se agrega a la pestaña Enlaces de esa clase
     (sirve para reusar el mismo sílabo cada mes y para mostrarlo solo a un grupo). */

const TIPO_ENLACE_MIME = { documento: "documento", hoja: "hoja", presentacion: "presentacion", encuesta: "encuesta",
                           video: "video", pdf: "documento" };

function compartirArchivo() {
  const ui = SpreadsheetApp.getUi();
  const r1 = ui.prompt("Compartir archivo (sin copias)",
    "Pega el enlace del archivo de Drive (Compartir → Copiar enlace).\n" +
    "Todos los alumnos lo verán en modo solo lectura; no se crea una copia por alumno.", ui.ButtonSet.OK_CANCEL);
  if (r1.getSelectedButton() !== ui.Button.OK) return;
  const m = /\/d\/([\w-]{20,})|[?&]id=([\w-]{20,})|^([\w-]{20,})$/.exec(r1.getResponseText().trim());
  if (!m || /\/folders\//.test(r1.getResponseText())) return aviso("Eso no parece el enlace de un archivo de Drive (una carpeta no sirve).");
  let f;
  try { f = DriveApp.getFileById(m[1] || m[2] || m[3]); } catch (_) { return aviso("No pude abrir ese archivo. ¿Es tuyo o tienes acceso de edición?"); }

  const tC = leerTabla(hoja(HOJA.clases), ["CARPETA"]);
  const ids = tC.filas.filter(c => c.ID).map(c => c.ID);
  const grupos = config().grupos;
  const r2 = ui.prompt("¿En qué clase?",
    `«${f.getName()}»\n\nEscribe la clase: ${ids.slice(0, 12).join(", ")}${ids.length > 12 ? "…" : ""}\n` +
    `Para que solo lo vea un grupo, agrega el grupo: u1c1 ${grupos[0] || "G1"}`, ui.ButtonSet.OK_CANCEL);
  if (r2.getSelectedButton() !== ui.Button.OK) return;
  const partes = r2.getResponseText().trim().split(/\s+/);
  const clase = tC.filas.find(c => c.ID && normId(c.ID) === normId(partes[0]));
  if (!clase) return aviso(`No existe la clase «${partes[0] || ""}» en la pestaña Clases.`);
  let para = "Todos";
  if (partes[1]) {
    const t = partes[1].toUpperCase();
    para = grupos.find(x => x.toUpperCase() === t || x.toUpperCase() === "G" + t);
    if (!para) return aviso(`«${partes[1]}» no es un grupo. Grupos válidos: ${grupos.join(", ")}.`);
  }

  f.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  const carpeta = carpetaDeClase(clase);
  let dentro = false;
  if (carpeta) { const it = f.getParents(); while (it.hasNext()) if (it.next().getId() === carpeta.getId()) dentro = true; }
  const titulo = f.getName().replace(/^(semilla|profesor)\b[\s\-–_:]*/i, "").replace(/^(profesor)\b[\s\-–_:]*/i, "").replace(/^_+\s*/, "").trim() || f.getName();
  let hecho;

  if (dentro && para === "Todos") {
    if (titulo !== f.getName()) f.setName(titulo);          // sin «SEMILLA»: Generar copias ya no lo duplica
    hecho = `Listo: «${titulo}» sale en «Material de clase» de ${clase.ID} (solo lectura, sin copias).`;
  } else {
    if (dentro) f.setName("_" + titulo);                    // «_» = la carpeta no lo muestra a todos; lo muestra el enlace de su grupo
    const shE = hoja(HOJA.enlaces), tE = leerTabla(shE);
    const url = f.getUrl();
    if (tE.filas.some(e => normId(e.CLASE) === normId(clase.ID) && String(e.URL) === url && (e.PARA || "Todos") === para))
      return aviso(`«${titulo}» ya estaba compartido en ${clase.ID}` + (para !== "Todos" ? ` para ${para}` : "") + ".");
    const orden = tE.filas.filter(e => normId(e.CLASE) === normId(clase.ID)).reduce((mx, e) => Math.max(mx, Number(e.ORDEN) || 0), 0) + 1;
    shE.appendRow(filaDesde(tE.cab, { CLASE: clase.ID, ORDEN: orden, TIPO: TIPO_ENLACE_MIME[tipoDeMime(f.getMimeType())] || "enlace",
                                      TITULO: titulo, URL: url, PARA: para }));
    hecho = `Listo: «${titulo}» sale en «Enlaces» de ${clase.ID}` + (para !== "Todos" ? `, solo para ${para}` : "") +
            " (solo lectura, sin copias). El archivo no se movió.";
  }

  // ¿Ya se habían generado copias de este archivo como semilla?
  const copias = leerTabla(hoja(HOJA.entregas)).filas.filter(e => String(e.SEMILLA) === f.getId()).length;
  if (copias) hecho += `\n\n⚠ Antes se hicieron ${copias} copia(s) de este archivo para los alumnos. Si no las quieres, ` +
                       "bórralas de la carpeta ALUMNOS y usa Aula → Limpiar copias borradas.";
  if (clase.PUBLICADA !== true) hecho += `\n\n${clase.ID} aún no está PUBLICADA: los alumnos lo verán cuando la marques.`;

  refrescarMemoria();
  if (PropertiesService.getScriptProperties().getProperty("GITHUB_TOKEN")) {
    try { anotarPublicacion(publicarWebNucleo(false)); } catch (e) { hecho += "\n\n(No se pudo actualizar la Web rápida: " + e.message + ")"; }
  }
  aviso(hecho);
}

/* ======================= COPIAS ======================= */

/** Crea las copias que falten (una por semilla y alumno activo). soloPublicadas: usado por el copiado automático.
 *  No muestra ventanas (lo usa también el activador); devuelve un resumen. */
function generarCopiasNucleo(soloPublicadas) {
  const inicio = Date.now();
  numerarGrupos();
  const alumnos = leerTabla(hoja(HOJA.alumnos)).filas
    .filter(f => f.ESTADO === "Activo" && f.GRUPO && f.N)
    .sort((a, b) => (a.GRUPO + String(a.N).padStart(3, "0")).localeCompare(b.GRUPO + String(b.N).padStart(3, "0")));
  const r = { creadas: 0, cortado: false, sinSemilla: [], resumen: [], sinAlumnos: !alumnos.length };
  if (!alumnos.length) return r;

  const shE = hoja(HOJA.entregas);
  asegurarCabecera(shE, CABECERAS.Entregas);
  const tE = leerTabla(shE);
  const hechas = {};   // clase|código|semilla  (filas antiguas sin SEMILLA cuentan como la única semilla)
  const porNombre = {};   // clase|nombre|semilla: segundo seguro, por si un código se leyera distinto
  tE.filas.forEach(f => {
    hechas[f.CLASE + "|" + f.CODIGO + "|" + (f.SEMILLA || "*")] = true;
    porNombre[f.CLASE + "|" + f.ALUMNO + "|" + (f.SEMILLA || "*")] = true;
  });
  const yaTiene = (clase, a, sem, unica) => {
    const cod = a.CODIGO, nom = a["APELLIDOS Y NOMBRES"];
    return hechas[clase + "|" + cod + "|" + sem] || (unica && hechas[clase + "|" + cod + "|*"]) ||
           porNombre[clase + "|" + nom + "|" + sem] || (unica && porNombre[clase + "|" + nom + "|*"]);
  };

  const shC = hoja(HOJA.clases), tC = leerTabla(shC, ["CARPETA"]);
  for (const clase of tC.filas) {
    if (soloPublicadas && clase.PUBLICADA !== true) continue;
    const carpeta = carpetaDeClase(clase);
    if (!carpeta) { r.sinSemilla.push(clase.ID + " (sin carpeta)"); continue; }
    const semillas = semillasDe(carpeta);
    if (!semillas.length) { r.sinSemilla.push(clase.ID); continue; }
    const destino = subcarpeta(carpeta, "ALUMNOS");
    let n = 0;
    for (const semilla of semillas) {
      const sid = semilla.getId(), titulo = etiquetaSemilla(semilla, clase.ID), tipo = tipoDeMime(semilla.getMimeType());
      for (const a of alumnos) {
        if (yaTiene(clase.ID, a, sid, semillas.length === 1)) continue;
        if (Date.now() - inicio > LIMITE_MS) { r.cortado = true; break; }
        const nombre = `${a.GRUPO}-${String(a.N).padStart(2, "0")} - ${a["APELLIDOS Y NOMBRES"]} - ${clase.ID}` + (semillas.length > 1 ? " - " + titulo : "");
        const copia = semilla.makeCopy(nombre, destino);
        copia.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.EDIT);
        shE.appendRow(filaDesde(tE.cab, { CLASE: clase.ID, CODIGO: a.CODIGO, GRUPO: a.GRUPO, N: a.N,
          ALUMNO: a["APELLIDOS Y NOMBRES"], ENLACE: copia.getUrl(), ARCHIVO_ID: copia.getId(), CREADO: new Date(),
          SEMILLA: sid, TITULO: titulo, TIPO: tipo }));
        hechas[clase.ID + "|" + a.CODIGO + "|" + sid] = true; porNombre[clase.ID + "|" + a["APELLIDOS Y NOMBRES"] + "|" + sid] = true;
        n++; r.creadas++;
      }
      if (r.cortado) break;
    }
    if (n) r.resumen.push(`${clase.ID}: ${n}`);
    if (r.cortado) break;
  }
  if (r.creadas) contarCopias();
  invalidarCache();
  return r;
}

function generarCopias() {
  const lock = LockService.getDocumentLock();   // candado propio de las tareas de fondo: no bloquea quizzes ni notas
  if (!lock.tryLock(30000)) return aviso("Ya se están generando copias (quizá el copiado automático). Intenta en un minuto.");
  let r;
  try { r = generarCopiasNucleo(false); } finally { lock.releaseLock(); }
  if (r.sinAlumnos) return aviso("No hay alumnos Activos con GRUPO asignado.");
  aviso(`Copias creadas: ${r.creadas}` + (r.resumen.length ? "\n" + r.resumen.join(" · ") : "") +
        (r.sinSemilla.length ? "\n\nSin semilla (no se copiaron): " + r.sinSemilla.join(", ") : "") +
        (r.cortado ? "\n\n⏱ Se alcanzó el tiempo máximo. Vuelve a pulsar «Generar copias» para continuar." : ""));
}

/** Lo ejecuta el activador cada 15 min: copias que falten, SOLO en clases PUBLICADAS
 *  (así no se copian semillas que aún estás preparando). Deja el resultado en Config → AUTO_COPIAS. */
function copiasAutomaticas() {
  const lock = LockService.getDocumentLock();   // candado propio de las tareas de fondo: no bloquea quizzes ni notas
  if (!lock.tryLock(5000)) return;
  try {
    const r = generarCopiasNucleo(true);
    const hora = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "dd/MM HH:mm");
    fijarConfig("AUTO_COPIAS", `${hora} · ${r.creadas} copia(s)` + (r.resumen.length ? " (" + r.resumen.join(", ") + ")" : "") + (r.cortado ? " · continúa en la próxima vuelta" : ""),
                "Último copiado automático (cada 15 min, solo clases PUBLICADAS)");
  } finally { lock.releaseLock(); }
}

function alternarCopiasAuto() {
  const activos = ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === "copiasAutomaticas");
  if (activos.length) {
    activos.forEach(t => ScriptApp.deleteTrigger(t));
    fijarConfig("AUTO_COPIAS", "desactivado", "Último copiado automático (cada 15 min, solo clases PUBLICADAS)");
    return aviso("Copiado automático DESACTIVADO. Las copias solo se crean con Aula → Generar copias.");
  }
  ScriptApp.newTrigger("copiasAutomaticas").timeBased().everyMinutes(15).create();
  fijarConfig("AUTO_COPIAS", "activado, esperando la primera vuelta", "Último copiado automático (cada 15 min, solo clases PUBLICADAS)");
  aviso("Copiado automático ACTIVADO.\n\nCada 15 minutos se crean solas las copias que falten en las clases PUBLICADAS " +
        "(semillas nuevas o alumnos que activaste). Lo último que hizo queda en Config → AUTO_COPIAS.\n\n" +
        "Las clases sin publicar no se tocan: prepara la semilla tranquilo y publícala cuando esté lista.");
}

/** Recalcula la columna COPIAS de la pestaña Clases. */
function contarCopias() {
  const shC = hoja(HOJA.clases), tC = leerTabla(shC), conteo = {};
  leerTabla(hoja(HOJA.entregas)).filas.forEach(f => conteo[f.CLASE] = (conteo[f.CLASE] || 0) + 1);
  tC.filas.forEach(c => escribir(shC, tC, c._fila, { COPIAS: conteo[c.ID] || 0 }));
}

/** Quita de Entregas las filas cuyo archivo está en la papelera o ya no existe (la web deja de mostrarlos). */
function limpiarCopias() {
  const sh = hoja(HOJA.entregas), t = leerTabla(sh);
  const borrar = t.filas.filter(f => {
    if (!f.ARCHIVO_ID) return !f.ENLACE;
    try { return DriveApp.getFileById(String(f.ARCHIVO_ID)).isTrashed(); }
    catch (_) { return true; }                      // no existe o no hay acceso
  }).map(f => f._fila).sort((a, b) => b - a);
  borrar.forEach(n => sh.deleteRow(n));
  contarCopias();
  invalidarCache();
  aviso(borrar.length ? `Se quitaron ${borrar.length} copia(s) borradas de Entregas.` : "No hay copias borradas: todo está en orden.");
}

/** Menú: deja todos los códigos como texto (2,03E+261 → 2026E0258) en todas las pestañas y manda a la papelera
 *  las copias repetidas (mismo alumno, clase y semilla: se queda la primera). Pregunta antes de tocar nada. */
function repararCodigos() {
  const ui = SpreadsheetApp.getUi();
  const lock = LockService.getDocumentLock();     // que el copiado automático no corra a la vez
  if (!lock.tryLock(30000)) return aviso("Se están generando copias en este momento. Intenta en un minuto.");
  try {
    // 1) Alumnos: el código de cada uno (columna como texto)
    const shA = hoja(HOJA.alumnos);
    codigoComoTexto(shA);
    const tA = leerTabla(shA), cA = colDe(shA, "CODIGO");
    const crudos = tA.filas.length ? shA.getRange(2, cA, shA.getLastRow() - 1, 1).getValues() : [];
    const fixAlumnos = tA.filas.filter(f => f.CODIGO && crudos[f._fila - 2][0] !== f.CODIGO);
    const validos = {}, codDeNombre = {};
    tA.filas.forEach(f => { if (f.CODIGO) { validos[f.CODIGO] = true; codDeNombre[f["APELLIDOS Y NOMBRES"]] = f.CODIGO; } });

    // 2) Las demás pestañas con CODIGO: corregir por el nombre del alumno
    const planes = [], sinReconocer = [];
    let fixOtros = 0;
    ["Entregas", "Resultados", "EnviosPDF", "EnviosDoc", "Evaluaciones"].forEach(nombre => {
      const sh = SpreadsheetApp.getActive().getSheetByName(nombre);
      if (!sh || sh.getLastRow() < 2) return;
      codigoComoTexto(sh);
      const t = leerTabla(sh), j = t.cab.indexOf("CODIGO");
      if (j < 0) return;
      const crudo = sh.getRange(2, j + 1, sh.getLastRow() - 1, 1).getValues();
      const cambios = [];
      t.filas.forEach(f => {
        let cod = f.CODIGO;
        if (!validos[cod] && codDeNombre[f.ALUMNO]) cod = codDeNombre[f.ALUMNO];
        if (!validos[cod]) { if (f.CODIGO) sinReconocer.push(`${nombre} fila ${f._fila}: ${f.CODIGO} ${f.ALUMNO || ""}`); return; }
        f._cod = cod;
        if (crudo[f._fila - 2][0] !== cod) cambios.push(f);
      });
      // Entregas: misma clase + alumno + semilla más de una vez → se queda la primera
      const repetidas = [];
      if (nombre === HOJA.entregas) {
        const vistas = {};
        t.filas.filter(f => f._cod).forEach(f => {
          const k = f.CLASE + "|" + f._cod + "|" + (f.SEMILLA || "*");
          if (vistas[k]) repetidas.push(f); else vistas[k] = true;
        });
      }
      const fixes = cambios.filter(f => repetidas.indexOf(f) < 0);
      fixOtros += fixes.length;
      planes.push({ sh, t, j, fixes, repetidas });
    });

    const rep = planes.reduce((n, p) => n.concat(p.repetidas), []);
    if (!fixAlumnos.length && !fixOtros && !rep.length)
      return aviso("Todo en orden: los códigos ya están como texto y no hay copias repetidas." +
                   (sinReconocer.length ? "\n\n⚠ Sin alumno reconocible (no se tocaron):\n" + sinReconocer.slice(0, 15).join("\n") : ""));

    const quienes = {};
    rep.forEach(f => quienes[f.ALUMNO] = (quienes[f.ALUMNO] || 0) + 1);
    const resumen = `Códigos a corregir: ${fixAlumnos.length} en Alumnos · ${fixOtros} en otras pestañas.\n` +
      `Copias repetidas a mandar a la papelera: ${rep.length}` +
      (rep.length ? "\n" + Object.keys(quienes).map(n => `  · ${n}: ${quienes[n]}`).join("\n") : "") +
      "\n\nDe cada alumno se queda su PRIMERA copia (la que creó «Generar copias» al inicio).\n¿Continúo?";
    if (ui.alert("Reparar códigos y copias repetidas", resumen, ui.ButtonSet.YES_NO) !== ui.Button.YES) return;

    fixAlumnos.forEach(f => shA.getRange(f._fila, cA).setValue(f.CODIGO));
    let enPapelera = 0;
    planes.forEach(p => {
      p.fixes.forEach(f => p.sh.getRange(f._fila, p.j + 1).setValue(f._cod));
      p.repetidas.forEach(f => {
        if (f.ARCHIVO_ID) try { DriveApp.getFileById(String(f.ARCHIVO_ID)).setTrashed(true); enPapelera++; } catch (_) {}
      });
      p.repetidas.map(f => f._fila).sort((a, b) => b - a).forEach(n => p.sh.deleteRow(n));
    });
    contarCopias();
    invalidarCache();
    aviso(`Listo. Códigos corregidos: ${fixAlumnos.length + fixOtros}. Copias repetidas quitadas: ${rep.length} (${enPapelera} a la papelera de Drive).` +
          (sinReconocer.length ? "\n\n⚠ Sin alumno reconocible (no se tocaron):\n" + sinReconocer.slice(0, 15).join("\n") : ""));
  } finally { lock.releaseLock(); }
}

/** Borra la memoria del Panel (datos y listas de archivos de Drive). */
function refrescarMemoria() {
  invalidarCache();
  const ids = leerTabla(hoja(HOJA.clases)).filas.filter(f => f.ID).map(f => "mat_" + normId(f.ID));
  if (ids.length) CacheService.getScriptCache().removeAll(ids);
}

/** Menú: lo nuevo se ve al instante. Si la Web rápida está conectada, también sube los datos públicos. */
function refrescarWeb() {
  refrescarMemoria();
  if (!PropertiesService.getScriptProperties().getProperty("GITHUB_TOKEN")) return aviso("Listo: la web ya muestra lo último del Panel y de las carpetas de Drive.");
  try { anotarPublicacion(publicarWebNucleo(false)); aviso("Listo: la web ya muestra lo último del Panel y de Drive (la carga instantánea se actualiza en 1 minuto aprox.)."); }
  catch (e) { aviso("La memoria se borró, pero no se pudo actualizar la Web rápida:\n" + e.message); }
}

/* ======================= WEB RÁPIDA (datos públicos en GitHub) =======================
   La web muestra al instante lo que NO es privado, leyendo conexion/datos.json como un archivo más
   (igual que un sistema local), y luego completa lo personal (mi documento, mis notas) con el Panel.

   datos.json lo escribe este Panel en el repositorio de GitHub (Config → GITHUB_REPO) y Vercel lo publica.
   Solo lleva: clases PUBLICADAS (tema, unidad), sus enlaces, los archivos de sus carpetas de Drive y los
   títulos de los quizzes visibles. NUNCA alumnos, códigos, copias, notas ni preguntas.

   · Aula → Web rápida (activar / desactivar): pide el token la primera vez y revisa cada 10 min (de 6:00 a 23:00).
     Solo sube algo si cambió (si no hay cambios no hace commit ni redeploy).
   · Aula → Publicar en la web ahora: lo sube en el momento.
   El token se guarda en Propiedades del script (no en la hoja). Usa un token "fine-grained" con permiso
   Contents: Read and write SOLO para los repositorios de la web. */

const PUB_RUTA = "conexion/datos.json";
const PUB_DESC = "Web rápida: última publicación de datos públicos en GitHub";

function datosPublicos() {
  const clases = clasesTodas().filter(c => c.publicada);
  const ids = clases.map(c => c.id);
  const conCopias = {};
  datos("entregas", () => leerTabla(hoja(HOJA.entregas)).filas).forEach(f => { if (f.ENLACE) conCopias[normId(f.CLASE)] = true; });
  const enlaces = {}, materiales = {};
  datos("enlaces", () => leerTabla(hoja(HOJA.enlaces)).filas)
    .filter(f => f.URL && ids.indexOf(normId(f.CLASE)) >= 0)
    .sort((a, b) => (Number(a.ORDEN) || 99) - (Number(b.ORDEN) || 99))
    .forEach(f => (enlaces[normId(f.CLASE)] = enlaces[normId(f.CLASE)] || [])
      .push({ titulo: f.TITULO || f.URL, url: f.URL, tipo: f.TIPO || "enlace", para: f.PARA || "Todos" }));
  clases.forEach(c => { const m = materialesDe(c); if (m.length) materiales[c.id] = m; });
  return {
    v: 1,
    clases: clases.map(c => Object.assign(clasePublica(c), { conCopias: !!conCopias[c.id] })),
    enlaces, materiales,
    quizzes: quizzesTodos().filter(q => !q.oculto).map(q => ({ id: q.id, titulo: q.titulo, clase: q.clase, abierto: q.abierto,
      repetir: q.repetir, npreg: q.npreg }))
  };
}

const huella = texto => Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, texto, Utilities.Charset.UTF_8));

/** Sube datos.json si cambió. Devuelve un texto con lo que pasó. forzar = subir aunque sea igual. */
function publicarWebNucleo(forzar) {
  const props = PropertiesService.getScriptProperties();
  const token = props.getProperty("GITHUB_TOKEN");
  const repo = String(valorConfig("GITHUB_REPO") || "").trim().replace(/^https?:\/\/github\.com\//, "").replace(/\.git$/, "").replace(/\/$/, "");
  if (!token) throw new Error("Falta conectar con GitHub (Aula → Web rápida).");
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error("Config → GITHUB_REPO debe ser usuario/repositorio, por ejemplo franco-felles/aula-virtual.");
  const contenido = datosPublicos();
  const cuerpo = JSON.stringify(contenido);
  const h = huella(repo + "|" + cuerpo);
  if (!forzar && props.getProperty("PUB_HUELLA") === h) return "sin cambios";

  const texto = JSON.stringify(Object.assign({ generado: new Date().toISOString() }, contenido), null, 1) + "\n";
  const url = `https://api.github.com/repos/${repo}/contents/${PUB_RUTA}`;
  const cab = { Authorization: "Bearer " + token, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" };
  const actual = UrlFetchApp.fetch(url, { headers: cab, muteHttpExceptions: true });
  let sha;
  if (actual.getResponseCode() === 200) sha = JSON.parse(actual.getContentText()).sha;
  else if (actual.getResponseCode() !== 404) throw new Error(errorGitHub(actual));
  const r = UrlFetchApp.fetch(url, { method: "put", headers: cab, contentType: "application/json", muteHttpExceptions: true,
    payload: JSON.stringify({ message: "Panel: actualizar datos públicos de la web", content: Utilities.base64Encode(texto, Utilities.Charset.UTF_8), sha }) });
  if (r.getResponseCode() !== 200 && r.getResponseCode() !== 201) throw new Error(errorGitHub(r));
  props.setProperty("PUB_HUELLA", h);
  return "publicado";
}
/** Deja datos.json como «apagada»: la web lo ignora y espera al Panel (así nunca muestra datos de otro grupo). */
function publicarApagada() {
  const props = PropertiesService.getScriptProperties();
  const token = props.getProperty("GITHUB_TOKEN");
  const repo = String(valorConfig("GITHUB_REPO") || "").trim().replace(/^https?:\/\/github\.com\//, "").replace(/\.git$/, "").replace(/\/$/, "");
  if (!token || !/^[\w.-]+\/[\w.-]+$/.test(repo)) return;
  const url = `https://api.github.com/repos/${repo}/contents/${PUB_RUTA}`;
  const cab = { Authorization: "Bearer " + token, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" };
  const actual = UrlFetchApp.fetch(url, { headers: cab, muteHttpExceptions: true });
  if (actual.getResponseCode() !== 200) return;
  const texto = JSON.stringify({ generado: new Date().toISOString(), v: 1, apagada: true, clases: [], enlaces: {}, materiales: {}, quizzes: [] }, null, 1) + "\n";
  UrlFetchApp.fetch(url, { method: "put", headers: cab, contentType: "application/json", muteHttpExceptions: true,
    payload: JSON.stringify({ message: "Panel: Web rápida desactivada", content: Utilities.base64Encode(texto, Utilities.Charset.UTF_8),
                              sha: JSON.parse(actual.getContentText()).sha }) });
  props.deleteProperty("PUB_HUELLA");
}
function errorGitHub(r) {
  const c = r.getResponseCode();
  if (c === 401) return "GitHub rechazó el token (vencido o mal copiado). Vuelve a conectarlo: Aula → Web rápida.";
  if (c === 403 || c === 404) return "El token no tiene permiso sobre ese repositorio. Revisa Config → GITHUB_REPO y que el token tenga Contents: Read and write.";
  return "GitHub respondió " + c + ": " + r.getContentText().slice(0, 200);
}
function anotarPublicacion(txt) {
  fijarConfig("WEB_PUBLICA", Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "dd/MM HH:mm") + " · " + txt, PUB_DESC);
}

/** Lo ejecuta el activador cada 10 min. De noche no hace nada (ahorra la cuota diaria de Apps Script). */
function publicarWebAuto() {
  const hora = Number(Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "H"));
  if (hora < 6 || hora >= 23) return;
  const lock = LockService.getDocumentLock();   // candado propio de las tareas de fondo: no bloquea quizzes ni notas
  if (!lock.tryLock(5000)) return;
  try {
    const r = publicarWebNucleo(false);
    if (r !== "sin cambios") anotarPublicacion(r);
  } catch (e) { anotarPublicacion("ERROR: " + e.message); }
  finally { lock.releaseLock(); }
}

/** Menú: subir ahora (borra antes la memoria, para tomar lo último de Drive). */
function publicarWebAhora() {
  try {
    refrescarMemoria();
    const r = publicarWebNucleo(true);
    anotarPublicacion(r);
    aviso("Listo: datos públicos subidos a GitHub. La web los muestra en 1 minuto aprox. (lo que tarda Vercel en publicar).");
  } catch (e) { aviso(e.message); }
}

/** Menú: activa o desactiva la revisión automática. La primera vez pide el token y el repositorio. */
function alternarWebRapida() {
  const ui = SpreadsheetApp.getUi();
  const activos = ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === "publicarWebAuto");
  if (activos.length) {
    const r = ui.alert("Web rápida", "Está ACTIVADA. ¿Desactivarla? (la web seguirá funcionando, solo que sin la carga instantánea)", ui.ButtonSet.YES_NO);
    if (r !== ui.Button.YES) return;
    activos.forEach(t => ScriptApp.deleteTrigger(t));
    // Lo que quedó en datos.json dejaría de actualizarse (y al cambiar de grupo mostraría clases viejas): se marca como apagado
    try { publicarApagada(); } catch (_) {}
    anotarPublicacion("desactivada");
    return aviso("Web rápida DESACTIVADA.");
  }
  const props = PropertiesService.getScriptProperties();
  if (!valorConfig("GITHUB_REPO")) fijarConfig("GITHUB_REPO", "franco-felles/Prueba-web", "Repositorio de la web (usuario/repo) donde el Panel escribe conexion/datos.json");
  if (!props.getProperty("GITHUB_TOKEN") || ui.alert("Web rápida", "¿Cambiar el token de GitHub guardado?", ui.ButtonSet.YES_NO) === ui.Button.YES) {
    const t = ui.prompt("Conectar con GitHub", "Pega tu token de GitHub (empieza con github_pat_…).\nSe guarda en las Propiedades del script, no en la hoja.", ui.ButtonSet.OK_CANCEL);
    if (t.getSelectedButton() !== ui.Button.OK || !t.getResponseText().trim()) return;
    props.setProperty("GITHUB_TOKEN", t.getResponseText().trim());
    props.deleteProperty("PUB_HUELLA");
  }
  try {
    const r = publicarWebNucleo(true);
    anotarPublicacion(r);
  } catch (e) { return aviso("No se pudo publicar, así que no se activó.\n\n" + e.message); }
  ScriptApp.newTrigger("publicarWebAuto").timeBased().everyMinutes(10).create();
  aviso("Web rápida ACTIVADA.\n\nRepositorio: " + valorConfig("GITHUB_REPO") + "\nCada 10 minutos (de 6:00 a 23:00) el Panel revisa si cambiaron clases, enlaces, " +
        "archivos de Drive o quizzes, y solo entonces actualiza la web. Para que sea inmediato: Aula → Publicar en la web ahora.\n\n" +
        "Lo último que hizo queda en Config → WEB_PUBLICA.");
}


/** Escribe (o crea) una fila CLAVE/VALOR en Config. */
function fijarConfig(clave, valor, desc) {
  const sh = hoja(HOJA.config);
  const claves = sh.getLastRow() ? sh.getRange(1, 1, sh.getLastRow(), 1).getValues().map(r => r[0]) : [];
  const i = claves.indexOf(clave);
  if (i >= 0) sh.getRange(i + 1, 2).setValue(valor);
  else sh.appendRow([clave, valor, desc || ""]);
}

/* ======================= CARPETAS ======================= */

function carpetaMes() {
  const cfg = config();
  const raiz = DriveApp.getFolderById(cfg.raiz);
  const it = raiz.getFoldersByName(cfg.mes);
  if (it.hasNext()) return it.next();
  const mes = raiz.createFolder(cfg.mes);
  ["LISTAS", "U1", "U2"].forEach(n => mes.createFolder(n));
  return mes;
}

function subcarpeta(padre, nombre) {
  const it = padre.getFoldersByName(nombre);
  return it.hasNext() ? it.next() : padre.createFolder(nombre);
}

function abrirCarpetaMes() {
  const url = carpetaMes().getUrl();
  SpreadsheetApp.getUi().showModalDialog(
    HtmlService.createHtmlOutput(`<p><a href="${url}" target="_blank">Abrir ${config().mes}</a></p>`).setHeight(80), "Carpeta del mes");
}

/* ======================= REINICIAR PARA UN GRUPO NUEVO ======================= */

/** Menú: guarda una copia del Panel (con todo lo del grupo anterior) en la carpeta del mes que termina,
    vacía alumnos, clases, copias, notas y entregas, oculta quizzes y entregas (se reutilizan) y cambia el MES.
    No borra nada de Drive ni la contraseña docente. */
function reiniciarGrupo() {
  const ui = SpreadsheetApp.getUi();
  const ss = SpreadsheetApp.getActive();
  if (/\(archivo\)/i.test(ss.getName())) return aviso("Este es un Panel de archivo (grupo anterior). Reinicia desde el Panel Aula Virtual principal.");
  const mesViejo = config().mes;
  const hoy = new Date(), sug = MESES[hoy.getMonth()] + " " + hoy.getFullYear();

  const r1 = ui.prompt("Reiniciar para un grupo nuevo",
    "Mes del grupo NUEVO (ej. " + sug + "). Ahora el Panel está en " + mesViejo + ".", ui.ButtonSet.OK_CANCEL);
  if (r1.getSelectedButton() !== ui.Button.OK) return;
  const mesNuevo = (r1.getResponseText().trim() || sug).toUpperCase().replace(/\s+/g, " ");
  if (!/^[A-Z]{3} \d{4}$/.test(mesNuevo) || MESES.indexOf(mesNuevo.slice(0, 3)) < 0)
    return aviso("Escribe el mes así: " + sug + " (3 letras, espacio y el año).");
  if (mesNuevo === mesViejo)
    return aviso("El Panel ya está en " + mesViejo + ". Escribe el mes del grupo nuevo (otro distinto), para que sus carpetas no se mezclen con las del anterior.");

  const archivo = "Panel - " + mesViejo + " (archivo)";
  const r2 = ui.prompt("¿Seguro?",
    "1) Se guarda una copia de este Panel con todo lo del grupo anterior: «" + archivo + "» (en la carpeta " + mesViejo + ").\n" +
    "2) Se vacían: Alumnos, Clases, Entregas, Resultados, Entregas en PDF/Excel, Evaluaciones, Envíos de documentos y Laboratorio.\n" +
    "3) Tus quizzes, entregas y enlaces se quedan, pero ocultos/cerrados para reutilizarlos.\n" +
    "4) MES pasa a " + mesNuevo + ".\n\n" +
    "Los archivos de Drive no se tocan. El grupo anterior ya no podrá entrar a la web.\n\n" +
    "Escribe REINICIAR para continuar:", ui.ButtonSet.OK_CANCEL);
  if (r2.getSelectedButton() !== ui.Button.OK || r2.getResponseText().trim().toUpperCase() !== "REINICIAR")
    return aviso("Cancelado: no se cambió nada.");

  // 1) Copia de archivo (si falla, no se borra nada)
  let copia;
  try {
    const raiz = DriveApp.getFolderById(config().raiz);
    const it = mesViejo ? raiz.getFoldersByName(mesViejo) : null;
    copia = DriveApp.getFileById(ss.getId()).makeCopy(archivo, it && it.hasNext() ? it.next() : raiz);
  } catch (e) { return aviso("No se pudo guardar la copia, así que no se borró nada.\n\n" + e.message); }

  // 2) Vaciar tablas del grupo anterior
  ["Alumnos", "Clases", "Entregas", "Resultados", "EnviosPDF", "Evaluaciones", "EnviosDoc"].forEach(n => {
    const sh = ss.getSheetByName(n); if (sh) vaciarFilas(sh);
  });
  const lab = ss.getSheetByName(HOJA.lab); if (lab) lab.clear();

  // 3) Quizzes y entregas: se quedan, ocultos y cerrados
  [["Quiz", { OCULTO: true, ABIERTO: false }], ["Tareas", { OCULTO: true, ABIERTO: false, DEVUELTO: false }]].forEach(([n, cambios]) => {
    const sh = ss.getSheetByName(n); if (!sh) return;
    const t = leerTabla(sh);
    t.filas.forEach(f => escribir(sh, t, f._fila, cambios));
  });

  // Materiales por partes y accesos cerrados de evaluaciones vuelven a cero
  const props = PropertiesService.getScriptProperties();
  const viejas = Object.keys(props.getProperties()).filter(k => /^(paso_|evalCerrados_)/.test(k));
  viejas.forEach(k => props.deleteProperty(k));
  if (viejas.length) CacheService.getScriptCache().removeAll(viejas);

  // 4) Mes nuevo y su carpeta
  fijarConfig("MES", mesNuevo);
  SpreadsheetApp.flush();
  carpetaMes();
  refrescarMemoria();
  let web = "";
  if (props.getProperty("GITHUB_TOKEN")) {
    try { anotarPublicacion(publicarWebNucleo(true)); web = "\nLa web ya se actualizó."; }
    catch (e) { web = "\n⚠ No se pudo actualizar la Web rápida: " + e.message; }
  }
  ss.setActiveSheet(hoja(HOJA.alumnos));
  aviso("Listo: el Panel está vacío y en " + mesNuevo + "." + web + "\n\n" +
        "El grupo anterior quedó guardado en «" + copia.getName() + "».\n\n" +
        "Siguiente paso: deja el PDF de la lista en " + mesNuevo + "/LISTAS y usa Aula → Importar alumnos (PDF).");
}

/** Borra todas las filas de datos (deja la cabecera). */
function vaciarFilas(sh) {
  const ult = sh.getLastRow();
  if (ult < 2) return;
  if (sh.getMaxRows() <= ult) sh.insertRowsAfter(ult, 1);   // Sheets no deja borrar todas las filas sin congelar
  sh.deleteRows(2, ult - 1);
}

/* ======================= UTILIDADES DE HOJA ======================= */

function hoja(nombre) {
  const ss = SpreadsheetApp.getActive();
  return ss.getSheetByName(nombre) || ss.insertSheet(nombre);
}

function config() {
  const v = {};
  const sh = hoja(HOJA.config);
  if (sh.getLastRow() >= 2) sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues().forEach(([k, val]) => v[k] = val);
  return {
    mes: String(v.MES || "").trim().toUpperCase(),
    grupos: String(v.GRUPOS || "G1,G2").split(",").map(s => s.trim()).filter(Boolean),
    pcs: v.PCS,
    raiz: v.RAIZ_ID || DriveApp.getFileById(SpreadsheetApp.getActive().getId()).getParents().next().getId()
  };
}

function colDe(sh, nombre) {
  const cab = sh.getRange(1, 1, 1, Math.max(1, sh.getLastColumn())).getValues()[0];
  const i = cab.indexOf(nombre);
  if (i < 0) throw new Error(`Falta la columna «${nombre}» en ${sh.getName()}. Usa Aula → Configurar panel.`);
  return i + 1;
}

/** Lee la hoja como objetos {COLUMNA: valor, _fila}. `conFormulas` guarda también las fórmulas de esas columnas. */
function leerTabla(sh, conFormulas) {
  const ultCol = Math.max(1, sh.getLastColumn()), ultFila = sh.getLastRow();
  const cab = sh.getRange(1, 1, 1, ultCol).getValues()[0].map(String);
  if (ultFila < 2) return { cab, filas: [] };
  const rango = sh.getRange(2, 1, ultFila - 1, ultCol);
  const vals = rango.getValues();
  const forms = conFormulas ? rango.getFormulas() : null;
  const filas = [];
  vals.forEach((fila, i) => {
    if (fila.every(x => x === "" || x === false)) return;
    const o = { _fila: i + 2, _formulas: {} };
    cab.forEach((c, j) => { o[c] = fila[j]; if (forms && conFormulas.indexOf(c) >= 0) o._formulas[c] = forms[i][j]; });
    if ("CODIGO" in o) o.CODIGO = codigoTxt(o.CODIGO);
    filas.push(o);
  });
  return { cab, filas };
}

/* ======================= CÓDIGOS DE ALUMNO =======================
   Un código como 2026E0258 parece notación científica: Sheets lo convierte en el número 2,026·10^261.
   Por eso la columna CODIGO de cada pestaña va en formato «Texto sin formato» (@), y al leer
   cualquier código que llegó como número se reconstruye (año de 4 cifras + letra E + 4 cifras). */
function codigoTxt(v) {
  if (typeof v === "number" && isFinite(v) && v >= 1e7) {   // un número normal (p. ej. 2026) no se toca
    const m = /^(\d)(?:\.(\d+))?e\+(\d+)$/.exec(v.toExponential());
    if (m) {
      const cifras = (m[1] + (m[2] || "")), exp = Number(m[3]) - 3;
      if (cifras.length <= 4 && exp >= 0 && exp <= 9999) return cifras.padEnd(4, "0") + "E" + String(exp).padStart(4, "0");
    }
  }
  return String(v === null || v === undefined ? "" : v).trim().toUpperCase();
}

/** Deja la columna CODIGO de la hoja como texto (una vez por ejecución y hoja; solo escribe si hace falta). */
const _codigoTexto = {};
function codigoComoTexto(sh) {
  const nombre = sh.getName();
  if (_codigoTexto[nombre]) return;
  _codigoTexto[nombre] = true;
  const cab = sh.getRange(1, 1, 1, Math.max(1, sh.getLastColumn())).getValues()[0].map(String);
  const j = cab.indexOf("CODIGO");
  if (j < 0 || sh.getMaxRows() < 2) return;
  const fin = sh.getRange(sh.getMaxRows(), j + 1);
  if (sh.getRange(2, j + 1).getNumberFormat() === "@" && fin.getNumberFormat() === "@") return;
  sh.getRange(2, j + 1, sh.getMaxRows() - 1, 1).setNumberFormat("@");
}

function escribir(sh, tabla, fila, cambios) {
  Object.keys(cambios).forEach(k => {
    const j = tabla.cab.indexOf(k);
    if (j >= 0) sh.getRange(fila, j + 1).setValue(cambios[k]);
  });
}

/** Escribe la cabecera si la hoja está vacía, o agrega al final las columnas nuevas que falten (no mueve las existentes). */
function asegurarCabecera(sh, cab) {
  if (sh.getLastRow() === 0) sh.getRange(1, 1, 1, cab.length).setValues([cab]);
  else {
    const actual = sh.getRange(1, 1, 1, Math.max(1, sh.getLastColumn())).getValues()[0].map(String);
    const faltan = cab.filter(c => actual.indexOf(c) < 0);
    if (faltan.length) sh.getRange(1, actual.length + 1, 1, faltan.length).setValues([faltan]);
  }
  if (cab.indexOf("CODIGO") >= 0) codigoComoTexto(sh);
}

function filaDesde(cab, obj) { return cab.map(c => obj[c] === undefined ? "" : obj[c]); }

function validacionLista(sh, col, valores) {
  sh.getRange(2, col, sh.getMaxRows() - 1, 1).setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInList(valores, true).setAllowInvalid(false).build());
}

function estiloCabecera(sh, n) {
  sh.getRange(1, 1, 1, n).setFontWeight("bold").setBackground("#1e3a8a").setFontColor("#ffffff");
  sh.setFrozenRows(1);
}

function aviso(msg) { SpreadsheetApp.getUi().alert(msg); }
