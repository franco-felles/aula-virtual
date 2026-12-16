# Fuente de referencia-modelo.pdf y referencia-modelo.png

`referencia.html` es la hoja de referencia ficticia (A4, Arial, márgenes de 2,54 cm como Google Docs). Para regenerar (desde `m2c5/`, en Git Bash):

```sh
E="/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"; U="file:///$(cygpath -m "$PWD")/fuente/referencia.html"
"$E" --headless=new --disable-gpu --no-pdf-header-footer --print-to-pdf="$(cygpath -w "$PWD")\referencia-modelo.pdf" "$U"
"$E" --headless=new --disable-gpu --hide-scrollbars --force-device-scale-factor=2 --window-size=794,1123 --screenshot="$(cygpath -w "$PWD")\referencia-modelo.png" "$U"
```
