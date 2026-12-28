# Aula virtual: guía para Claude

Portal del curso *Herramientas Informáticas*. HTML, CSS y JS sin compilación. Vercel publica `main` en
https://web-herramientas-informaticas.vercel.app. La estructura completa está en `README.md`.

El docente suele escribir desde el celular, a veces en plena clase: responde en español, breve, con pasos
de clics (no comandos) y haz solo el cambio pedido.

## Reglas de seguridad

- El repositorio es **público**: nunca subas datos de alumnos, notas, contraseñas, exámenes con respuestas ni enlaces privados.
- No edites `conexion/materiales.json`: lo regenera una GitHub Action al cambiar `clases/` o `eecc/`.
- Hay archivos que solo existen en la PC del docente (`CHAT/`, varios `recursos/`, exámenes sueltos). Si falta uno, dilo; no lo inventes.
- El Panel (`sistema/google/*.gs`) no se publica desde aquí: el docente debe pegarlo en Apps Script y publicar una **Nueva versión**. Avísale si un cambio lo requiere.

## Publicar

1. Parte de `main` actualizado y reúne todo en un solo commit.
2. Si el entorno solo permite subir a otra rama, crea el pull request y dile al docente que pulse **Merge** en GitHub. Hasta entonces el cambio **no** está en el aula: no digas que está publicado.
3. Tras llegar a `main`, espera el commit «Actualizar índice de materiales» antes de subir otra cosa.

## Materiales

- Ruta: `clases/<id>/material/m<orden>c<clase>.html`; evaluaciones: `eecc/<id>/material/m<orden>ec<n>.html`. `u2c1` = unidad 2, clase 1. Usa el siguiente orden libre.
- Imágenes y demás en `material/recursos/<material>/`; las fotos llevan zoom (`conexion/zoom.js`) y versión grande en `hd/`.
- El `<head>` lleva `material-titulo`, `material-tipo` (presentacion, interactivo, juego, lectura, video, practica), `material-descripcion`, `aula.js` con `data-proteger` y el favicon.
- Las presentaciones parten de `sistema/plantillas/presentacion.html`.

### Ocultar o habilitar un material

- **Ocultar** («carpeta oculta»): `git mv` de `clases/<id>/material/` a `temas-desplazados/<id>/material/`, con sus recursos y la misma profundidad. Deja un `.gitkeep` en la carpeta de origen y anota de qué clase vino en `temas-desplazados/LEEME.md`.
- **Habilitar**: el movimiento inverso, y quita su fila de `LEEME.md`. Si el nombre ya existe, usa el siguiente número libre.
- Oculto = fuera del índice; sigue abriéndose con enlace directo para quien inicie sesión.

## Estilo de los materiales

- Alumnos de **enfermería**, nivel básico: ejemplos de salud; lo técnico, en desplegables «Saber más».
- Interactivos y con teoría breve animada antes de la práctica, no el típico PPT. Poco contenido por clase; lo complejo, como reto opcional.
- Sin emojis (usa íconos SVG). No menciones clases futuras.
- Los simuladores imitan a Google Sheets en orden de menús e íconos.
- Google Docs y Sheets: da rutas de menú, sin atajos salvo Ctrl+C y Ctrl+V. Usa «Espaciado personalizado», «Opciones de sangría» y «Opciones de tabla», con números exactos.
- Se dice «Encabezado 2» y «Encabezado 3»; el título del documento va sin encabezado.
- La función es `UNIQUE`, no `UNICOS`. En `SI`, la segunda coma se lee «de lo contrario».

## Evaluaciones y quizzes

- Una pregunta por pantalla, sin retroceder, interfaz simple. Las abiertas las califica el docente.
- Alternativas incorrectas creíbles; la correcta no se delata por su longitud ni por repetir el enunciado.
- Los quizzes no van en el repositorio: entrega el texto para importarlo en «Mis quizzes» (formato en `README.md`).
