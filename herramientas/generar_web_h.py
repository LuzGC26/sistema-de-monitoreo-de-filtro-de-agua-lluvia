#!/usr/bin/env python3
"""AquaMonitor · generar_web_h.py
Equivalente en Python de generar_web_h.ps1 (para Linux, macOS o Windows con Python).
Convierte web/ en firmware/AquaMonitor_ESP32/web_files.h con archivos gzip incrustados.

Uso, desde la carpeta AquaMonitor:
    python herramientas/generar_web_h.py
"""
import gzip
import pathlib

RAIZ = pathlib.Path(__file__).resolve().parent.parent
WEB = RAIZ / "web"
SALIDA = RAIZ / "firmware" / "AquaMonitor_ESP32" / "web_files.h"
TIPOS = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".json": "application/json",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".ico": "image/x-icon",
}


def main():
    archivos = [p for p in WEB.rglob("*") if p.is_file() and p.suffix.lower() in TIPOS]
    rutas = sorted(archivos, key=lambda p: (p.name != "index.html" or p.parent != WEB, "/" + p.relative_to(WEB).as_posix()))
    lineas = [
        "// Generado automáticamente por herramientas/generar_web_h. NO EDITAR A MANO.",
        "// Fuente: carpeta web/. Para actualizar: edite web/ y vuelva a ejecutar el generador.",
        "#pragma once",
        "#include <Arduino.h>",
        "",
        "struct ArchivoWeb { const char* ruta; const char* tipo; const uint8_t* datos; size_t longitud; };",
        "",
    ]
    tabla = []
    total, total_gz = 0, 0
    for i, p in enumerate(rutas):
        datos = p.read_bytes()
        comp = gzip.compress(datos, compresslevel=9, mtime=0)
        total += len(datos)
        total_gz += len(comp)
        ruta = "/" + p.relative_to(WEB).as_posix()
        lineas.append(f"// {ruta}: {len(datos)} bytes, gzip {len(comp)} bytes")
        cuerpo = ""
        for k, b in enumerate(comp):
            if k % 24 == 0:
                cuerpo += "\n  "
            cuerpo += f"0x{b:02x},"
        lineas.append(f"static const uint8_t WEB_{i}[] PROGMEM = {{{cuerpo}\n}};")
        tabla.append(f'  {{ "{ruta}", "{TIPOS[p.suffix.lower()]}", WEB_{i}, sizeof(WEB_{i}) }},')
    lineas += ["", "static const ArchivoWeb WEB_ARCHIVOS[] = {"] + tabla + ["};", f"static const size_t WEB_NUM_ARCHIVOS = {len(rutas)};", ""]
    SALIDA.write_text("\n".join(lineas), encoding="utf-8")
    print(f"Generado: {SALIDA}")
    print(f"{len(rutas)} archivo(s): {total} bytes originales, {total_gz} bytes comprimidos.")


if __name__ == "__main__":
    main()
