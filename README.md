# AquaMonitor

Sistema de monitoreo de calidad del agua para el filtro de agua de lluvia de PVC
(Hackathon de Ingenierías 2026 · Reto 2). ESP32 + sensor de turbidez SEN0189 + sensor de pH,
con aplicación web local alojada en el propio ESP32 (sin internet).

> El prototipo **no certifica la potabilidad** del agua. El agua experimental no debe beberse.

## Estado del desarrollo

| Etapa | Contenido | Estado |
|---|---|---|
| 1 | Arquitectura y herramientas (`docs/ARQUITECTURA.md`, `firmware/00_prueba_entorno`) | Entregada |
| 2 | Aplicación web con modo simulación | Pendiente |
| 3 | Conexiones físicas | Pendiente |
| 4 | Pruebas individuales de sensores | Pendiente |
| 5 | Calibración y validación | Pendiente |
| 6 | Comunicación ESP32 ↔ aplicación | Pendiente |
| 7 | Historial, clasificación, alertas, CSV | Pendiente |
| 8 | Integración con el filtro y pruebas finales | Pendiente |
| 9 | Entrega y demostración | Pendiente |

## Estructura

Ver `docs/ARQUITECTURA.md` (sección 4). Las carpetas `web/`, `herramientas/` y los sketches de las
etapas 4–6 se agregan conforme avanza el desarrollo.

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

El sketch `00_prueba_entorno.ino` se compiló sin errores ni advertencias con arduino-cli para
`esp32:esp32:esp32` (núcleos 2.0.9 y 3.3.13). No se ha probado en hardware físico.
