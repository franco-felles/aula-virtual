/* Clave de revisión de m1ec3.html (solo la carga la vista del docente).
   Cada pregunta: items = partes que el docente marca ✓ / ✗ con su puntaje.
   auto(r) = sugerencia para las partes cerradas: true (bien), false (mal) o null (la decide el docente).
   Usa las constantes de la página (PERI, MEM, LG, CV, MK, MK_OK, SEP, FCH, ERR). Total: 20 puntos. */
(function () {
  // quita espacios fuera de las comillas, pasa a mayúsculas y acepta ; como separador de argumentos
  const nf = f => String(f || "").trim().split(/("[^"]*")/).map((p, i) => i % 2 ? p.toUpperCase() : p.replace(/\s+/g, "").replace(/;/g, ",").toUpperCase()).join("").replace(/[“”]/g, '"');
  const num = v => String(v || "").trim().replace(",", ".");
  const tiene = (v, re) => re.test(String(v || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase());
  const SPLIT_OK = ['=SPLIT(A2,"/")', '=SPLIT(A3,"-")', '=SPLIT(A4,";")', '=SPLIT(A5,"|")', '=SPLIT(A6," ")'];
  const ERR_OK = ['Faltan las comillas en Fiebre: =SI(B2>=38,"Fiebre","Normal")', 'Falta el punto en el nombre: =CONTAR.SI(E2:E9,"Alto")',
                  'Falta cerrar el paréntesis: =SI(B2>=38,"Fiebre","Normal")', 'Falta el criterio (qué contar): por ejemplo =CONTAR.SI(C2:C9,"Estable")'];

  window.EC_REV = {
    q1: { items: [
      { t: "=MAX(C2,C5,C7)", pts: 0.5, esp: "signo igual · nombre de la función · paréntesis · argumentos (celdas) · comas que separan" },
      { t: "=PROMEDIO(B2:B4,B6:B7)", pts: 0.5, esp: "signo igual · nombre de la función · paréntesis · argumentos (rangos: los dos puntos = «hasta») · coma" }] },

    q2: { items: PERI.map((p, i) => ({ t: p, pts: 0.2, esp: PERI_OK[i] + " (y un porqué coherente)",
      auto: r => r["t" + i] === PERI_OK[i] ? null : false })) },

    q3: { items: MEM.map(m => ({ t: m[0] + ") " + m[1].slice(0, 70) + (m[1].length > 70 ? "…" : ""), pts: 0.2, esp: m[2] === "ram" ? "RAM" : "Disco",
      auto: r => r[m[0]] === m[2] })) },

    q4: { items: [{ t: "Diferencia entre buscador y navegador", pts: 1,
      esp: "Navegador: programa para abrir páginas web (Chrome, Firefox, Edge). Buscador: página que encuentra información con palabras (Google, Bing); se abre dentro del navegador." }] },

    q5: { items: LG.map(l => ({ t: l[1], pts: 0.1, esp: l[2] === "nav" ? "Navegador" : "Buscador", auto: r => r[l[0]] === l[2] })) },

    q6: { items: CV.map((c, i) => [c, i]).filter(([c]) => c[2]).map(([c, i]) => ({ t: "Marcó: " + c[1], pts: 0.2, esp: "Debe marcarlo (no va en un CV)", auto: r => !!r[i] })),
      nota: r => { const mal = CV.filter((c, i) => r[i] && !c[2]).map(c => c[1]); return mal.length ? "Además marcó datos que SÍ van en el CV: " + mal.join(" | ") + ". Puedes quitar un ✓ por cada uno." : ""; } },

    q7: { items: [
      { t: 'a) =SI(B2>=38,"Fiebre","Normal")', pts: 0.4, esp: "Si B2 es mayor o igual que 38, entonces «Fiebre»; de lo contrario, «Normal»." },
      { t: 'b) =SI(E2="Alto","Usar barandas","Vigilar")', pts: 0.4, esp: "Si E2 es igual a «Alto», entonces «Usar barandas»; de lo contrario, «Vigilar»." },
      { t: 'c) =SI(F2<>"Pendiente","Listo","Pendiente")', pts: 0.4, esp: "Si F2 es diferente de «Pendiente», entonces «Listo»; de lo contrario, «Pendiente»." }] },

    q8: { items: [
      { t: "a) Saturación < 90", pts: 0.5, esp: '=SI(C2<90,"Oxígeno","Ok")', auto: r => nf(r.r0) === nf('=SI(C2<90,"Oxígeno","Ok")') ? true : null },
      { t: "b) Grupo O+", pts: 0.5, esp: '=SI(D2="O+","Donante","Revisar")', auto: r => nf(r.r1) === nf('=SI(D2="O+","Donante","Revisar")') ? true : null }] },

    q9: { items: [
      { t: "1 (B2>=38)", pts: 0.3, esp: "Prueba lógica: la condición que se evalúa" },
      { t: '2 ("Fiebre")', pts: 0.3, esp: "Valor si es verdadero: lo que sale si se cumple" },
      { t: '3 ("Normal")', pts: 0.3, esp: "Valor si es falso: lo que sale si no se cumple" }] },

    q10: { items: [{ t: "Importancia del =", pts: 0.5, esp: "El = avisa que es una fórmula para calcular. Sin el =, Sheets lo toma como texto y lo muestra tal cual, sin calcular." }] },

    q11: { items: MK.filter(([n]) => n !== 9).map(([n]) => ({ t: "Número " + n, pts: 0.1, esp: MK_OK[n], auto: r => r[n] === MK_OK[n] })) },

    q12: { items: [
      { t: "=CONTAR(B2:B7)", pts: 0.4, esp: "4: solo cuenta números («pendiente» es texto y B6 está vacía)", auto: r => num(r.a) === "4" ? null : false },
      { t: "=CONTARA(B2:B7)", pts: 0.4, esp: "5: cuenta todo lo que no está vacío (también «pendiente»)", auto: r => num(r.b) === "5" ? null : false }] },

    q13: { items: [
      { t: "Fórmula", pts: 0.3, esp: '=CONTAR.SI(C2:C9,"Estable") (también vale con la celda del criterio)', auto: r => /^=(CONTAR\.SI|COUNTIF)\(C2:C9,"ESTABLE"\)$/.test(nf(r.f).replace(/"[^"]*"/, m => m.toUpperCase())) ? true : null },
      { t: "Resultado", pts: 0.3, esp: "4", auto: r => num(r.r) === "4" }] },

    q14: { items: [{ t: "Función que filtra los datos iguales", pts: 0.5, esp: "UNIQUE", auto: r => r.r === "UNIQUE" }] },

    q15: { items: SEP.map((s, i) => ({ t: "A" + (i + 2) + "  " + s[0], pts: 0.2, esp: SPLIT_OK[i], auto: r => nf(r["r" + i]) === nf(SPLIT_OK[i]) ? true : null })) },

    q16: { items: [
      { t: "a) Paso a paso", pts: 0.5, esp: "=TRANSPONER(A1:E1) en una celda vacía (p. ej. A3), o copiar y Pegado especial → Transpuesto" },
      { t: "b) Ejemplo de uso", pts: 0.3, esp: "Un caso real coherente (turnos, días, pacientes que están en fila y se necesitan en columna)" }] },

    q17: { items: [
      { t: "a) Paso a paso", pts: 0.5, esp: "Seleccionar la columna → Insertar → Desplegable → escribir Estable, Observación, Crítico → Listo" },
      { t: "b) Ventaja", pts: 0.3, esp: "Todos escriben igual: sin errores de tipeo ni espacios; CONTAR.SI y UNIQUE cuentan bien; es más rápido" }] },

    q18: { items: [
      { t: "a) Insertar los cuadritos", pts: 0.3, esp: "Seleccionar D2:D9 → Insertar → Casilla de verificación" },
      { t: "b) Valores", pts: 0.3, esp: "Marcada = VERDADERO · sin marcar = FALSO" },
      { t: "c) =CONTAR.SI(D2:D9,VERDADERO)", pts: 0.3, esp: "3", auto: r => num(r.c) === "3" }] },

    q19: { items: [
      { t: "Eligió =UNIQUE(D2:D9)", pts: 0.3, esp: "Sí", auto: r => !!r[0] },
      { t: "Eligió =CONTAR.SI(D2:D9,F2)", pts: 0.3, esp: "Sí", auto: r => !!r[2] },
      { t: "¿En qué celda va cada una?", pts: 0.4, esp: "UNIQUE en F2 (derrama hacia abajo) · CONTAR.SI en G2 y se arrastra hasta G5" }],
      nota: r => { const mal = FCH.filter((f, i) => r[i] && !f[1]).map(f => f[0]); return mal.length ? "También eligió fórmulas que no se usaron: " + mal.join("  ") : ""; } },

    q20: { items: ERR.map((f, i) => ({ t: f, pts: 0.25, esp: ERR_OK[i] })) },

    q21: { items: [
      { t: "a) Fórmula para G2", pts: 0.5, esp: '=SI(C2="Crítico","Avisar al médico","Seguir control")',
        auto: r => nf(r.f).normalize("NFD").replace(/[̀-ͯ]/g, "") === nf('=SI(C2="Crítico","Avisar al médico","Seguir control")').normalize("NFD").replace(/[̀-ͯ]/g, "") ? true : null },
      { t: "b) Jorge Díaz", pts: 0.2, esp: "Avisar al médico", auto: r => tiene(r.j, /avisar/) },
      { t: "c) Ana Torres", pts: 0.2, esp: "Seguir control", auto: r => tiene(r.a, /seguir/) }] }
  };

  /* Puntaje de cada parte cuando a cada alumno le salen 20 preguntas de 1 punto (p1).
     Valores redondos que suman 1 en cada pregunta. Los intentos antiguos (21 preguntas) siguen con pts. */
  const P1 = {
    q1: [0.5, 0.5],
    q2: [0.2, 0.15, 0.15, 0.2, 0.15, 0.15],          // los dos «Entrada y salida» valen más
    q3: [0.2, 0.2, 0.2, 0.2, 0.2],
    q4: [1],
    q5: LG.map(l => ["samsung", "ecosia", "qwant", "vivaldi"].includes(l[0]) ? 0.1 : 0.05),   // los 4 menos conocidos valen más
    q6: [0.1, 0.1, 0.2, 0.2, 0.1, 0.2, 0.1],          // selfie, correo, datos personales, perfil, numerología, mixóloga, tía
    q7: [0.3, 0.3, 0.4],
    q8: [0.5, 0.5],
    q9: [0.4, 0.3, 0.3],
    q10: [1],
    q11: MK.filter(([n]) => n !== 9).map(([n]) => n === 4 || n === 5 ? 0.15 : 0.1),   // fila y columna inmovilizadas valen más
    q12: [0.5, 0.5],
    q13: [0.5, 0.5],
    q14: [1],
    q15: [0.2, 0.2, 0.2, 0.2, 0.2],
    q16: [0.6, 0.4],
    q17: [0.6, 0.4],
    q18: [0.4, 0.3, 0.3],
    q19: [0.3, 0.3, 0.4],
    q20: [0.25, 0.25, 0.25, 0.25],
    q21: [0.6, 0.2, 0.2]
  };
  Object.keys(P1).forEach(q => window.EC_REV[q].items.forEach((it, k) => it.p1 = P1[q][k]));
})();
