# AquaMonitor

Sistema de monitoreo de calidad del agua para el filtro de agua de lluvia de PVC
(Hackathon de Ingenierías 2026 · Reto 2). ESP32 + sensor de turbidez SEN0189 + sensor de pH,
con aplicación web local alojada en el propio ESP32 (sin internet).

> El prototipo **no certifica la potabilidad** del agua. El agua experimental no debe beberse.

## Estado del desarrollo

| Etapa | Contenido | Estado |
|---|---|---|
| 1 | Arquitectura y herramientas (`docs/ARQUITECTURA.md`, `firmware/00_prueba_entorno`) | Entregada |
| 2 | Aplicación web con modo simulación (`web/`) | Entregada |
| 3 | Conexiones físicas | En pausa (falta el hardware y las fotos del módulo de pH) |
| 4 | Pruebas individuales de sensores | Pendiente de hardware (el firmware ya incluye diagnóstico por Monitor Serie) |
| 5 | Calibración y validación | Firmware y pantalla de calibración entregados; falta calibrar con el hardware |
| 6 | Comunicación ESP32 ↔ aplicación | Firmware completo entregado (`firmware/AquaMonitor_ESP32`); sin probar en hardware |
| 7 | Historial, clasificación, alertas, CSV | Pendiente |
| 8 | Integración con el filtro y pruebas finales | Pendiente |
| 9 | Entrega y demostración | Pendiente |

## Estructura

Ver `docs/ARQUITECTURA.md` (sección 4). La carpeta `herramientas/` y los sketches de las etapas 4–6 se
agregan conforme avanza el desarrollo.

## Aplicación web (sin instalar nada)

1. Abra `web/index.html` con doble clic (Chrome o Edge).
2. Pulse **Simulación** en el encabezado para trabajar sin ESP32.
3. En **Mediciones** cree una prueba, capture entrada y salida, registre volumen y tiempo, y finalice.
4. En **Historial** exporte el CSV. En **Gráficas y análisis** revise los resultados.

En modo real la aplicación lee el ESP32 en `http://192.168.4.1` (Etapa 6). Los datos simulados
se guardan aparte (claves `aquamonitor_pruebas_simulado_v1` y `aquamonitor_pruebas_real_v1` del navegador),
llevan folio `SIM-` y nunca se mezclan con los reales.

## Firmware del ESP32

`firmware/AquaMonitor_ESP32/AquaMonitor_ESP32.ino` incluye la lectura filtrada de GPIO34 y GPIO35, la detección de fallas,
la calibración, el historial en LittleFS, la API JSON y la aplicación web incrustada. Todos los valores ajustables
(divisores, umbrales, calibración inicial) están en `config.h`. Instrucciones completas en `docs/FIRMWARE.md`.

Si modifica `web/`, regenere `web_files.h` con `herramientas/generar_web_h.ps1` (Windows) o `generar_web_h.py`.

## Herramientas

- Arduino IDE 2.3.x (Windows).
- Paquete de placas **esp32 by Espressif Systems**, versión 3.3.x.
  URL de gestor de placas: `https://espressif.github.io/arduino-esp32/package_esp32_index.json`
- Biblioteca **ArduinoJson** (Benoit Blanchon), versión 7.x (se usa a partir de la Etapa 4).
- Configuración de placa: `ESP32 Dev Module`, Upload Speed 921600 (o 115200 si falla),
  Partition Scheme `Huge APP (3MB No OTA/1MB SPIFFS)`, Monitor Serie a 115200 baudios.

## Red Wi-Fi del sistema

- Nombre: `AquaMonitor-AP` · Clave: `aquamonitor2026`
- Dirección: `http://192.168.4.1`

## Verificación del código

El firmware `AquaMonitor_ESP32` compila sin errores ni advertencias para `esp32:esp32:esp32` 3.3.13 con
ArduinoJson 7.2.1 (Huge APP: 34 %; partición por defecto: 81 %). La aplicación se probó en Chromium contra un
servidor que imita la API del firmware: calibración de pH y turbidez, captura real, sincronización con el ESP32,
recuperación del historial en un navegador nuevo y alerta de sensor desconectado. **Nada se ha probado aún en el
ESP32 físico ni con los sensores.**


La aplicación web se probó de forma automatizada en Chromium (escritorio 1366 px y móvil 390 px):
creación de pruebas, captura de entrada y salida, volumen y tiempo, finalización, historial, filtros,
exportación CSV, laboratorio, criterios de uso no potable, gráficas, escenarios de falla y persistencia
tras recargar. Sin errores de JavaScript.


El sketch `00_prueba_entorno.ino` se compiló sin errores ni advertencias con arduino-cli para
`esp32:esp32:esp32` (núcleos 2.0.9 y 3.3.13). No se ha probado en hardware físico.
