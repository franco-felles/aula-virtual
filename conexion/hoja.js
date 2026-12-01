/* ==========================================================
   HOJA.JS · vista previa de Excel (.xlsx · .xls · .ods) dentro de la web

   La usa eecc/tarea.html para las entregas en Excel:
     docente → ve el archivo del alumno como en Google Sheets / Excel y marca celdas (✓ ✗ 💬)
     alumno  → con la entrega «Devuelta», ve su archivo con las marcas del docente

   Qué muestra: valores, colores, bordes, celdas combinadas, anchos y altos, filas/columnas
   inmovilizadas, casillas, desplegables, formato condicional, la FÓRMULA de cada celda (barra fx,
   con los nombres en español o inglés), tabla dinámica (se calcula a partir de sus datos si el
   archivo no trae los resultados, como pasa al descargar de Google Sheets) y gráficos.
   El panel «Resumen» lista lo que el alumno hizo en cada hoja (y al hacer clic lo señala).

   Uso:
     await Hoja.cargar();                         // carga SheetJS (una vez)
     const libro = Hoja.leer(bytes);              // Uint8Array
     const vista = Hoja.montar(div, libro, { marcas: [], editable: true, alCambiar() {} });
     vista.destruir();
   Marcas: [{ id, h: "Hoja", c: "B5", t: "bien" | "mal" | "nota", txt }]  (una por celda)
   ========================================================== */
(function () {
  "use strict";
  const LIBS = ["https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js",
                "https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js"];
  const MAX_FILAS = 600, MAX_COLS = 60;
  const EMU = 9525;                                   // EMU por píxel

  /* ---------------- carga de SheetJS ---------------- */
  let pLib = null;
  const script = src => new Promise((res, rej) => {
    const s = document.createElement("script"); s.src = src; s.onload = res; s.onerror = rej; document.head.appendChild(s);
  });
  function cargar() {
    if (window.XLSX) return Promise.resolve();
    if (!pLib) {
      pLib = (async () => {
        for (const src of LIBS) { try { await script(src); if (window.XLSX) return; } catch (_) {} }
        throw new Error("No se pudo cargar el lector de Excel. Revisa tu conexión a internet.");
      })();
      pLib.catch(() => { pLib = null; });
    }
    return pLib;
  }

  /* ---------------- utilidades ---------------- */
  const colLetra = c => { let s = ""; c++; while (c > 0) { const m = (c - 1) % 26; s = String.fromCharCode(65 + m) + s; c = Math.floor((c - 1) / 26); } return s; };
  const colNum = s => { let n = 0; for (const ch of s.toUpperCase()) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };
  const dir = (r, c) => colLetra(c) + (r + 1);
  function parseDir(s) { const m = /^\$?([A-Z]{1,3})\$?(\d+)$/i.exec(String(s).trim()); return m ? { r: Number(m[2]) - 1, c: colNum(m[1]) } : null; }
  function parseRango(s) {
    const [a, b] = String(s).replace(/\$/g, "").split(":");
    const A = parseDir(a), B = b ? parseDir(b) : A;
    if (!A || !B) return null;
    return { s: { r: Math.min(A.r, B.r), c: Math.min(A.c, B.c) }, e: { r: Math.max(A.r, B.r), c: Math.max(A.c, B.c) } };
  }
  const rangos = sqref => String(sqref || "").trim().split(/\s+/).map(parseRango).filter(Boolean);
  const textoRango = R => dir(R.s.r, R.s.c) + (R.s.r === R.e.r && R.s.c === R.e.c ? "" : ":" + dir(R.e.r, R.e.c));
  const dentro = (R, r, c) => r >= R.s.r && r <= R.e.r && c >= R.s.c && c <= R.e.c;
  function separarRef(ref) {                         // "'Hoja 1'!$A$1:$B$3" → { hoja, rango }
    const m = /^(?:'((?:[^']|'')+)'|([^!]+))!(.+)$/.exec(String(ref).trim());
    return m ? { hoja: (m[1] || m[2]).replace(/''/g, "'"), rango: m[3] } : { hoja: null, rango: String(ref).trim() };
  }
  const xml = txt => txt ? new DOMParser().parseFromString(txt, "application/xml") : null;
  const todos = (n, tag) => n ? Array.from(n.getElementsByTagNameNS("*", tag)) : [];
  const uno = (n, tag) => todos(n, tag)[0] || null;
  const hijos = (n, tag) => n ? Array.from(n.children).filter(x => x.localName === tag) : [];
  const hijo = (n, tag) => hijos(n, tag)[0] || null;
  const at = (n, a) => n ? n.getAttribute(a) : null;
  const esc = s => String(s == null ? "" : s).replace(/[&<>"]/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]));
  function el(tag, cls, txt) { const n = document.createElement(tag); if (cls) n.className = cls; if (txt != null) n.textContent = txt; return n; }
  const redondear = x => Math.round(x * 10000) / 10000;

  /* ---------------- colores ---------------- */
  const PALETA = ("000000 FFFFFF FF0000 00FF00 0000FF FFFF00 FF00FF 00FFFF 000000 FFFFFF FF0000 00FF00 0000FF FFFF00 FF00FF 00FFFF " +
    "800000 008000 000080 808000 800080 008080 C0C0C0 808080 9999FF 993366 FFFFCC CCFFFF 660066 FF8080 0066CC CCCCFF " +
    "000080 FF00FF FFFF00 00FFFF 800080 800000 008080 0000FF 00CCFF CCFFFF CCFFCC FFFF99 99CCFF FF99CC CC99FF FFCC99 " +
    "3366FF 33CCCC 99CC00 FFCC00 FF9900 FF6600 666699 969696 003366 339966 003300 333300 993300 993366 333399 333333 000000 FFFFFF").split(" ");
  function tinte(hex, t) {
    if (!t) return hex;
    let r = parseInt(hex.slice(0, 2), 16) / 255, g = parseInt(hex.slice(2, 4), 16) / 255, b = parseInt(hex.slice(4, 6), 16) / 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b); let h = 0, s = 0, l = (mx + mn) / 2;
    if (mx !== mn) { const d = mx - mn; s = l > .5 ? d / (2 - mx - mn) : d / (mx + mn);
      h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h /= 6; }
    l = t < 0 ? l * (1 + t) : l * (1 - t) + t;
    const f = (p, q, x) => { if (x < 0) x += 1; if (x > 1) x -= 1; return x < 1 / 6 ? p + (q - p) * 6 * x : x < .5 ? q : x < 2 / 3 ? p + (q - p) * (2 / 3 - x) * 6 : p; };
    if (s === 0) r = g = b = l; else { const q = l < .5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q; r = f(p, q, h + 1 / 3); g = f(p, q, h); b = f(p, q, h - 1 / 3); }
    return [r, g, b].map(x => Math.round(x * 255).toString(16).padStart(2, "0")).join("").toUpperCase();
  }
  function color(n, tema) {
    if (!n) return null;
    let hex = null;
    if (at(n, "rgb")) hex = at(n, "rgb").slice(-6);
    else if (at(n, "theme") != null) hex = tema[Number(at(n, "theme"))] || null;
    else if (at(n, "indexed") != null) hex = PALETA[Number(at(n, "indexed"))] || null;
    if (!hex) return null;
    return "#" + tinte(hex.toUpperCase(), Number(at(n, "tint")) || 0);
  }
  function leerTema(txt) {
    const d = xml(txt), cs = uno(d, "clrScheme");
    if (!cs) return ["FFFFFF", "000000", "E7E6E6", "44546A", "4472C4", "ED7D31", "A5A5A5", "FFC000", "5B9BD5", "70AD47", "0563C1", "954F72"];
    const val = n => { const s = uno(n, "srgbClr"); if (s) return at(s, "val"); const y = uno(n, "sysClr"); return y ? at(y, "lastClr") || "000000" : "000000"; };
    const m = {}; Array.from(cs.children).forEach(k => m[k.localName] = val(k));
    return [m.lt1, m.dk1, m.lt2, m.dk2, m.accent1, m.accent2, m.accent3, m.accent4, m.accent5, m.accent6, m.hlink, m.folHlink];
  }

  /* ---------------- estilos (styles.xml) ---------------- */
  const BORDE = { thin: "1px solid", hair: "1px dotted", dotted: "1px dotted", dashed: "1px dashed", medium: "2px solid", mediumDashed: "2px dashed",
                  thick: "3px solid", double: "3px double", dashDot: "1px dashed", mediumDashDot: "2px dashed", slantDashDot: "2px dashed", dashDotDot: "1px dotted" };
  function leerFuente(f, tema) {
    if (!f) return {};
    const o = {};
    const b = hijo(f, "b"), i = hijo(f, "i"), u = hijo(f, "u"), s = hijo(f, "strike");
    if (b && at(b, "val") !== "0" && at(b, "val") !== "false") o.b = 1;
    if (i && at(i, "val") !== "0" && at(i, "val") !== "false") o.i = 1;
    if (u && at(u, "val") !== "none") o.u = 1;
    if (s && at(s, "val") !== "0" && at(s, "val") !== "false") o.s = 1;
    const sz = hijo(f, "sz"); if (sz) o.sz = Number(at(sz, "val"));
    const c = color(hijo(f, "color"), tema); if (c) o.color = c;
    const nm = hijo(f, "name"); if (nm) o.ff = at(nm, "val");
    return o;
  }
  function leerRelleno(f, tema, dxf) {
    if (!f) return null;
    const p = hijo(f, "patternFill");
    if (p) {
      const tipo = at(p, "patternType");
      if (tipo === "none" || (!tipo && !dxf)) return null;
      return dxf ? (color(hijo(p, "bgColor"), tema) || color(hijo(p, "fgColor"), tema)) : (color(hijo(p, "fgColor"), tema) || color(hijo(p, "bgColor"), tema));
    }
    const g = hijo(f, "gradientFill");
    if (g) { const st = uno(g, "stop"); return st ? color(uno(st, "color"), tema) : null; }
    return null;
  }
  function leerEstilos(txt, tema) {
    const d = xml(txt);
    if (!d) return { xf: [], dxf: [] };
    const fuentes = hijos(uno(d, "fonts"), "font").map(f => leerFuente(f, tema));
    const rellenos = hijos(uno(d, "fills"), "fill").map(f => leerRelleno(f, tema));
    const bordes = hijos(uno(d, "borders"), "border").map(b => {
      const o = {};
      ["left", "right", "top", "bottom"].forEach(k => {
        const n = hijo(b, k), st = at(n, "style");
        if (st && BORDE[st]) o[k] = BORDE[st] + " " + (color(hijo(n, "color"), tema) || "#000");
      });
      return o;
    });
    const xf = hijos(uno(d, "cellXfs"), "xf").map(x => {
      const o = Object.assign({}, fuentes[Number(at(x, "fontId")) || 0] || {});
      const bg = rellenos[Number(at(x, "fillId")) || 0]; if (bg) o.bg = bg;
      const bo = bordes[Number(at(x, "borderId")) || 0]; if (bo && Object.keys(bo).length) o.bo = bo;
      const al = hijo(x, "alignment");
      if (al) {
        if (at(al, "horizontal")) o.ha = at(al, "horizontal");
        if (at(al, "vertical")) o.va = at(al, "vertical");
        if (at(al, "wrapText") === "1" || at(al, "wrapText") === "true") o.wrap = 1;
        if (at(al, "indent")) o.ind = Number(at(al, "indent"));
        if (at(al, "textRotation") && at(al, "textRotation") !== "0") o.rot = Number(at(al, "textRotation"));
      }
      return o;
    });
    const dxf = hijos(uno(d, "dxfs"), "dxf").map(x => {
      const o = leerFuente(hijo(x, "font"), tema);
      const bg = leerRelleno(hijo(x, "fill"), tema, true); if (bg) o.bg = bg;
      return o;
    });
    const base = fuentes[0] || {};
    return { xf, dxf, base };
  }

  /* ---------------- archivos internos del .xlsx ---------------- */
  function archivos(wb) {
    const f = wb.files || {}, dec = new TextDecoder("utf-8");
    const idx = {};
    if (f.FullPaths && f.FileIndex) f.FullPaths.forEach((p, i) => idx[p.replace(/^Root Entry\//, "").replace(/^\//, "")] = f.FileIndex[i]);
    return p => {
      p = p.replace(/^\//, "");
      const e = f[p] || f["/" + p] || idx[p];
      if (!e || e.content == null) return null;
      const c = e.content;
      if (typeof c === "string") return c;
      try { return dec.decode(c instanceof Uint8Array ? c : new Uint8Array(c)); } catch (_) { return null; }
    };
  }
  function rutaRel(base, destino) {
    if (destino.startsWith("/")) return destino.slice(1);
    const partes = base.split("/"); partes.pop();
    destino.split("/").forEach(p => { if (p === "..") partes.pop(); else if (p !== ".") partes.push(p); });
    return partes.join("/");
  }
  function relaciones(raw, ruta) {
    const p = ruta.split("/"), nombre = p.pop();
    const d = xml(raw(p.concat("_rels", nombre + ".rels").join("/")));
    const m = {};
    todos(d, "Relationship").forEach(r => {
      if (at(r, "TargetMode") === "External") return;
      m[at(r, "Id")] = { ruta: rutaRel(ruta, at(r, "Target") || ""), tipo: (at(r, "Type") || "").split("/").pop() };
    });
    return m;
  }

  /* ---------------- leer el libro ---------------- */
  function leer(bytes) {
    if (!window.XLSX) throw new Error("Falta cargar el lector de Excel.");
    const wb = XLSX.read(bytes, { type: "array", cellStyles: true, cellFormula: true, cellNF: true, bookFiles: true });
    const raw = archivos(wb);
    const esXlsx = !!raw("xl/workbook.xml");
    const tema = esXlsx ? leerTema(raw("xl/theme/theme1.xml")) : leerTema(null);
    const est = esXlsx ? leerEstilos(raw("xl/styles.xml"), tema) : { xf: [], dxf: [], base: {} };
    const rutas = {}, ocultas = {};
    if (esXlsx) {
      const rels = relaciones(raw, "xl/workbook.xml");
      todos(xml(raw("xl/workbook.xml")), "sheet").forEach(s => {
        const id = at(s, "r:id") || s.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id");
        if (rels[id]) rutas[at(s, "name")] = rels[id].ruta;
        if (at(s, "state") === "hidden" || at(s, "state") === "veryHidden") ocultas[at(s, "name")] = true;
      });
    }
    const libro = { hojas: [], est, tema, esXlsx, avisos: [] };
    wb.SheetNames.forEach(nombre => libro.hojas.push(leerHoja(wb, raw, nombre, rutas[nombre], est, tema, !!ocultas[nombre])));
    libro.hojas.forEach(h => h.pivots.forEach(pv => calcularPivot(libro, h, pv)));
    libro.hojas.forEach(h => h.graficos.forEach(g => resolverGrafico(libro, g)));
    return libro;
  }

  function leerHoja(wb, raw, nombre, ruta, est, tema, oculta) {
    const ws = wb.Sheets[nombre] || {};
    const h = { nombre, oculta, celdas: {}, merges: (ws["!merges"] || []).map(m => ({ s: m.s, e: m.e })),
                anchos: {}, altos: {}, colOculta: {}, filaOculta: {}, anchoDef: 100, altoDef: 21, rejilla: true,
                fijas: { f: 0, c: 0 }, cf: [], dv: [], graficos: [], imagenes: 0, pivots: [], tablas: [], filtro: null,
                maxR: -1, maxC: -1 };
    // celdas (SheetJS)
    Object.keys(ws).forEach(k => {
      if (k[0] === "!") return;
      const p = parseDir(k); if (!p) return;
      const x = ws[k];
      const cel = { v: x.v, t: x.t, w: x.w };
      if (x.f) cel.f = x.f;
      if (x.F && x.F !== k) cel.F = x.F;
      if (x.s && x.s.fgColor && x.s.fgColor.rgb && x.s.patternType && x.s.patternType !== "none") cel.bgSJ = "#" + String(x.s.fgColor.rgb).slice(-6);
      if (x.l && x.l.Target) cel.link = x.l.Target;
      if (x.c && x.c.length) cel.com = x.c.map(c => c.t).join("\n");
      h.celdas[k] = cel;
      if (x.v !== undefined || x.f) { h.maxR = Math.max(h.maxR, p.r); h.maxC = Math.max(h.maxC, p.c); }
    });
    (ws["!cols"] || []).forEach((c, i) => { if (!c) return; if (c.hidden) h.colOculta[i] = 1; if (c.wpx) h.anchos[i] = Math.round(c.wpx); });
    (ws["!rows"] || []).forEach((r, i) => { if (!r) return; if (r.hidden) h.filaOculta[i] = 1; if (r.hpx) h.altos[i] = Math.round(r.hpx); });
    h.merges.forEach(m => { h.maxR = Math.max(h.maxR, m.e.r); h.maxC = Math.max(h.maxC, m.e.c); });
    if (!ruta) return h;

    // detalles que SheetJS no da: estilos completos, inmovilizar, formato condicional, validación, gráficos, tablas dinámicas
    const d = xml(raw(ruta));
    if (!d) return h;
    const fmt = uno(d, "sheetFormatPr");
    if (fmt) {
      if (at(fmt, "defaultColWidth")) h.anchoDef = Math.round(Number(at(fmt, "defaultColWidth")) * 7);
      else if (at(fmt, "baseColWidth")) h.anchoDef = Math.round((Number(at(fmt, "baseColWidth")) + 0.7) * 7);
      if (at(fmt, "defaultRowHeight")) h.altoDef = Math.max(16, Math.round(Number(at(fmt, "defaultRowHeight")) * 4 / 3));
    }
    todos(d, "col").forEach(c => {
      const a = Number(at(c, "min")) - 1, b = Math.min(Number(at(c, "max")) - 1, a + 200);
      for (let i = a; i <= b; i++) {
        if (at(c, "width")) h.anchos[i] = Math.round(Number(at(c, "width")) * 7);
        if (at(c, "hidden") === "1" || at(c, "hidden") === "true") h.colOculta[i] = 1;
        if (at(c, "style")) (h.estiloCol = h.estiloCol || {})[i] = Number(at(c, "style"));
      }
    });
    const vista = uno(d, "sheetView");
    if (vista && (at(vista, "showGridLines") === "0" || at(vista, "showGridLines") === "false")) h.rejilla = false;
    const pane = uno(d, "pane");
    if (pane && /frozen/i.test(at(pane, "state") || "")) h.fijas = { f: Math.round(Number(at(pane, "ySplit")) || 0), c: Math.round(Number(at(pane, "xSplit")) || 0) };
    todos(d, "row").forEach(r => {
      const i = Number(at(r, "r")) - 1;
      if (at(r, "ht") && (at(r, "customHeight") === "1" || at(r, "customHeight") === "true" || !h.altos[i])) h.altos[i] = Math.round(Number(at(r, "ht")) * 4 / 3);
      if (at(r, "hidden") === "1" || at(r, "hidden") === "true") h.filaOculta[i] = 1;
      if (at(r, "s") && (at(r, "customFormat") === "1" || at(r, "customFormat") === "true")) (h.estiloFila = h.estiloFila || {})[i] = Number(at(r, "s"));
      hijos(r, "c").forEach(c => {
        const ref = at(c, "r"), s = at(c, "s");
        if (!ref || s == null || s === "0") return;
        (h.celdas[ref] = h.celdas[ref] || {}).s = Number(s);
        const p = parseDir(ref);
        if (p && est.xf[Number(s)] && (est.xf[Number(s)].bg || est.xf[Number(s)].bo)) { h.maxR = Math.max(h.maxR, p.r); h.maxC = Math.max(h.maxC, p.c); }
      });
    });
    // formato condicional
    todos(d, "conditionalFormatting").forEach(cf => {
      const sq = at(cf, "sqref") || (uno(cf, "sqref") || {}).textContent;
      const R = rangos(sq);
      if (!R.length) return;
      hijos(cf, "cfRule").forEach(rule => {
        const r = { rangos: R, tipo: at(rule, "type"), op: at(rule, "operator"), prioridad: Number(at(rule, "priority")) || 99,
                    formulas: hijos(rule, "formula").map(f => f.textContent), texto: at(rule, "text"),
                    estilo: est.dxf[Number(at(rule, "dxfId"))] || null, rank: Number(at(rule, "rank")) || 10,
                    bottom: at(rule, "bottom") === "1", percent: at(rule, "percent") === "1",
                    debajo: at(rule, "aboveAverage") === "0" };
        if (!r.formulas.length) r.formulas = todos(rule, "f").map(f => f.textContent);
        const cs = hijo(rule, "colorScale");
        if (cs) r.escala = { cfvo: hijos(cs, "cfvo").map(v => ({ tipo: at(v, "type"), val: at(v, "val") })), colores: hijos(cs, "color").map(c => color(c, tema) || "#ffffff") };
        const db = hijo(rule, "dataBar");
        if (db) r.barra = color(hijo(db, "color"), tema) || "#638EC6";
        h.cf.push(r);
      });
    });
    h.cf.sort((a, b) => a.prioridad - b.prioridad);
    // validación de datos (desplegables, números…)
    todos(d, "dataValidation").forEach(v => {
      const sq = at(v, "sqref") || ((uno(v, "sqref") || {}).textContent);
      const R = rangos(sq); if (!R.length) return;
      const f1 = uno(v, "formula1"), f2 = uno(v, "formula2");
      h.dv.push({ rangos: R, tipo: at(v, "type") || "any", op: at(v, "operator"), f1: f1 ? f1.textContent.trim() : "", f2: f2 ? f2.textContent.trim() : "",
                  aviso: at(v, "prompt") || "" });
    });
    const af = uno(d, "autoFilter"); if (af && at(af, "ref")) h.filtro = at(af, "ref");
    // relaciones: dibujos (gráficos, imágenes), tablas dinámicas, tablas
    const rels = relaciones(raw, ruta);
    Object.values(rels).forEach(rel => {
      if (rel.tipo === "drawing") leerDibujo(raw, rel.ruta, h, tema);
      else if (rel.tipo === "pivotTable") { const pv = leerPivot(raw, rel.ruta); if (pv) h.pivots.push(pv); }
      else if (rel.tipo === "table") {
        const t = uno(xml(raw(rel.ruta)), "table");
        if (t) h.tablas.push({ nombre: at(t, "displayName") || at(t, "name"), ref: at(t, "ref"), estilo: at(uno(t, "tableStyleInfo"), "name") || "" });
      }
    });
    return h;
  }

  /* ---------------- dibujos y gráficos ---------------- */
  function leerDibujo(raw, ruta, h, tema) {
    const d = xml(raw(ruta)); if (!d) return;
    const rels = relaciones(raw, ruta);
    const ancla = n => { const f = hijo(n, "from"), t = hijo(n, "to"), ext = hijo(n, "ext"), pos = hijo(n, "pos");
      const leerP = x => x ? { c: Number(hijo(x, "col").textContent), co: Number(hijo(x, "colOff").textContent) / EMU,
                                r: Number(hijo(x, "row").textContent), ro: Number(hijo(x, "rowOff").textContent) / EMU } : null;
      return { de: leerP(f), a: leerP(t), ext: ext ? { w: Number(at(ext, "cx")) / EMU, h: Number(at(ext, "cy")) / EMU } : null,
               pos: pos ? { x: Number(at(pos, "x")) / EMU, y: Number(at(pos, "y")) / EMU } : null }; };
    Array.from(d.documentElement.children).forEach(n => {
      if (!/Anchor$/.test(n.localName)) return;
      const ch = uno(n, "chart");
      if (ch) {
        const id = ch.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id") || at(ch, "r:id");
        const rel = rels[id];
        const g = rel ? leerGrafico(raw(rel.ruta), tema) : null;
        if (g) { g.ancla = ancla(n); h.graficos.push(g); }
      } else if (uno(n, "pic")) h.imagenes++;
    });
  }
  const TIPOS_G = { pieChart: "circular", pie3DChart: "circular", doughnutChart: "anillo", barChart: "barras", bar3DChart: "barras",
                    lineChart: "líneas", line3DChart: "líneas", areaChart: "área", area3DChart: "área", scatterChart: "dispersión",
                    radarChart: "radar", bubbleChart: "burbujas" };
  function textoRich(n) { return n ? todos(n, "t").map(t => t.textContent).join("") : ""; }
  function leerSerieRef(n) {
    if (!n) return null;
    const ref = uno(n, "f");
    const pts = todos(n, "pt").map(p => ({ i: Number(at(p, "idx")), v: (uno(p, "v") || {}).textContent }));
    const lit = []; pts.forEach(p => lit[p.i] = p.v);
    return { ref: ref ? ref.textContent : null, cache: lit };
  }
  function leerGrafico(txt, tema) {
    const d = xml(txt); if (!d) return null;
    const plot = uno(d, "plotArea"); if (!plot) return null;
    const g = { tipo: null, dir: "col", apilado: false, titulo: "", series: [] };
    const tit = uno(d, "title");
    if (tit) { const rich = uno(tit, "rich"); g.titulo = rich ? textoRich(rich) : ((leerSerieRef(uno(tit, "strRef")) || {}).cache || []).join(""); }
    g.sinTitulo = !tit && (at(uno(d, "autoTitleDeleted"), "val") === "1");
    Array.from(plot.children).forEach(k => {
      if (!TIPOS_G[k.localName]) return;
      g.tipo = g.tipo || TIPOS_G[k.localName];
      const bd = hijo(k, "barDir"); if (bd && at(bd, "val") === "bar") g.dir = "bar";
      const gr = hijo(k, "grouping"); if (gr && /stacked/i.test(at(gr, "val") || "")) g.apilado = true;
      hijos(k, "ser").forEach(s => {
        const tx = hijo(s, "tx");
        const nombre = tx ? (uno(tx, "v") ? uno(tx, "v").textContent : null) : null;
        const sp = hijo(s, "spPr"), relleno = sp ? uno(sp, "srgbClr") || uno(sp, "schemeClr") : null;
        const pts = hijos(s, "dPt").map(p => { const c = uno(p, "srgbClr"); return { i: Number(at(hijo(p, "idx"), "val")), color: c ? "#" + at(c, "val") : null }; });
        g.series.push({ nombre, nombreRef: tx ? leerSerieRef(tx) : null,
                        cat: leerSerieRef(hijo(s, "cat") || hijo(s, "xVal")), val: leerSerieRef(hijo(s, "val") || hijo(s, "yVal")),
                        color: relleno && relleno.localName === "srgbClr" ? "#" + at(relleno, "val") : null, pts });
      });
    });
    return g.tipo ? g : null;
  }
  function valoresRef(libro, ref, numerico) {
    if (!ref) return null;
    const { hoja, rango } = separarRef(ref);
    const h = libro.hojas.find(x => x.nombre === hoja) || null;
    const R = parseRango(rango);
    if (!h || !R) return null;
    const out = [];
    for (let r = R.s.r; r <= R.e.r; r++) for (let c = R.s.c; c <= R.e.c; c++) {
      const cel = h.celdas[dir(r, c)];
      out.push(numerico ? (cel && typeof cel.v === "number" ? cel.v : cel && cel.v != null && !isNaN(Number(cel.v)) && cel.v !== "" ? Number(cel.v) : null)
                        : cel ? (cel.w != null ? cel.w : cel.v != null ? String(cel.v) : "") : "");
    }
    return out;
  }
  function resolverGrafico(libro, g) {
    g.series.forEach(s => {
      const cacheV = s.val && s.val.cache.length ? s.val.cache.map(v => v == null || v === "" ? null : Number(v)) : null;
      s.valores = (cacheV && cacheV.some(v => v != null)) ? cacheV : (s.val ? valoresRef(libro, s.val.ref, true) : null) || [];
      const cacheC = s.cat && s.cat.cache.length ? s.cat.cache.map(v => v == null ? "" : v) : null;
      s.categorias = (cacheC && cacheC.some(v => v !== "")) ? cacheC : (s.cat ? valoresRef(libro, s.cat.ref, false) : null) || s.valores.map((_, i) => String(i + 1));
      if (!s.nombre && s.nombreRef) s.nombre = (s.nombreRef.cache.length ? s.nombreRef.cache.join("") : (valoresRef(libro, s.nombreRef.ref, false) || []).join(" ")) || "";
    });
    if (!g.titulo && !g.sinTitulo && g.series.length === 1) g.titulo = g.series[0].nombre || "";
  }

  /* ---------------- tablas dinámicas ---------------- */
  const FUNC_PV = { sum: "SUMA", count: "CONTARA", average: "PROMEDIO", max: "MAX", min: "MIN", product: "PRODUCTO", countNums: "CONTAR",
                    stdDev: "DESVEST", stdDevp: "DESVESTP", var: "VAR", varp: "VARP" };
  function leerPivot(raw, ruta) {
    const d = xml(raw(ruta)), def = d && uno(d, "pivotTableDefinition");
    if (!def) return null;
    const rels = relaciones(raw, ruta);
    const relCache = Object.values(rels).find(r => r.tipo === "pivotCacheDefinition");
    const cd = relCache ? xml(raw(relCache.ruta)) : null;
    const ws = uno(cd, "worksheetSource");
    const campos = todos(cd, "cacheField").map(cf => {
      const sh = hijo(cf, "sharedItems");
      return { nombre: at(cf, "name"), items: sh ? Array.from(sh.children).map(x => x.localName === "m" ? "" : at(x, "v")) : [] };
    });
    const pf = hijos(uno(def, "pivotFields"), "pivotField").map(p => ({
      items: hijos(uno(p, "items"), "item").filter(i => !at(i, "t")).map(i => ({ x: Number(at(i, "x")), oculto: at(i, "h") === "1" })),
      orden: at(p, "sortType") || null, eje: at(p, "axis")
    }));
    const campo = n => hijos(n, "field").map(f => Number(at(f, "x")));
    return {
      nombre: at(def, "name"), ubicacion: at(uno(def, "location"), "ref"),
      origen: ws ? { hoja: at(ws, "sheet"), ref: at(ws, "ref"), nombre: at(ws, "name") } : null,
      campos, pf, filas: campo(uno(def, "rowFields")).filter(x => x >= 0), columnas: campo(uno(def, "colFields")).filter(x => x >= 0),
      filtros: hijos(uno(def, "pageFields"), "pageField").map(p => Number(at(p, "fld"))),
      datos: hijos(uno(def, "dataFields"), "dataField").map(f => ({ fld: Number(at(f, "fld")), fn: at(f, "subtotal") || "sum", nombre: at(f, "name") || "" })),
      totalFilas: at(def, "rowGrandTotals") !== "0"
    };
  }
  function agregar(fn, vals) {
    const nums = vals.filter(v => typeof v === "number");
    switch (fn) {
      case "count": return vals.filter(v => v !== "" && v != null).length;
      case "countNums": return nums.length;
      case "average": return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null;
      case "max": return nums.length ? Math.max(...nums) : null;
      case "min": return nums.length ? Math.min(...nums) : null;
      case "product": return nums.length ? nums.reduce((a, b) => a * b, 1) : null;
      case "stdDev": case "var": case "stdDevp": case "varp": {
        const n = nums.length, p = /p$/.test(fn); if (n < (p ? 1 : 2)) return null;
        const m = nums.reduce((a, b) => a + b, 0) / n, s = nums.reduce((a, b) => a + (b - m) * (b - m), 0) / (p ? n : n - 1);
        return /^std/.test(fn) ? Math.sqrt(s) : s;
      }
      default: return nums.reduce((a, b) => a + b, 0);
    }
  }
  function calcularPivot(libro, h, pv) {
    pv.nombresDatos = pv.datos.map(df => df.nombre || `${FUNC_PV[df.fn] || df.fn.toUpperCase()} de ${(pv.campos[df.fld] || {}).nombre || "?"}`);
    const U = pv.ubicacion ? parseRango(pv.ubicacion) : null;
    if (!U || !pv.origen || !pv.filas.length) return;
    // si el archivo ya trae los resultados (Excel los guarda), no se calcula
    for (let r = U.s.r; r <= U.e.r; r++) for (let c = U.s.c; c <= U.e.c; c++) { const x = h.celdas[dir(r, c)]; if (x && x.v !== undefined && x.v !== "") return; }
    const src = libro.hojas.find(x => x.nombre === pv.origen.hoja);
    const R = src && parseRango(pv.origen.ref || "");
    if (!R) return;
    const filas = [];
    for (let r = R.s.r + 1; r <= R.e.r; r++) {
      const fila = [];
      for (let c = R.s.c; c <= R.e.c; c++) { const x = src.celdas[dir(r, c)]; fila.push(x && x.v !== undefined ? x.v : ""); }
      if (fila.some(v => v !== "")) filas.push(fila);
    }
    const f0 = pv.filas[0], cf = pv.campos[f0] || { items: [] }, pf = pv.pf[f0] || { items: [] };
    const clave = v => String(v == null ? "" : v);
    let orden = pf.items.length && cf.items.length ? pf.items.map(i => ({ k: clave(cf.items[i.x]), oculto: i.oculto })) : null;
    if (!orden) {
      const u = [...new Set(filas.map(f => clave(f[f0])))];
      if (pf.orden !== "descending") u.sort((a, b) => a.localeCompare(b, "es", { numeric: true })); else u.sort((a, b) => b.localeCompare(a, "es", { numeric: true }));
      orden = u.map(k => ({ k, oculto: false }));
    }
    const visibles = orden.filter(o => !o.oculto).map(o => o.k);
    const filasVis = filas.filter(f => visibles.includes(clave(f[f0])));
    const out = [[pv.campos[f0].nombre, ...pv.nombresDatos]];
    visibles.forEach(k => {
      const grupo = filasVis.filter(f => clave(f[f0]) === k);
      out.push([k === "" ? "(vacío)" : k, ...pv.datos.map(df => agregar(df.fn, grupo.map(f => f[df.fld])))]);
    });
    if (pv.totalFilas) out.push(["Suma total", ...pv.datos.map(df => agregar(df.fn, filasVis.map(f => f[df.fld])))]);
    out.forEach((fila, i) => fila.forEach((v, j) => {
      const ref = dir(U.s.r + i, U.s.c + j), num = typeof v === "number";
      h.celdas[ref] = Object.assign(h.celdas[ref] || {}, { v: v == null ? "" : v, t: num ? "n" : "s", w: num ? String(redondear(v)) : String(v == null ? "" : v),
        pv: i === 0 ? "cab" : (pv.totalFilas && i === out.length - 1) ? "total" : "dato" });
      h.maxR = Math.max(h.maxR, U.s.r + i); h.maxC = Math.max(h.maxC, U.s.c + j);
    }));
    pv.calculada = true;
  }

  /* ---------------- fórmulas: nombres en español ---------------- */
  const FN_ES = { IF: "SI", IFERROR: "SI.ERROR", IFS: "SI.CONJUNTO", IFNA: "SI.ND", SUM: "SUMA", SUMIF: "SUMAR.SI", SUMIFS: "SUMAR.SI.CONJUNTO",
    AVERAGE: "PROMEDIO", AVERAGEIF: "PROMEDIO.SI", AVERAGEIFS: "PROMEDIO.SI.CONJUNTO", COUNT: "CONTAR", COUNTA: "CONTARA",
    COUNTIF: "CONTAR.SI", COUNTIFS: "CONTAR.SI.CONJUNTO", COUNTBLANK: "CONTAR.BLANCO", VLOOKUP: "BUSCARV", HLOOKUP: "BUSCARH",
    XLOOKUP: "BUSCARX", LOOKUP: "BUSCAR", INDEX: "INDICE", MATCH: "COINCIDIR", AND: "Y", OR: "O", NOT: "NO", ROUND: "REDONDEAR",
    ROUNDUP: "REDONDEAR.MAS", ROUNDDOWN: "REDONDEAR.MENOS", SUMPRODUCT: "SUMAPRODUCTO", LEFT: "IZQUIERDA", RIGHT: "DERECHA",
    MID: "EXTRAE", LEN: "LARGO", CONCATENATE: "CONCATENAR", CONCAT: "CONCAT", TODAY: "HOY", NOW: "AHORA", UPPER: "MAYUSC",
    LOWER: "MINUSC", PROPER: "NOMPROPIO", TRIM: "ESPACIOS", INT: "ENTERO", MEDIAN: "MEDIANA", MODE: "MODA", TEXT: "TEXTO",
    VALUE: "VALOR", ISBLANK: "ESBLANCO", ISNUMBER: "ESNUMERO", ISTEXT: "ESTEXTO", ISERROR: "ESERROR", RANK: "JERARQUIA",
    LARGE: "K.ESIMO.MAYOR", SMALL: "K.ESIMO.MENOR", FILTER: "FILTRAR", SORT: "ORDENAR", UNIQUE: "UNICOS", YEAR: "AÑO",
    MONTH: "MES", DAY: "DIA", DATE: "FECHA", DATEDIF: "SIFECHA", WEEKDAY: "DIASEM", SEARCH: "HALLAR", FIND: "ENCONTRAR",
    SUBSTITUTE: "SUSTITUIR", REPLACE: "REEMPLAZAR", ABS: "ABS", MAX: "MAX", MIN: "MIN", MAXIFS: "MAX.SI.CONJUNTO",
    MINIFS: "MIN.SI.CONJUNTO", POWER: "POTENCIA", SQRT: "RAIZ", MOD: "RESIDUO", RAND: "ALEATORIO", RANDBETWEEN: "ALEATORIO.ENTRE",
    CHOOSE: "ELEGIR", TRUNC: "TRUNCAR", EXACT: "IGUAL", REPT: "REPETIR", ROW: "FILA", COLUMN: "COLUMNA", ROWS: "FILAS",
    COLUMNS: "COLUMNAS", INDIRECT: "INDIRECTO", OFFSET: "DESREF", TRANSPOSE: "TRANSPONER", HYPERLINK: "HIPERVINCULO",
    ARRAYFORMULA: "ARRAYFORMULA", QUERY: "QUERY", SPLIT: "SPLIT", IMPORTRANGE: "IMPORTRANGE", SPARKLINE: "SPARKLINE",
    TEXTJOIN: "UNIRCADENAS", SWITCH: "CAMBIAR", NETWORKDAYS: "DIAS.LAB", EDATE: "FECHA.MES", EOMONTH: "FIN.MES", PI: "PI",
    STDEV: "DESVEST", VAR: "VAR", PRODUCT: "PRODUCTO", PERCENTAGE: "PORCENTAJE", ISNA: "ESNOD", NA: "NOD", REGEXMATCH: "REGEXMATCH" };
  function limpiarFormula(f) {
    f = String(f || "");
    const m = /^IFERROR\(__xludf\.DUMMYFUNCTION\("((?:[^"]|"")*)"\),[\s\S]*\)$/.exec(f);   // funciones solo de Google Sheets
    if (m) f = m[1].replace(/""/g, '"');
    return f.replace(/_xlfn\._xlws\.|_xlfn\.|_xlws\.|__xludf\./g, "");
  }
  function formulaEs(f) {
    return limpiarFormula(f).split(/("(?:[^"]|"")*"|'(?:[^']|'')*')/).map((t, i) => i % 2 ? t
      : t.replace(/\b([A-Z][A-Z0-9.]*)(?=\s*\()/g, n => FN_ES[n] || n).replace(/\bTRUE\b/g, "VERDADERO").replace(/\bFALSE\b/g, "FALSO")).join("");
  }

  /* ---------------- evaluador mínimo (para el formato condicional) ---------------- */
  function evaluar(formula, libro, h, dr, dc) {
    const s = String(formula || "").replace(/^=/, "");
    const tk = []; let i = 0;
    const re = /\s+|("(?:[^"]|"")*")|((?:'(?:[^']|'')+'|[A-Za-z_][\w. ]*)!)?(\$?[A-Za-z]{1,3}\$?\d+(?::\$?[A-Za-z]{1,3}\$?\d+)?)(?![\w(])|(\d+(?:\.\d+)?(?:[eE][+-]?\d+)?%?)|([A-Za-z_][\w.]*)(?=\s*\()|(TRUE|FALSE)\b|(<>|<=|>=|[-+*/^&=<>(),;:%])/iy;
    while (i < s.length) {
      re.lastIndex = i; const m = re.exec(s);
      if (!m) throw new Error("fórmula");
      i = re.lastIndex;
      if (m[1]) tk.push({ k: "str", v: m[1].slice(1, -1).replace(/""/g, '"') });
      else if (m[3]) tk.push({ k: "ref", hoja: m[2] ? m[2].slice(0, -1).replace(/^'|'$/g, "").replace(/''/g, "'") : null, v: m[3] });
      else if (m[4]) tk.push({ k: "num", v: /%$/.test(m[4]) ? Number(m[4].slice(0, -1)) / 100 : Number(m[4]) });
      else if (m[5]) tk.push({ k: "fn", v: m[5].toUpperCase().replace(/^_XLFN\./, "") });
      else if (m[6]) tk.push({ k: "bool", v: m[6].toUpperCase() === "TRUE" });
      else if (m[7]) tk.push({ k: "op", v: m[7] === ";" ? "," : m[7] });
    }
    let p = 0;
    const ver = () => tk[p], toma = v => { if (tk[p] && tk[p].v === v && tk[p].k === "op") { p++; return true; } return false; };
    const mover = (ref) => ref.replace(/(\$?)([A-Za-z]{1,3})(\$?)(\d+)/g, (_, a, col, b, fila) =>
      (a ? col : colLetra(colNum(col) + dc)) + (b ? fila : String(Number(fila) + dr)));
    const valorCelda = (hh, ref) => { const x = hh.celdas[ref.replace(/\$/g, "").toUpperCase()]; return x && x.v !== undefined ? x.v : ""; };
    function leerRef(t) {
      const hh = t.hoja ? libro.hojas.find(x => x.nombre === t.hoja) : h;
      if (!hh) throw new Error("ref");
      const ref = mover(t.v);
      if (ref.includes(":")) { const R = parseRango(ref), out = []; for (let r = R.s.r; r <= R.e.r; r++) for (let c = R.s.c; c <= R.e.c; c++) out.push(valorCelda(hh, dir(r, c))); return out; }
      return valorCelda(hh, ref);
    }
    const num = v => { if (Array.isArray(v)) v = v[0]; if (typeof v === "number") return v; if (typeof v === "boolean") return v ? 1 : 0; if (v === "" || v == null) return 0; const n = Number(v); if (isNaN(n)) throw new Error("#VALUE!"); return n; };
    const txt = v => { if (Array.isArray(v)) v = v[0]; return typeof v === "boolean" ? (v ? "TRUE" : "FALSE") : String(v == null ? "" : v); };
    const bool = v => { if (Array.isArray(v)) v = v[0]; return typeof v === "string" ? v.toUpperCase() === "TRUE" || (v !== "" && !isNaN(Number(v)) && Number(v) !== 0) : !!v; };
    const plano = args => args.flat(Infinity);
    function cmp(a, b, op) {
      if (Array.isArray(a)) a = a[0]; if (Array.isArray(b)) b = b[0];
      let x = a, y = b;
      if (typeof x === "string" && typeof y === "string") { x = x.toLowerCase(); y = y.toLowerCase(); }
      else if (x === "" && typeof y === "number") x = 0; else if (y === "" && typeof x === "number") y = 0;
      else if (typeof x !== typeof y) { const tx = typeof x === "number" ? 0 : typeof x === "string" ? 1 : 2, ty = typeof y === "number" ? 0 : typeof y === "string" ? 1 : 2; x = tx; y = ty; }
      switch (op) { case "=": return x === y; case "<>": return x !== y; case "<": return x < y; case ">": return x > y; case "<=": return x <= y; default: return x >= y; }
    }
    const criterio = (v, c) => { const m = /^(<>|<=|>=|<|>|=)?(.*)$/.exec(txt(c)); const op = m[1] || "=", val = m[2]; return cmp(v, val !== "" && !isNaN(Number(val)) ? Number(val) : val, op); };
    const FN = {
      AND: a => plano(a).every(bool), OR: a => plano(a).some(bool), NOT: a => !bool(a[0]),
      IF: a => bool(a[0]) ? a[1] : (a.length > 2 ? a[2] : false), ISBLANK: a => txt(a[0]) === "",
      ISNUMBER: a => typeof (Array.isArray(a[0]) ? a[0][0] : a[0]) === "number", ISTEXT: a => typeof (Array.isArray(a[0]) ? a[0][0] : a[0]) === "string" && txt(a[0]) !== "",
      LEFT: a => txt(a[0]).slice(0, a.length > 1 ? num(a[1]) : 1), RIGHT: a => { const n = a.length > 1 ? num(a[1]) : 1; return n ? txt(a[0]).slice(-n) : ""; },
      MID: a => txt(a[0]).substr(num(a[1]) - 1, num(a[2])), LEN: a => txt(a[0]).length, UPPER: a => txt(a[0]).toUpperCase(),
      LOWER: a => txt(a[0]).toLowerCase(), TRIM: a => txt(a[0]).trim().replace(/\s+/g, " "), VALUE: a => num(a[0]), ABS: a => Math.abs(num(a[0])),
      ROUND: a => { const f = Math.pow(10, num(a[1] || 0)); return Math.round(num(a[0]) * f) / f; }, INT: a => Math.floor(num(a[0])),
      MOD: a => num(a[0]) % num(a[1]), SUM: a => plano(a).filter(v => typeof v === "number").reduce((x, y) => x + y, 0),
      COUNT: a => plano(a).filter(v => typeof v === "number").length, COUNTA: a => plano(a).filter(v => v !== "").length,
      AVERAGE: a => { const n = plano(a).filter(v => typeof v === "number"); return n.reduce((x, y) => x + y, 0) / n.length; },
      MAX: a => Math.max(...plano(a).filter(v => typeof v === "number")), MIN: a => Math.min(...plano(a).filter(v => typeof v === "number")),
      COUNTIF: a => plano([a[0]]).filter(v => criterio(v, a[1])).length, EXACT: a => txt(a[0]) === txt(a[1]),
      SEARCH: a => { const k = txt(a[1]).toLowerCase().indexOf(txt(a[0]).toLowerCase()); if (k < 0) throw new Error("#VALUE!"); return k + 1; },
      FIND: a => { const k = txt(a[1]).indexOf(txt(a[0])); if (k < 0) throw new Error("#VALUE!"); return k + 1; },
      ISERROR: () => false, IFERROR: a => a[0], ISEVEN: a => Math.floor(num(a[0])) % 2 === 0, ISODD: a => Math.abs(Math.floor(num(a[0])) % 2) === 1,
      REGEXMATCH: a => new RegExp(txt(a[1])).test(txt(a[0])), TODAY: () => Math.floor(Date.now() / 864e5) + 25569
    };
    function primario() {
      const t = tk[p++];
      if (!t) throw new Error("fin");
      if (t.k === "num" || t.k === "str" || t.k === "bool") return t.v;
      if (t.k === "ref") return leerRef(t);
      if (t.k === "fn") {
        toma("("); const args = [];
        if (!toma(")")) { do { if (FN_LAZY[t.v]) args.push(() => expr()); else args.push(expr()); } while (toma(",")); if (!toma(")")) throw new Error(")"); }
        if (t.v === "IFERROR") { try { return args[0](); } catch (_) { return args[1](); } }
        if (!FN[t.v]) throw new Error("fn " + t.v);
        return FN[t.v](args);
      }
      if (t.k === "op" && t.v === "(") { const v = expr(); toma(")"); return v; }
      if (t.k === "op" && t.v === "-") return -num(primario());
      if (t.k === "op" && t.v === "+") return num(primario());
      throw new Error("token");
    }
    const FN_LAZY = { IFERROR: 1 };
    function potencia() { let v = primario(); while (toma("^")) v = Math.pow(num(v), num(primario())); return v; }
    function termino() { let v = potencia(); for (;;) { if (toma("*")) v = num(v) * num(potencia()); else if (toma("/")) { const d = num(potencia()); if (!d) throw new Error("#DIV/0!"); v = num(v) / d; } else return v; } }
    function suma() { let v = termino(); for (;;) { if (toma("+")) v = num(v) + num(termino()); else if (toma("-")) v = num(v) - num(termino()); else return v; } }
    function concat() { let v = suma(); while (toma("&")) v = txt(v) + txt(suma()); return v; }
    function expr() {
      let v = concat();
      for (;;) { const t = ver(); if (t && t.k === "op" && /^(=|<>|<|>|<=|>=)$/.test(t.v)) { p++; v = cmp(v, concat(), t.v); } else return v; }
    }
    const v = expr();
    return Array.isArray(v) ? v[0] : v;
  }

  /* ---------------- formato condicional ---------------- */
  function aplicarCF(libro, h) {
    const res = {};                                  // ref → estilo
    const valor = (r, c) => { const x = h.celdas[dir(r, c)]; return x && x.v !== undefined ? x.v : ""; };
    h.cf.forEach(rule => {
      const celdas = [];
      rule.rangos.forEach(R => { for (let r = R.s.r; r <= Math.min(R.e.r, R.s.r + MAX_FILAS); r++) for (let c = R.s.c; c <= Math.min(R.e.c, R.s.c + MAX_COLS); c++) celdas.push([r, c, R]); });
      const nums = celdas.map(([r, c]) => valor(r, c)).filter(v => typeof v === "number");
      const poner = (r, c, est) => { const k = dir(r, c); if (!res[k]) res[k] = {}; for (const p in est) if (!(p in res[k])) res[k][p] = est[p]; };
      if (rule.escala && nums.length) {
        const mn = Math.min(...nums), mx = Math.max(...nums);
        const punto = (v, i) => { const t = v.tipo; if (t === "min") return mn; if (t === "max") return mx; const n = Number(v.val);
          if (t === "percent") return mn + (mx - mn) * n / 100; if (t === "percentile") { const s = nums.slice().sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(n / 100 * (s.length - 1)))]; }
          return isNaN(n) ? (i ? mx : mn) : n; };
        const pts = rule.escala.cfvo.map(punto), cols = rule.escala.colores;
        const mezcla = (a, b, t) => "#" + [0, 2, 4].map(i => Math.round(parseInt(a.substr(1 + i, 2), 16) * (1 - t) + parseInt(b.substr(1 + i, 2), 16) * t).toString(16).padStart(2, "0")).join("");
        celdas.forEach(([r, c]) => { const v = valor(r, c); if (typeof v !== "number") return;
          let k = 0; while (k < pts.length - 2 && v > pts[k + 1]) k++;
          const a = pts[k], b = pts[k + 1], t = b === a ? 0 : Math.max(0, Math.min(1, (v - a) / (b - a)));
          poner(r, c, { bg: mezcla(cols[k], cols[k + 1] || cols[k], t) }); });
        return;
      }
      if (rule.barra && nums.length) {
        const mn = Math.min(0, ...nums), mx = Math.max(...nums);
        celdas.forEach(([r, c]) => { const v = valor(r, c); if (typeof v === "number") poner(r, c, { barra: rule.barra, pct: mx === mn ? 0 : (v - mn) / (mx - mn) * 100 }); });
        return;
      }
      if (!rule.estilo) return;
      const media = nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : 0;
      const orden = nums.slice().sort((a, b) => b - a);
      const cuenta = {}; celdas.forEach(([r, c]) => { const v = String(valor(r, c)).toLowerCase(); if (v !== "") cuenta[v] = (cuenta[v] || 0) + 1; });
      celdas.forEach(([r, c, R]) => {
        const v = valor(r, c); let ok = false;
        try {
          const f = i => evaluar(rule.formulas[i], libro, h, r - R.s.r, c - R.s.c);
          switch (rule.tipo) {
            case "cellIs": {
              const op = rule.op || "equal";
              if (op === "between" || op === "notBetween") { const a = f(0), b = f(1), lo = Math.min(Number(a), Number(b)), hi = Math.max(Number(a), Number(b));
                const en = typeof v === "number" && v >= lo && v <= hi; ok = op === "between" ? en : !en; }
              else { const m = { equal: "=", notEqual: "<>", greaterThan: ">", lessThan: "<", greaterThanOrEqual: ">=", lessThanOrEqual: "<=" }[op];
                const b = f(0); ok = (v === "" && op !== "equal" && op !== "notEqual") ? false : evaluar("A1" + m + "B1", { hojas: [] }, { celdas: { A1: { v }, B1: { v: b } } }, 0, 0); }
              break;
            }
            case "expression": ok = !!evaluar(rule.formulas[0], libro, h, r - R.s.r, c - R.s.c); break;
            case "containsText": case "notContainsText": case "beginsWith": case "endsWith": {
              const t = String(v).toLowerCase(), q = String(rule.texto || "").toLowerCase();
              ok = rule.tipo === "beginsWith" ? t.startsWith(q) : rule.tipo === "endsWith" ? t.endsWith(q) : rule.tipo === "notContainsText" ? !t.includes(q) : t.includes(q);
              break;
            }
            case "containsBlanks": ok = String(v).trim() === ""; break;
            case "notContainsBlanks": ok = String(v).trim() !== ""; break;
            case "containsErrors": ok = /^#/.test(String(v)); break;
            case "notContainsErrors": ok = !/^#/.test(String(v)); break;
            case "duplicateValues": ok = v !== "" && cuenta[String(v).toLowerCase()] > 1; break;
            case "uniqueValues": ok = v !== "" && cuenta[String(v).toLowerCase()] === 1; break;
            case "aboveAverage": ok = typeof v === "number" && (rule.debajo ? v < media : v > media); break;
            case "top10": { const n = rule.percent ? Math.max(1, Math.floor(orden.length * rule.rank / 100)) : rule.rank;
              const lim = rule.bottom ? orden.slice().reverse()[n - 1] : orden[n - 1];
              ok = typeof v === "number" && lim !== undefined && (rule.bottom ? v <= lim : v >= lim); break; }
          }
        } catch (_) { ok = false; }
        if (ok) poner(r, c, rule.estilo);
      });
    });
    return res;
  }

  /* ---------------- descripción para el resumen ---------------- */
  const OP_TXT = { equal: "igual a", notEqual: "distinto de", greaterThan: "mayor que", lessThan: "menor que", greaterThanOrEqual: "mayor o igual que",
                   lessThanOrEqual: "menor o igual que", between: "entre", notBetween: "fuera de" };
  function describirCF(rule) {
    const f = rule.formulas.map(x => formulaEs(x)).join(" y ");
    switch (rule.tipo) {
      case "cellIs": return `Si el valor es ${OP_TXT[rule.op] || rule.op} ${f}`;
      case "expression": return `Fórmula personalizada: =${f}`;
      case "containsText": return `Si el texto contiene «${rule.texto}»`;
      case "notContainsText": return `Si el texto no contiene «${rule.texto}»`;
      case "beginsWith": return `Si empieza con «${rule.texto}»`;
      case "endsWith": return `Si termina con «${rule.texto}»`;
      case "containsBlanks": return "Si está vacía";
      case "notContainsBlanks": return "Si no está vacía";
      case "duplicateValues": return "Valores duplicados";
      case "uniqueValues": return "Valores únicos";
      case "aboveAverage": return rule.debajo ? "Debajo del promedio" : "Encima del promedio";
      case "top10": return `${rule.bottom ? "Los" : "Los"} ${rule.rank}${rule.percent ? "%" : ""} ${rule.bottom ? "menores" : "mayores"}`;
      case "colorScale": return "Escala de colores";
      case "dataBar": return "Barras de datos";
      case "iconSet": return "Conjunto de íconos";
      default: return rule.tipo || "Regla";
    }
  }
  function describirDV(v) {
    const lista = () => { const f = v.f1; if (/^".*"$/.test(f)) return f.slice(1, -1).split(",").map(s => s.trim()).filter(Boolean); return null; };
    switch (v.tipo) {
      case "list": { const l = lista(); return { titulo: "Desplegable", detalle: l ? l.join(" · ") : "valores de " + v.f1 }; }
      case "whole": return { titulo: "Solo números enteros", detalle: [OP_TXT[v.op] || "entre", v.f1, v.f2].filter(Boolean).join(" ") };
      case "decimal": return { titulo: "Solo números", detalle: [OP_TXT[v.op] || "entre", v.f1, v.f2].filter(Boolean).join(" ") };
      case "date": return { titulo: "Solo fechas", detalle: [OP_TXT[v.op] || "", v.f1, v.f2].filter(Boolean).join(" ") };
      case "textLength": return { titulo: "Largo del texto", detalle: [OP_TXT[v.op] || "", v.f1, v.f2].filter(Boolean).join(" ") };
      case "custom": return { titulo: "Validación con fórmula", detalle: "=" + formulaEs(v.f1) };
      default: return { titulo: "Validación", detalle: v.tipo };
    }
  }
  const esCasilla = cel => cel && cel.t === "b" && !cel.f;

  /* ---------------- gráfico en SVG ---------------- */
  const COLORES_G = ["#4285F4", "#EA4335", "#FBBC04", "#34A853", "#FF6D01", "#46BDC6", "#7BAAF7", "#F07B72", "#FCD04F", "#71C287"];
  function svgGrafico(g, W, H) {
    const NS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`); svg.setAttribute("width", W); svg.setAttribute("height", H);
    const add = (tag, a, txt) => { const n = document.createElementNS(NS, tag); for (const k in a) n.setAttribute(k, a[k]); if (txt != null) n.textContent = txt; svg.appendChild(n); return n; };
    add("rect", { x: 0, y: 0, width: W, height: H, fill: "#fff", stroke: "#dadce0" });
    let top = 12;
    if (g.titulo) { add("text", { x: W / 2, y: 26, "text-anchor": "middle", "font-size": 15, fill: "#3c4043", "font-family": "Arial, sans-serif" }, g.titulo); top = 40; }
    const series = g.series.filter(s => s.valores && s.valores.length);
    if (!series.length) { add("text", { x: W / 2, y: H / 2, "text-anchor": "middle", "font-size": 13, fill: "#80868b" }, "Gráfico sin datos"); return svg; }
    const cats = series[0].categorias || [];
    const colorSerie = (s, i) => s.color || COLORES_G[i % COLORES_G.length];
    if (g.tipo === "circular" || g.tipo === "anillo") {
      const s = series[0], vals = s.valores.map(v => Math.max(0, Number(v) || 0)), tot = vals.reduce((a, b) => a + b, 0) || 1;
      const leyW = Math.min(180, W * .38), cx = (W - leyW) / 2, cy = top + (H - top - 12) / 2, rad = Math.max(20, Math.min((W - leyW) / 2 - 14, (H - top - 20) / 2));
      let ang = -Math.PI / 2;
      vals.forEach((v, i) => {
        const col = (s.pts.find(p => p.i === i) || {}).color || COLORES_G[i % COLORES_G.length];
        const a2 = ang + v / tot * Math.PI * 2;
        if (v / tot >= 0.9999) add("circle", { cx, cy, r: rad, fill: col });
        else if (v > 0) {
          const x1 = cx + rad * Math.cos(ang), y1 = cy + rad * Math.sin(ang), x2 = cx + rad * Math.cos(a2), y2 = cy + rad * Math.sin(a2);
          add("path", { d: `M${cx},${cy} L${x1},${y1} A${rad},${rad} 0 ${a2 - ang > Math.PI ? 1 : 0} 1 ${x2},${y2} Z`, fill: col, stroke: "#fff", "stroke-width": 1.5 });
          const am = (ang + a2) / 2, pct = Math.round(v / tot * 1000) / 10;
          if (pct >= 4) add("text", { x: cx + rad * .62 * Math.cos(am), y: cy + rad * .62 * Math.sin(am) + 4, "text-anchor": "middle", "font-size": 11, fill: "#fff", "font-family": "Arial, sans-serif", "font-weight": 700 }, pct + "%");
        }
        const ly = top + 10 + i * 20;
        if (ly < H - 8) {
          add("rect", { x: W - leyW + 4, y: ly - 9, width: 11, height: 11, rx: 2, fill: col });
          add("text", { x: W - leyW + 20, y: ly, "font-size": 12, fill: "#3c4043", "font-family": "Arial, sans-serif" }, `${cats[i] != null ? cats[i] : i + 1} (${redondear(vals[i])})`);
        }
        ang = a2;
      });
      if (g.tipo === "anillo") add("circle", { cx, cy, r: rad * .5, fill: "#fff" });
      return svg;
    }
    // barras / columnas / líneas / área
    const todosV = series.flatMap(s => s.valores.filter(v => v != null).map(Number));
    let mx = g.apilado ? Math.max(...cats.map((_, i) => series.reduce((a, s) => a + (Number(s.valores[i]) || 0), 0))) : Math.max(0, ...todosV);
    let mn = Math.min(0, ...todosV); if (mx === mn) mx = mn + 1;
    const paso = (() => { const r = (mx - mn) / 5, e = Math.pow(10, Math.floor(Math.log10(r))), f = r / e; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * e; })();
    mx = Math.ceil(mx / paso) * paso; mn = Math.floor(mn / paso) * paso;
    const leyH = series.length > 1 ? 20 : 0;
    const horiz = g.tipo === "barras" && g.dir === "bar";
    const L = horiz ? Math.min(140, W * .3) : 46, R = 14, T = top + leyH, B = horiz ? 26 : 44;
    const pw = W - L - R, ph = H - T - B;
    const escala = v => horiz ? L + (v - mn) / (mx - mn) * pw : T + ph - (v - mn) / (mx - mn) * ph;
    for (let v = mn; v <= mx + 1e-9; v += paso) {
      const z = escala(v);
      if (horiz) { add("line", { x1: z, x2: z, y1: T, y2: T + ph, stroke: "#e8eaed" }); add("text", { x: z, y: T + ph + 16, "text-anchor": "middle", "font-size": 10, fill: "#5f6368" }, redondear(v)); }
      else { add("line", { x1: L, x2: L + pw, y1: z, y2: z, stroke: "#e8eaed" }); add("text", { x: L - 6, y: z + 4, "text-anchor": "end", "font-size": 10, fill: "#5f6368" }, redondear(v)); }
    }
    const n = Math.max(1, cats.length), banda = (horiz ? ph : pw) / n;
    cats.forEach((c, i) => {
      const mid = (horiz ? T : L) + banda * (i + .5), t = String(c).slice(0, 18);
      if (horiz) add("text", { x: L - 6, y: mid + 4, "text-anchor": "end", "font-size": 10, fill: "#5f6368" }, t);
      else add("text", { x: mid, y: T + ph + 14, "text-anchor": "middle", "font-size": 10, fill: "#5f6368" }, t);
    });
    if (g.tipo === "barras") {
      const ns = g.apilado ? 1 : series.length, bw = banda * .7 / ns;
      const base = cats.map(() => 0);
      series.forEach((s, k) => s.valores.forEach((v, i) => {
        v = Number(v) || 0;
        const desde = g.apilado ? base[i] : 0, hasta = desde + v; if (g.apilado) base[i] = hasta;
        const a = escala(Math.min(desde, hasta)), b = escala(Math.max(desde, hasta));
        const off = (horiz ? T : L) + banda * i + banda * .15 + (g.apilado ? 0 : k * bw);
        const col = (s.pts.find(p => p.i === i) || {}).color || colorSerie(s, k);
        if (horiz) add("rect", { x: a, y: off, width: Math.max(1, b - a), height: bw, fill: col });
        else add("rect", { x: off, y: b, width: bw, height: Math.max(1, a - b), fill: col });
      }));
    } else {
      series.forEach((s, k) => {
        const pts = s.valores.map((v, i) => v == null ? null : [L + banda * (i + .5), escala(Number(v))]).filter(Boolean);
        if (!pts.length) return;
        const col = colorSerie(s, k);
        if (g.tipo === "área") add("path", { d: `M${pts[0][0]},${escala(Math.max(mn, 0))} ` + pts.map(p => `L${p[0]},${p[1]}`).join(" ") + ` L${pts[pts.length - 1][0]},${escala(Math.max(mn, 0))} Z`, fill: col, opacity: .35 });
        add("polyline", { points: pts.map(p => p.join(",")).join(" "), fill: "none", stroke: col, "stroke-width": 2.2 });
        pts.forEach(p => add("circle", { cx: p[0], cy: p[1], r: 3, fill: col }));
      });
    }
    if (series.length > 1) {
      let x = L;
      series.forEach((s, k) => { add("rect", { x, y: top, width: 11, height: 11, rx: 2, fill: colorSerie(s, k) });
        const t = String(s.nombre || "Serie " + (k + 1)).slice(0, 24); add("text", { x: x + 15, y: top + 10, "font-size": 11, fill: "#3c4043" }, t); x += 30 + t.length * 6.2; });
    }
    return svg;
  }

  /* ---------------- estilos de la vista ---------------- */
  let cssPuesto = false;
  function ponerCss() {
    if (cssPuesto) return; cssPuesto = true;
    const st = document.createElement("style");
    st.textContent = `
.hx{display:flex;flex-direction:column;flex:1;min-height:0;background:#fff;color:#202124;font-family:Arial,Helvetica,sans-serif}
.hx-barra{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:6px 10px;border-bottom:1px solid #dadce0;background:#f8f9fa}
.hx-dir{font:600 .8rem ui-monospace,Menlo,Consolas,monospace;min-width:62px;text-align:center;padding:5px 8px;border:1px solid #dadce0;border-radius:6px;background:#fff}
.hx-fx{flex:1 1 280px;display:flex;align-items:center;gap:8px;min-width:0;border:1px solid #dadce0;border-radius:6px;background:#fff;padding:4px 8px}
.hx-fx i{font-style:italic;font-weight:700;color:#80868b;font-family:Georgia,serif}
.hx-fx span{flex:1;min-width:0;font:.84rem ui-monospace,Menlo,Consolas,monospace;white-space:pre-wrap;word-break:break-all;max-height:4.6em;overflow:auto}
.hx-fx span.vacio{color:#9aa0a6;font-family:Arial,sans-serif}
.hx-bt{border:1px solid #dadce0;background:#fff;border-radius:6px;height:30px;padding:0 10px;font:600 .78rem Arial,sans-serif;color:#3c4043;cursor:pointer;white-space:nowrap}
.hx-bt:hover{border-color:#5f6368}
.hx-bt.on{background:#e8f0fe;border-color:#1a73e8;color:#1967d2}
.hx-bt.ok{color:#137333}.hx-bt.mal{color:#c5221f}.hx-bt.nota{color:#1967d2}
.hx-bt:disabled{opacity:.4;cursor:default}
.hx-marcar{display:flex;gap:4px;align-items:center}
.hx-marcar[hidden]{display:none}
.hx-cuerpo{flex:1;display:flex;min-height:0}
.hx-scroll{flex:1;overflow:auto;position:relative;background:#fff}
.hx-tabla{border-collapse:separate;border-spacing:0;table-layout:fixed;font-size:13px;position:relative}
.hx-tabla td,.hx-tabla th{padding:0 3px;overflow:hidden;white-space:nowrap;vertical-align:bottom;border-right:1px solid transparent;border-bottom:1px solid transparent;position:relative;line-height:1.25;box-sizing:border-box}
.hx-tabla.rej td{border-right-color:#e2e3e3;border-bottom-color:#e2e3e3}
.hx-tabla th{background:#f8f9fa;color:#5f6368;font-weight:400;font-size:11px;text-align:center;vertical-align:middle;border-right:1px solid #c0c0c0;border-bottom:1px solid #c0c0c0;position:sticky;z-index:3;user-select:none}
.hx-tabla thead th{top:0}
.hx-tabla th.fn{left:0;z-index:4}
.hx-tabla thead th.fn{z-index:5}
.hx-tabla th.sel{background:#d3e3fd;color:#0b57d0;font-weight:700}
.hx-tabla td.wrap{white-space:pre-wrap;word-break:break-word}
.hx-tabla td.fija{position:sticky;z-index:2;background:#fff}
.hx-tabla td.borde-f{box-shadow:inset 0 -3px 0 #c0c0c0}
.hx-tabla td.borde-c{box-shadow:inset -3px 0 0 #c0c0c0}
.hx-tabla td.borde-f.borde-c{box-shadow:inset 0 -3px 0 #c0c0c0,inset -3px 0 0 #c0c0c0}
.hx-tabla td .des{position:relative;z-index:1;display:block;overflow:hidden;text-overflow:clip}
.hx-tabla td.sobra{overflow:visible}
.hx-tabla td.sobra .des{overflow:visible;white-space:nowrap}
.hx-tabla td.cur{outline:2px solid #1a73e8;outline-offset:-2px;z-index:6}
.hx-tabla td.luz{background-image:linear-gradient(rgba(26,115,232,.16),rgba(26,115,232,.16))!important}
.hx-tabla td.conf::after{content:"";position:absolute;right:0;top:0;border-style:solid;border-width:0 7px 7px 0;border-color:transparent #34a853 transparent transparent;z-index:2}
.hx-tabla td.vf{white-space:nowrap}
.hx-tabla td.vf .des{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:11.5px;color:#1e5bd6}
.hx-tabla td .dd{position:absolute;right:2px;top:50%;transform:translateY(-50%);font-size:9px;color:#5f6368;z-index:2}
.hx-tabla td .chk{display:inline-block;width:14px;height:14px;border:2px solid #5f6368;border-radius:3px;vertical-align:-3px;box-sizing:border-box}
.hx-tabla td .chk.si{background:#1a73e8;border-color:#1a73e8;position:relative}
.hx-tabla td .chk.si::after{content:"";position:absolute;left:3px;top:0;width:4px;height:8px;border:solid #fff;border-width:0 2px 2px 0;transform:rotate(45deg)}
.hx-tabla td.pvc{font-weight:700;background:#e8eaed}
.hx-tabla td.pvt{font-weight:700;background:#f1f3f4}
.hx-tabla td.pv::before{content:"";position:absolute;inset:0;border:1px dashed rgba(26,115,232,.35);pointer-events:none}
.hx-tabla td .mk{position:absolute;top:1px;right:1px;z-index:7;font:700 11px/14px Arial,sans-serif;min-width:14px;height:14px;border-radius:7px;text-align:center;color:#fff;padding:0 2px}
.hx-tabla td.m-bien{box-shadow:inset 0 0 0 2px #1e8e3e}.hx-tabla td.m-bien .mk{background:#1e8e3e}
.hx-tabla td.m-mal{box-shadow:inset 0 0 0 2px #d93025}.hx-tabla td.m-mal .mk{background:#d93025}
.hx-tabla td.m-nota{box-shadow:inset 0 0 0 2px #1a73e8}.hx-tabla td.m-nota .mk{background:#1a73e8}
.hx-graf{position:absolute;z-index:6;box-shadow:0 1px 3px rgba(60,64,67,.3);background:#fff;pointer-events:none}
.hx-graf svg{display:block;width:100%;height:100%}
.hx-lado{width:310px;flex:none;border-left:1px solid #dadce0;overflow:auto;background:#fff;font-size:.84rem}
.hx-lado[hidden]{display:none}
.hx-lado h4{margin:0;padding:10px 12px 6px;font-size:.72rem;letter-spacing:.5px;text-transform:uppercase;color:#5f6368}
.hx-it{display:block;width:100%;text-align:left;border:0;border-top:1px solid #f1f3f4;background:none;padding:8px 12px;font:inherit;color:#202124;cursor:pointer}
.hx-it:hover{background:#f1f3f4}
.hx-it b{display:block;font-size:.84rem}
.hx-it small{display:block;color:#5f6368;font-size:.76rem;margin-top:2px;word-break:break-word}
.hx-it .rg{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:.72rem;color:#1967d2;margin-left:6px;font-weight:600}
.hx-it .sw{display:inline-block;width:12px;height:12px;border-radius:3px;vertical-align:-2px;margin-right:6px;border:1px solid rgba(0,0,0,.15)}
.hx-nada{padding:6px 12px 10px;color:#80868b;font-size:.8rem}
.hx-aviso{margin:8px 12px;padding:8px 10px;border-radius:8px;background:#fef7e0;color:#7a4f01;font-size:.78rem;line-height:1.35}
.hx-pest{display:flex;gap:2px;align-items:flex-end;padding:0 8px;border-top:1px solid #dadce0;background:#f1f3f4;overflow-x:auto;flex:none}
.hx-pest button{border:0;background:none;padding:9px 16px;font:.84rem Arial,sans-serif;color:#3c4043;cursor:pointer;white-space:nowrap;border-radius:0 0 6px 6px}
.hx-pest button:hover{background:#e8eaed}
.hx-pest button.on{background:#fff;color:#1967d2;font-weight:700;box-shadow:0 -2px 0 #1a73e8 inset}
.hx-pest button .n{display:inline-block;margin-left:6px;font-size:.68rem;background:#d93025;color:#fff;border-radius:8px;padding:0 5px;font-weight:700}
.hx-pest button.oc{font-style:italic;color:#80868b}
.hx-pie{font-size:.72rem;color:#80868b;padding:6px 12px}
@media (max-width:760px){.hx-lado{position:absolute;right:0;top:0;bottom:0;z-index:20;box-shadow:-4px 0 12px rgba(0,0,0,.15);width:min(310px,88vw)}.hx-cuerpo{position:relative}}
`;
    document.head.appendChild(st);
  }

  /* ---------------- montar la vista ---------------- */
  function montar(cont, libro, op) {
    op = op || {};
    ponerCss();
    const marcas = op.marcas || [];
    const editable = !!op.editable;
    const S = { hoja: 0, sel: null, verF: false, marcarF: false, es: true, zoom: 1, lado: innerWidth > 900 };
    const raiz = el("div", "hx");
    // barra superior
    const barra = el("div", "hx-barra");
    const dirBox = el("span", "hx-dir", "—");
    const fx = el("div", "hx-fx"); const fxI = el("i", "", "fx"), fxT = el("span", "vacio", "Haz clic en una celda para ver su fórmula o su valor");
    fx.append(fxI, fxT);
    const bt = (txt, tit, fn, cls) => { const b = el("button", "hx-bt" + (cls ? " " + cls : ""), txt); b.type = "button"; b.title = tit; b.onclick = fn; return b; };
    const bVerF = bt("Ver fórmulas", "Muestra la fórmula dentro de cada celda (como Ctrl+` en Sheets)", () => { S.verF = !S.verF; bVerF.classList.toggle("on", S.verF); pintar(); });
    const bMarcarF = bt("Señalar fórmulas", "Pone un triángulo verde en las celdas que tienen fórmula", () => { S.marcarF = !S.marcarF; bMarcarF.classList.toggle("on", S.marcarF); pintar(); });
    const bEs = bt("ES", "Nombres de funciones en español o en inglés", () => { S.es = !S.es; bEs.textContent = S.es ? "ES" : "EN"; mostrarSel(); if (S.verF) pintar(); });
    const bMenos = bt("−", "Alejar", () => { S.zoom = Math.max(.5, S.zoom - .1); tabla.style.zoom = S.zoom; colocarGraficos(); });
    const bMas = bt("+", "Acercar", () => { S.zoom = Math.min(2, S.zoom + .1); tabla.style.zoom = S.zoom; colocarGraficos(); });
    const bLado = bt("Resumen", "Lo que tiene cada hoja: formato condicional, desplegables, tabla dinámica, gráficos…", () => { S.lado = !S.lado; lado.hidden = !S.lado; bLado.classList.toggle("on", S.lado); });
    bLado.classList.toggle("on", S.lado);
    const marcar = el("div", "hx-marcar"); marcar.hidden = true;
    const mBien = bt("✓", "Marcar esta celda como correcta", () => ponerMarca("bien"), "ok");
    const mMal = bt("✗", "Marcar esta celda como incorrecta", () => ponerMarca("mal"), "mal");
    const mNota = bt("💬 Comentar", "Escribir un comentario en esta celda (el alumno lo verá al devolver)", () => ponerMarca("nota"), "nota");
    const mQuitar = bt("Quitar", "Quitar la marca de esta celda", () => quitarMarca());
    marcar.append(mBien, mMal, mNota, mQuitar);
    barra.append(dirBox, fx);
    if (editable) barra.append(marcar);
    barra.append(bVerF, bMarcarF, bEs, bMenos, bMas, bLado);
    // cuerpo
    const cuerpo = el("div", "hx-cuerpo");
    const scroll = el("div", "hx-scroll");
    const tabla = el("table", "hx-tabla");
    scroll.append(tabla);
    const lado = el("aside", "hx-lado"); lado.hidden = !S.lado;
    cuerpo.append(scroll, lado);
    const pest = el("div", "hx-pest");
    raiz.append(barra, cuerpo, pest);
    cont.replaceChildren(raiz);

    // primera hoja visible que no sea instrucciones vacías
    S.hoja = Math.max(0, libro.hojas.findIndex(h => !h.oculta));

    let tds = {};                                    // ref → td
    let cfEst = {};
    let grafEls = [];
    let colIzq = [], filaTop = [];
    const hojaAct = () => libro.hojas[S.hoja];

    function pestanas() {
      pest.replaceChildren();
      libro.hojas.forEach((h, i) => {
        const b = el("button", (i === S.hoja ? "on" : "") + (h.oculta ? " oc" : ""), h.nombre + (h.oculta ? " (oculta)" : ""));
        b.type = "button";
        const n = marcas.filter(m => m.h === h.nombre).length;
        if (n) b.append(el("span", "n", String(n)));
        b.onclick = () => { S.hoja = i; S.sel = null; pintar(); resumen(); pestanas(); mostrarSel(); scroll.scrollTo(0, 0); };
        pest.appendChild(b);
      });
    }

    function estiloCelda(h, ref, r, c, cel) {
      const est = libro.est;
      let s = cel && cel.s != null ? est.xf[cel.s] : null;
      if (!s && h.estiloFila && h.estiloFila[r] != null) s = est.xf[h.estiloFila[r]];
      if (!s && h.estiloCol && h.estiloCol[c] != null) s = est.xf[h.estiloCol[c]];
      return Object.assign({}, s || {}, cfEst[ref] || {});
    }

    function textoDe(cel) {
      if (!cel) return "";
      if (S.verF && cel.f) return "=" + (S.es ? formulaEs(cel.f) : limpiarFormula(cel.f));
      if (cel.t === "b") return cel.v ? (S.es ? "VERDADERO" : "TRUE") : (S.es ? "FALSO" : "FALSE");
      if (cel.w != null) return cel.w;
      return cel.v == null ? "" : String(cel.v);
    }

    function pintar() {
      const h = hojaAct();
      cfEst = aplicarCF(libro, h);
      const marcasH = {}; marcas.filter(m => m.h === h.nombre).forEach(m => marcasH[m.c] = m);
      let nR = Math.min(MAX_FILAS, Math.max(h.maxR + 1, h.fijas.f) + 3), nC = Math.min(MAX_COLS, Math.max(h.maxC + 1, h.fijas.c) + 2);
      h.graficos.forEach(g => { const a = g.ancla; if (a.a) { nR = Math.max(nR, Math.min(MAX_FILAS, a.a.r + 2)); nC = Math.max(nC, Math.min(MAX_COLS, a.a.c + 2)); }
        else if (a.de) { nR = Math.max(nR, Math.min(MAX_FILAS, a.de.r + 2 + Math.ceil((a.ext ? a.ext.h : 300) / h.altoDef))); nC = Math.max(nC, Math.min(MAX_COLS, a.de.c + 1 + Math.ceil((a.ext ? a.ext.w : 400) / h.anchoDef))); } });
      nR = Math.max(nR, 20); nC = Math.max(nC, 8);
      h.recorte = h.maxR + 1 > MAX_FILAS || h.maxC + 1 > MAX_COLS;
      const ancho = c => h.colOculta[c] ? 0 : (h.anchos[c] != null ? h.anchos[c] : h.anchoDef);
      const alto = r => h.filaOculta[r] ? 0 : (h.altos[r] != null ? h.altos[r] : h.altoDef);
      // combinadas
      const cubierta = {}, combo = {};
      h.merges.forEach(m => { combo[dir(m.s.r, m.s.c)] = m; for (let r = m.s.r; r <= m.e.r; r++) for (let c = m.s.c; c <= m.e.c; c++) if (r !== m.s.r || c !== m.s.c) cubierta[dir(r, c)] = 1; });
      tabla.className = "hx-tabla" + (h.rejilla ? " rej" : "");
      tabla.replaceChildren();
      tds = {};
      const cg = el("colgroup"); const c0 = el("col"); c0.style.width = "46px"; cg.append(c0);
      colIzq = [46];
      for (let c = 0; c < nC; c++) { const k = el("col"); k.style.width = ancho(c) + "px"; cg.append(k); colIzq.push(colIzq[c] + ancho(c)); }
      tabla.style.width = colIzq[nC] + "px";
      tabla.append(cg);
      const thead = el("thead"), trh = el("tr"); const esq = el("th", "fn"); esq.style.height = "22px"; trh.append(esq);
      for (let c = 0; c < nC; c++) { const th = el("th", "", colLetra(c)); th.dataset.c = c; if (h.colOculta[c]) th.style.fontSize = "0"; trh.append(th); }
      thead.append(trh); tabla.append(thead);
      const tb = el("tbody");
      filaTop = [22];
      const filasFijas = h.fijas.f, colsFijas = h.fijas.c;
      for (let r = 0; r < nR; r++) {
        const tr = el("tr"); const hgt = alto(r);
        if (h.filaOculta[r]) tr.style.display = "none"; else tr.style.height = hgt + "px";
        const th = el("th", "fn", String(r + 1)); th.dataset.r = r; tr.append(th);
        for (let c = 0; c < nC; c++) {
          const ref = dir(r, c);
          if (cubierta[ref]) continue;
          const cel = h.celdas[ref], td = el("td");
          td.dataset.r = r; td.dataset.c = c;
          const m = combo[ref];
          if (m) { td.colSpan = Math.min(m.e.c, nC - 1) - c + 1; td.rowSpan = Math.min(m.e.r, nR - 1) - r + 1; }
          const s = estiloCelda(h, ref, r, c, cel);
          const st = td.style;
          const fondo = s.bg || (cel && cel.bgSJ) || null;
          if (fondo) st.background = fondo;
          if (s.barra) st.background = `linear-gradient(90deg, ${s.barra}99 ${s.pct}%, ${fondo || "transparent"} ${s.pct}%)`;
          if (s.color) st.color = s.color;
          if (s.b) st.fontWeight = "700";
          if (s.i) st.fontStyle = "italic";
          if (s.u || s.s) st.textDecoration = [s.u ? "underline" : "", s.s ? "line-through" : ""].join(" ").trim();
          if (s.sz) st.fontSize = Math.round(s.sz * 4 / 3) + "px";
          if (s.ff && !/^(Arial|Calibri)$/i.test(s.ff)) st.fontFamily = `"${s.ff}", Arial, sans-serif`;
          if (s.bo) { if (s.bo.left) st.borderLeft = s.bo.left; if (s.bo.right) st.borderRight = s.bo.right; if (s.bo.top) st.borderTop = s.bo.top; if (s.bo.bottom) st.borderBottom = s.bo.bottom; }
          const va = s.va === "top" ? "top" : s.va === "center" ? "middle" : "bottom"; st.verticalAlign = va;
          let ha = s.ha;
          if (!ha || ha === "general") ha = cel && (cel.t === "n" || cel.t === "d") && !(S.verF && cel.f) ? "right" : cel && cel.t === "b" ? "center" : cel && cel.t === "e" ? "center" : "left";
          if (ha === "centerContinuous" || ha === "fill") ha = "center";
          if (ha === "justify" || ha === "distributed") ha = "left";
          st.textAlign = ha;
          if (s.ind) st.paddingLeft = (3 + s.ind * 9) + "px";
          if (s.wrap) td.classList.add("wrap");
          const des = el("span", "des");
          if (esCasilla(cel) && !S.verF) { const k = el("i", "chk" + (cel.v ? " si" : "")); des.append(k); }
          else des.textContent = textoDe(cel);
          if (cel && cel.link) { des.style.color = "#1155cc"; des.style.textDecoration = "underline"; }
          td.append(des);
          // texto que se desborda a las celdas vacías de la derecha (como en Sheets/Excel)
          if (!s.wrap && !m && ha === "left" && des.textContent && !(cel && cel.t === "n")) {
            let w = ancho(c), k = c + 1;
            while (k < nC && w < 2000) { const x = h.celdas[dir(r, k)]; if ((x && x.v !== undefined && x.v !== "") || cubierta[dir(r, k)] || combo[dir(r, k)]) break; w += ancho(k); k++; }
            if (k > c + 1) { td.classList.add("sobra"); des.style.width = (w - 6) + "px"; }
          }
          if (cel && cel.f) { td.classList.add("tf"); if (S.marcarF) td.classList.add("conf"); if (S.verF) td.classList.add("vf"); }
          if (cel && cel.pv) td.classList.add("pv", cel.pv === "cab" ? "pvc" : cel.pv === "total" ? "pvt" : "pvd");
          if (h.dv.some(v => v.tipo === "list" && v.rangos.some(R => dentro(R, r, c)))) td.append(el("span", "dd", "▼"));
          const mk = marcasH[ref];
          if (mk) { td.classList.add("m-" + mk.t); const b = el("span", "mk", mk.t === "bien" ? "✓" : mk.t === "mal" ? "✗" : "💬"); if (mk.txt) td.title = mk.txt; td.append(b); }
          if (cel && cel.com && !mk) td.title = cel.com;
          if (r < filasFijas || c < colsFijas) td.classList.add("fija");
          if (filasFijas && r === filasFijas - 1) td.classList.add("borde-f");
          if (colsFijas && c === colsFijas - 1) td.classList.add("borde-c");
          tds[ref] = td; tr.append(td);
        }
        tb.append(tr);
        filaTop.push(filaTop[r] + (h.filaOculta[r] ? 0 : hgt));
      }
      tabla.append(tb);
      // posiciones fijas (sticky) de filas/columnas inmovilizadas
      requestAnimationFrame(() => {
        if (filasFijas || colsFijas) {
          const trs = tb.children;
          let top = trh.offsetHeight; const tops = [];
          for (let r = 0; r < filasFijas && r < trs.length; r++) { tops.push(top); top += trs[r].offsetHeight; }
          const lefts = []; let left = 46; for (let c = 0; c < colsFijas; c++) { lefts.push(left); left += ancho(c); }
          Object.values(tds).forEach(td => { if (!td.classList.contains("fija")) return; const r = Number(td.dataset.r), c = Number(td.dataset.c);
            if (r < filasFijas) td.style.top = tops[r] + "px"; if (c < colsFijas) td.style.left = lefts[c] + "px"; if (r < filasFijas && c < colsFijas) td.style.zIndex = 3; });
        }
        colocarGraficos();
      });
      // gráficos encima de la cuadrícula
      grafEls.forEach(x => x.remove()); grafEls = [];
      h.graficos.forEach(g => { const d = el("div", "hx-graf"); d._g = g; scroll.append(d); grafEls.push(d); });
      if (S.sel) marcarSel();
    }

    function colocarGraficos() {
      const trs = tabla.tBodies[0] ? tabla.tBodies[0].children : [];
      const topDe = r => { let y = tabla.tHead ? tabla.tHead.offsetHeight : 22; for (let i = 0; i < r && i < trs.length; i++) y += trs[i].offsetHeight; return y; };
      grafEls.forEach(d => {
        const g = d._g, a = g.ancla;
        let x, y, w, hh;
        if (a.de) { x = colIzq[Math.min(a.de.c, colIzq.length - 1)] + a.de.co; y = topDe(a.de.r) + a.de.ro; }
        else if (a.pos) { x = 46 + a.pos.x; y = 22 + a.pos.y; } else { x = 60; y = 40; }
        if (a.a) { w = colIzq[Math.min(a.a.c, colIzq.length - 1)] + a.a.co - x; hh = topDe(a.a.r) + a.a.ro - y; }
        else if (a.ext) { w = a.ext.w; hh = a.ext.h; } else { w = 480; hh = 300; }
        w = Math.max(160, w); hh = Math.max(110, hh);
        const z = S.zoom;
        Object.assign(d.style, { left: x * z + "px", top: y * z + "px", width: w * z + "px", height: hh * z + "px" });
        if (d._w !== w || d._h !== hh) { d.replaceChildren(svgGrafico(g, Math.round(w), Math.round(hh))); d._w = w; d._h = hh; }
      });
    }

    function marcarSel() {
      tabla.querySelectorAll(".cur, th.sel").forEach(x => x.classList.remove("cur", "sel"));
      if (!S.sel) return;
      const td = tds[S.sel]; if (td) td.classList.add("cur");
      const p = parseDir(S.sel);
      const thc = tabla.querySelector(`thead th[data-c="${p.c}"]`), thr = tabla.querySelector(`tbody th[data-r="${p.r}"]`);
      if (thc) thc.classList.add("sel"); if (thr) thr.classList.add("sel");
    }

    function mostrarSel() {
      const h = hojaAct();
      if (!S.sel) { dirBox.textContent = "—"; fxT.className = "vacio"; fxT.textContent = "Haz clic en una celda para ver su fórmula o su valor"; marcar.hidden = true; return; }
      const cel = h.celdas[S.sel], p = parseDir(S.sel);
      dirBox.textContent = S.sel;
      const partes = [];
      if (cel && cel.f) partes.push("=" + (S.es ? formulaEs(cel.f) : limpiarFormula(cel.f)) + (cel.F ? `   (fórmula matricial ${cel.F})` : ""));
      else if (cel && cel.pv) partes.push((cel.w || "") + "   ← calculado de la tabla dinámica");
      else if (esCasilla(cel)) partes.push(cel.v ? "☑ Casilla marcada (VERDADERO)" : "☐ Casilla sin marcar (FALSO)");
      else if (cel && cel.v !== undefined && cel.v !== "") partes.push(cel.t === "n" && cel.w !== String(cel.v) ? `${cel.v}   (se ve: ${cel.w})` : String(cel.w != null ? cel.w : cel.v));
      if (cel && cel.f && cel.v !== undefined) partes.push("→ resultado: " + (cel.t === "b" ? (cel.v ? "VERDADERO" : "FALSO") : (cel.w != null ? cel.w : cel.v)));
      h.dv.filter(v => v.rangos.some(R => dentro(R, p.r, p.c))).forEach(v => { const d = describirDV(v); partes.push(`▼ ${d.titulo}: ${d.detalle}`); });
      h.cf.filter(rule => rule.rangos.some(R => dentro(R, p.r, p.c))).forEach(rule => partes.push("🎨 Formato condicional: " + describirCF(rule)));
      const mk = marcas.find(m => m.h === h.nombre && m.c === S.sel);
      if (mk) partes.push((mk.t === "bien" ? "✓ Marcada como correcta" : mk.t === "mal" ? "✗ Marcada como incorrecta" : "💬 Comentario") + (mk.txt ? ": " + mk.txt : ""));
      if (cel && cel.com) partes.push("🗨 Nota en la celda: " + cel.com);
      fxT.className = partes.length ? "" : "vacio";
      fxT.textContent = partes.length ? partes.join("\n") : "Celda vacía";
      marcar.hidden = false;
      mQuitar.disabled = !mk;
    }

    function seleccionar(ref) { S.sel = ref; marcarSel(); mostrarSel(); }
    tabla.addEventListener("click", e => {
      const td = e.target.closest("td"); if (!td || !tabla.contains(td)) return;
      seleccionar(dir(Number(td.dataset.r), Number(td.dataset.c)));
    });
    raiz.tabIndex = -1;
    raiz.addEventListener("keydown", e => {
      if (!S.sel || /^(INPUT|TEXTAREA)$/.test(e.target.tagName)) return;
      const p = parseDir(S.sel), mv = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key];
      if (mv) { e.preventDefault(); const r = Math.max(0, p.r + mv[0]), c = Math.max(0, p.c + mv[1]); seleccionar(dir(r, c)); const td = tds[dir(r, c)]; if (td) td.scrollIntoView({ block: "nearest", inline: "nearest" }); }
      else if (editable && e.key === "1") ponerMarca("bien");
      else if (editable && e.key === "2") ponerMarca("mal");
    });

    function ponerMarca(t) {
      if (!S.sel || !editable) return;
      const h = hojaAct();
      let m = marcas.find(x => x.h === h.nombre && x.c === S.sel);
      let txt = m ? m.txt || "" : "";
      if (t === "nota") { const r = prompt("Comentario para el alumno en la celda " + S.sel + ":", txt); if (r === null) return; txt = r.trim(); if (!txt) return; }
      if (m) Object.assign(m, { t, txt }); else marcas.push({ id: Math.random().toString(36).slice(2, 9), h: h.nombre, c: S.sel, t, txt });
      if (op.alCambiar) op.alCambiar();
      pintar(); mostrarSel(); pestanas(); resumen();
    }
    function quitarMarca() {
      const h = hojaAct(), k = marcas.findIndex(x => x.h === h.nombre && x.c === S.sel);
      if (k < 0) return;
      marcas.splice(k, 1);
      if (op.alCambiar) op.alCambiar();
      pintar(); mostrarSel(); pestanas(); resumen();
    }

    function iluminar(R) {
      tabla.querySelectorAll("td.luz").forEach(x => x.classList.remove("luz"));
      (Array.isArray(R) ? R : [R]).forEach(rg => { for (let r = rg.s.r; r <= rg.e.r; r++) for (let c = rg.s.c; c <= rg.e.c; c++) { const td = tds[dir(r, c)]; if (td) td.classList.add("luz"); } });
      const prim = Array.isArray(R) ? R[0] : R;
      if (prim) { seleccionar(dir(prim.s.r, prim.s.c)); const td = tds[dir(prim.s.r, prim.s.c)]; if (td) td.scrollIntoView({ block: "center", inline: "nearest", behavior: "smooth" }); }
    }
    function irA(hojaNombre, ref) {
      const i = libro.hojas.findIndex(h => h.nombre === hojaNombre);
      if (i >= 0 && i !== S.hoja) { S.hoja = i; pintar(); pestanas(); resumen(); }
      const R = parseRango(ref); if (R) requestAnimationFrame(() => iluminar(R));
    }

    function resumen() {
      const h = hojaAct();
      lado.replaceChildren();
      const sec = (t) => lado.append(el("h4", "", t));
      const item = (titulo, detalle, rg, accion, sw) => {
        const b = el("button", "hx-it"); b.type = "button";
        const t = el("b"); if (sw) { const s = el("span", "sw"); s.style.background = sw; t.append(s); } t.append(titulo);
        if (rg) t.append(el("span", "rg", rg));
        b.append(t); if (detalle) b.append(el("small", "", detalle));
        if (accion) b.onclick = accion;
        lado.append(b);
      };
      const nada = t => lado.append(el("div", "hx-nada", t));
      // marcas
      const mks = marcas.filter(m => m.h === h.nombre);
      if (editable || mks.length) {
        sec(editable ? `Tus marcas en esta hoja (${mks.length})` : `Marcas de tu docente (${mks.length})`);
        if (!mks.length) nada("Selecciona una celda y usa ✓ ✗ 💬 de la barra (teclas 1 y 2 para ✓ y ✗).");
        mks.slice().sort((a, b) => { const A = parseDir(a.c), B = parseDir(b.c); return A.r - B.r || A.c - B.c; })
          .forEach(m => item((m.t === "bien" ? "✓ Correcto" : m.t === "mal" ? "✗ Incorrecto" : "💬 Comentario"), m.txt || "", m.c, () => irA(h.nombre, m.c)));
      }
      sec("Esta hoja");
      let n = 0;
      if (h.fijas.f || h.fijas.c) { n++; item("❄ Inmovilizado", [h.fijas.f ? `${h.fijas.f} fila${h.fijas.f > 1 ? "s" : ""}` : "", h.fijas.c ? `${h.fijas.c} columna${h.fijas.c > 1 ? "s" : ""}` : ""].filter(Boolean).join(" y "), null,
        () => iluminar({ s: { r: 0, c: 0 }, e: { r: Math.max(0, h.fijas.f - 1), c: h.fijas.c ? h.fijas.c - 1 : Math.max(0, h.maxC) } })); }
      h.cf.forEach(rule => { n++; const sw = rule.estilo ? rule.estilo.bg || rule.estilo.color : rule.escala ? rule.escala.colores[rule.escala.colores.length - 1] : rule.barra;
        const det = rule.estilo ? [rule.estilo.bg ? "relleno" : "", rule.estilo.color ? "texto de color" : "", rule.estilo.b ? "negrita" : ""].filter(Boolean).join(", ") : "";
        item("🎨 " + describirCF(rule), det ? "Aplica: " + det : "", rule.rangos.map(textoRango).join(" "), () => iluminar(rule.rangos), sw); });
      h.dv.forEach(v => { n++; const d = describirDV(v); item("▼ " + d.titulo, d.detalle, v.rangos.map(textoRango).join(" "), () => iluminar(v.rangos)); });
      // casillas
      const cas = Object.keys(h.celdas).filter(k => esCasilla(h.celdas[k]));
      if (cas.length) {
        n++;
        const marc = cas.filter(k => h.celdas[k].v);
        const nombres = marc.slice(0, 12).join(", ") + (marc.length > 12 ? "…" : "");
        const ps = cas.map(parseDir), R = { s: { r: Math.min(...ps.map(p => p.r)), c: Math.min(...ps.map(p => p.c)) }, e: { r: Math.max(...ps.map(p => p.r)), c: Math.max(...ps.map(p => p.c)) } };
        item(`☑ Casillas: ${marc.length} marcadas de ${cas.length}`, marc.length ? "Marcadas: " + nombres : "", textoRango(R), () => iluminar(marc.length ? marc.map(parseRango) : R));
      }
      h.pivots.forEach(pv => { n++;
        const filas = pv.filas.map(f => (pv.campos[f] || {}).nombre).join(", ");
        const cols = pv.columnas.map(f => (pv.campos[f] || {}).nombre).join(", ");
        const filt = pv.filtros.map(f => (pv.campos[f] || {}).nombre).join(", ");
        item("📊 Tabla dinámica", [pv.origen ? `Datos: ${pv.origen.hoja ? pv.origen.hoja + "!" : ""}${pv.origen.ref || pv.origen.nombre || ""}` : "",
          filas ? "Filas: " + filas : "", cols ? "Columnas: " + cols : "", filt ? "Filtros: " + filt : "", "Valores: " + (pv.nombresDatos || []).join(" · "),
          pv.calculada ? "(Google Sheets no guarda el resultado en el .xlsx: aquí se calculó con sus datos)" : ""].filter(Boolean).join("\n"),
          pv.ubicacion, pv.ubicacion ? () => iluminar(parseRango(pv.ubicacion)) : null); });
      h.graficos.forEach(g => { n++;
        const refs = g.series.map(s => [s.cat && s.cat.ref, s.val && s.val.ref].filter(Boolean).join(" y ")).filter(Boolean).join(" · ");
        item(`📈 Gráfico ${g.tipo}${g.tipo === "barras" ? (g.dir === "bar" ? " horizontales" : " (columnas)") : ""}`, (g.titulo ? `«${g.titulo}»\n` : "Sin título\n") + (refs ? "Datos: " + refs : ""), null,
          () => { const d = grafEls.find(x => x._g === g); if (d) d.scrollIntoView({ block: "center", behavior: "smooth" }); }); });
      if (h.imagenes) { n++; item(`🖼 ${h.imagenes} imagen${h.imagenes > 1 ? "es" : ""}`, "", null, null); }
      h.tablas.forEach(t => { n++; item("▦ Tabla con formato: " + t.nombre, t.estilo, t.ref, () => iluminar(parseRango(t.ref))); });
      if (h.filtro) { n++; item("⏷ Filtro", "", h.filtro, () => iluminar(parseRango(h.filtro))); }
      const nf = Object.values(h.celdas).filter(c => c.f).length;
      if (nf) { n++; item(`ƒ ${nf} celda${nf > 1 ? "s" : ""} con fórmula`, "Pulsa para señalarlas en verde", null, () => { if (!S.marcarF) bMarcarF.click(); }); }
      if (h.merges.length) { n++; item(`⊞ ${h.merges.length} combinación${h.merges.length > 1 ? "es" : ""} de celdas`, h.merges.slice(0, 6).map(textoRango).join(", ") + (h.merges.length > 6 ? "…" : ""), null, () => iluminar(h.merges)); }
      if (!n) nada("Sin formato condicional, desplegables, gráficos ni fórmulas.");
      // celdas "Nota"
      const notas = [];
      Object.keys(h.celdas).forEach(k => { const c = h.celdas[k]; if (typeof c.v === "string" && /^\s*(nota|puntaje|total)\s*(final)?\s*:?\s*$/i.test(c.v)) {
        const p = parseDir(k), vals = [];
        for (let x = p.c + 1; x <= p.c + 4; x++) { const y = h.celdas[dir(p.r, x)]; if (y && typeof y.v === "number") vals.push(`${dir(p.r, x)} = ${y.w || y.v}`); }
        if (vals.length) notas.push({ k, t: c.v.trim(), vals });
      } });
      if (notas.length) { sec("Puntajes que calcula el archivo"); notas.forEach(x => item(x.t, x.vals.join(" · "), x.k, () => irA(h.nombre, x.k))); }
      if (h.recorte) lado.append(el("div", "hx-aviso", `La hoja es grande: se muestran las primeras ${MAX_FILAS} filas y ${MAX_COLS} columnas.`));
      if (libro.esXlsx && h.dv.some(v => v.tipo === "list"))
        lado.append(el("div", "hx-aviso", "Ojo: los colores de los desplegables («chips») de Google Sheets no se guardan en el .xlsx. Para verlos, usa «Abrir en Google Sheets» o pide el enlace."));
      if (!libro.esXlsx) lado.append(el("div", "hx-aviso", "Archivo .xls/.ods: se ven valores, fórmulas y colores básicos (sin formato condicional ni gráficos)."));
      lado.append(el("div", "hx-pie", "Clic en un elemento para señalarlo en la hoja."));
    }

    pintar(); pestanas(); resumen(); mostrarSel();
    return {
      destruir() { cont.replaceChildren(); },
      irA,
      repintar() { pintar(); pestanas(); resumen(); mostrarSel(); }
    };
  }

  window.Hoja = { cargar, leer, montar, formulaEs, evaluar, _parseDir: parseDir };
})();
