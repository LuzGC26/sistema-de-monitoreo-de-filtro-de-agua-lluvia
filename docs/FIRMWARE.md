# AquaMonitor · Firmware del ESP32

Carpeta: `firmware/AquaMonitor_ESP32/`

| Archivo | Contenido | ¿Se edita? |
|---|---|---|
| `AquaMonitor_ESP32.ino` | Programa principal: muestreo, filtrado, calibración, API, LittleFS | No es necesario |
| `config.h` | **Todos los valores ajustables**: red, pines, divisores, filtros, umbrales, calibración inicial | Sí |
| `tipos.h` | Estructuras de datos | No |
| `web_files.h` | Aplicación web comprimida (generada desde `web/`) | No: se regenera |

> Estado: compilado sin errores ni advertencias (arduino-cli, `esp32:esp32` 3.3.13, ArduinoJson 7.2.1).
> **Sin probar en hardware físico.** El cableado del módulo de pH está pendiente de confirmar con fotografías.

## 1. Compilar y subir (Arduino IDE en Windows)

1. Requisitos de la Etapa 1: paquete **esp32 by Espressif** 3.3.x y biblioteca **ArduinoJson** 7.x.
2. **File → Open** → `firmware\AquaMonitor_ESP32\AquaMonitor_ESP32.ino`. Se abren cuatro pestañas (`.ino`, `config.h`, `tipos.h`, `web_files.h`).
3. **Tools**: Board `ESP32 Dev Module` · Partition Scheme `Huge APP (3MB No OTA/1MB SPIFFS)` · Port `COMx`.
4. **✓ Verify** → debe terminar con "Done compiling" (≈ 1 070 000 bytes, 34 %).
5. **→ Upload** (mantenga BOOT si se queda en `Connecting...`).
6. **Serial Monitor** a 115200: debe mostrar versión, LittleFS, calibración, red y `http://192.168.4.1`.

Si olvida la partición Huge APP, el firmware también cabe en la partición por defecto (81 %); el historial dispone entonces de 1.5 MB.

## 2. Ajustes en `config.h`

| Constante | Para qué | Valor inicial |
|---|---|---|
| `AP_SSID`, `AP_CLAVE` | Nombre y clave de la red | `AquaMonitor-AP` / `aquamonitor2026` |
| `TURB_R_SUPERIOR_OHM`, `TURB_R_INFERIOR_OHM` | Divisor de turbidez (salida→GPIO, GPIO→GND) | 10000 / 15000 |
| `PH_R_SUPERIOR_OHM`, `PH_R_INFERIOR_OHM` | Divisor de pH. **Poner `PH_R_SUPERIOR_OHM` en 0 si el módulo no lleva divisor** | 10000 / 15000 (por confirmar) |
| `ADC_MV_DESCONECTADO`, `ADC_MV_SATURADO` | Umbrales de falla en el GPIO | 40 mV / 3100 mV |
| `TURB_DESV_MAX_MV`, `PH_DESV_MAX_MV` | Variación máxima antes de marcar "inestable" | 60 / 40 mV |
| `PH_CAL_*` | Calibración inicial de pH (opcional, solo con voltajes medidos) | sin calibración |
| `TURB_REFERENCIA_CLARA_V`, `TURB_CAL_*` | Calibración inicial de turbidez (opcional) | sin calibración |

Factor del divisor = (R_superior + R_inferior) / R_inferior. Con 10 kΩ/15 kΩ: 1.667 (5.0 V del sensor → 3.0 V en el GPIO).
**Mida las resistencias con el multímetro y escriba el valor real**: el error de la resistencia pasa directo al voltaje calculado.

La calibración hecha desde la aplicación (pantalla **Calibración de sensores**) se guarda en la memoria no volátil del ESP32 y
**tiene prioridad** sobre `config.h`. "Borrar calibración" vuelve a los valores de `config.h`.

## 3. Lectura y filtrado

- Cada 20 ms se toma una muestra de cada sensor con `analogReadMilliVolts()` (ADC1, 12 bits, atenuación 11 dB; usa la calibración de fábrica del chip).
- Ventana de 50 muestras (≈ 1 s). Cada 0.5 s: media recortada (descarta el 20 % superior e inferior) y desviación estándar.
- Estados: `desconectado` (< 40 mV en el GPIO; la resistencia inferior del divisor lleva el pin a 0 V si se suelta el sensor),
  `fuera_de_rango` (> 3100 mV, o pH calculado fuera de 0–14), `inestable` (desviación mayor al umbral), `ok`.

### Turbidez (unidad reportada)
1. **UNT**: solo con ≥ 2 puntos de calibración (patrón o turbidímetro) y si el voltaje está dentro del intervalo calibrado (interpolación lineal, sin extrapolar).
2. **REL** (% de atenuación respecto a agua clara) = (V_clara − V) / V_clara × 100, si hay referencia de agua clara. **No equivale a UNT.**
3. **V**: voltaje del sensor, si no hay calibración.

No se usa ninguna fórmula genérica de conversión a UNT.

### pH
Ajuste lineal por mínimos cuadrados con 2 o 3 soluciones amortiguadoras: pH = m × V + b.
Se rechaza si los voltajes son casi iguales o si |m| está fuera de 1–30 pH/V (valores sospechosos: sonda dañada, solución equivocada).

## 4. API JSON (`http://192.168.4.1`)

Todas las respuestas incluyen `Access-Control-Allow-Origin: *`. Los POST envían JSON con `Content-Type: text/plain`.

| Método y ruta | Cuerpo | Respuesta |
|---|---|---|
| `GET /api/estado` | — | firmware, uptime, heap, clientes, hora, red, almacenamiento, estado de sensores y calibración, factores |
| `GET /api/lecturas` | — | `ts_ms`, `hora_sincronizada`, `turbidez{estado, unidad, valor, voltaje_v, voltaje_adc_v, desv_mv, calibrada}`, `ph{estado, valor, voltaje_v, voltaje_adc_v, desv_mv, calibrado}` |
| `POST /api/hora` | `{"epoch_ms": 1765950000000}` | `{ok, hora_ms}` |
| `GET /api/calibracion` | — | puntos de pH, ajuste, referencia y puntos de turbidez, factores, señales actuales |
| `POST /api/calibracion` | `{"accion":"ph_punto","ph":7.0}` · `{"accion":"ph_borrar"}` · `{"accion":"turb_referencia"}` · `{"accion":"turb_punto","unt":12.5}` · `{"accion":"turb_borrar"}` (opcional `"voltaje_v"` para registrar un voltaje medido) | calibración actualizada + `mensaje` |
| `GET /api/pruebas` | — | arreglo JSON con las pruebas guardadas |
| `POST /api/pruebas` | prueba completa (`folio`, `modo:"real"`, …) | `{ok, folio, bytes}`; rechaza `modo` ≠ `real` y folios `SIM-` |
| `POST /api/pruebas/eliminar` | `{"folio":"AM-20261217-01"}` | `{ok, folio}` |

Errores: `{ "ok": false, "error": "mensaje" }` con código 400, 404, 409, 413, 500 o 507 (memoria llena).

Prueba rápida desde el navegador conectado a `AquaMonitor-AP`: abra `http://192.168.4.1/api/lecturas`.

## 5. Historial en LittleFS

- Un archivo por prueba: `/pruebas/<folio>.json` (escritura en archivo temporal y renombrado, para no dejar archivos a medias).
- Partición de datos Huge APP: 896 KB. En LittleFS cada archivo ocupa al menos un bloque de 4 KB, así que caben unas 200 pruebas.
  Si la memoria se llena, la API responde 507: exporte el CSV y elimine pruebas antiguas.
- Se conserva al reiniciar o desconectar. Se **borra** si se elige "Erase All Flash" al subir o si se cambia el esquema de particiones.
- La app guarda además una copia en el navegador y la envía al ESP32 cuando hay conexión; al conectarse, recupera las pruebas del ESP32.

## 6. Monitor Serie (115200 baudios)

| Comando | Acción |
|---|---|
| `lectura` o `l` | Imprime turbidez y pH (mV en GPIO, desviación, voltaje del sensor, valor) |
| `continuo` o `c` | Activa o desactiva la impresión cada segundo |
| `calibracion` o `cal` | Muestra puntos y ecuación de calibración |
| `estado` o `e` | Red, clientes, memoria, LittleFS, hora |

LED integrado: destello breve cada 2 s = sin clientes · encendido fijo = cliente conectado · parpadeo rápido = sensor desconectado o saturado.

## 7. Modificar la aplicación web incrustada

1. Edite los archivos de `web/`.
2. En PowerShell, desde la carpeta `AquaMonitor`:
   ```
   powershell -ExecutionPolicy Bypass -File herramientas\generar_web_h.ps1
   ```
   (alternativa con Python: `python herramientas/generar_web_h.py`)
3. Vuelva a subir el firmware.

## 8. Problemas comunes

| Síntoma | Causa probable | Solución |
|---|---|---|
| `ArduinoJson.h: No such file` | Falta la biblioteca | Library Manager → ArduinoJson (Benoit Blanchon) 7.x |
| `'Resumen' does not name a type` | Falta `tipos.h` en la carpeta | Copie la carpeta completa del repositorio |
| Sketch too big | Partición pequeña | Partition Scheme → Huge APP |
| Turbidez "desconectado" con el sensor conectado | Interruptor del SEN0189 en "D", sin 5 V o sin GND común | Interruptor en "A"; medir 5 V en el sensor; revisar GND |
| pH "fuera de rango" | Señal > 3.1 V en el GPIO | Revise el divisor; no conecte la salida directo |
| pH "inestable" | Sonda sin hidratar, burbujas, cables largos | Hidratar la sonda, agitar suavemente, esperar 1–2 min |
| La app dice "ESP32 sin conexión" | El dispositivo salió de la red AquaMonitor-AP | Reconectar; desactivar datos móviles |
