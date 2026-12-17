# AquaMonitor · Arquitectura del sistema

Sistema de monitoreo de calidad del agua para el filtro de agua de lluvia (Hackathon de Ingenierías 2026, Reto 2).
Este documento fija los nombres, la API y el almacenamiento. **No cambian entre etapas.**

## 1. Vista general

```
 Muestra ENTRADA ─┐                          (misma pareja de sensores,
 Muestra SALIDA  ─┴─> vaso de muestreo        se alternan las muestras)
                         │
        ┌────────────────┴─────────────────┐
  Sensor turbidez SEN0189          Sonda + módulo pH
  (alimentación 5 V)               (modelo por confirmar)
        │ 0–4.5 V                         │ salida analógica
  Divisor 10 kΩ / 15 kΩ             Divisor 10 kΩ / 15 kΩ (si la salida supera 3.1 V)
        │ 0–2.7 V                         │
     GPIO34 (ADC1)                     GPIO35 (ADC1)
        └──────────────┬──────────────────┘
                  ESP32 DevKit
   ┌───────────────────────────────────────────────────┐
   │ Firmware AquaMonitor_ESP32.ino                     │
   │  · Lectura ADC con promedio + mediana               │
   │  · Detección de sensor desconectado / fuera de rango│
   │  · Calibración guardada en memoria (Preferences)    │
   │  · Historial de pruebas REALES en LittleFS          │
   │  · Red Wi-Fi propia (Access Point) 192.168.4.1      │
   │  · Servidor web: aplicación + API JSON              │
   └───────────────────────────────────────────────────┘
                         │ Wi-Fi local (sin internet)
          Computadora / celular / tablet con navegador
          Aplicación web AquaMonitor (HTML + CSS + JS)
          · Modo REAL       → datos del ESP32
          · Modo SIMULACIÓN → generador interno del navegador
```

## 2. Decisiones de diseño

| Decisión | Elección | Motivo |
|---|---|---|
| Red | ESP32 en modo Access Point (`AquaMonitor-AP`) | Funciona sin internet ni router del laboratorio |
| Alojamiento de la app | Dentro del firmware (archivo `web_files.h` generado) | Una sola carga desde Arduino IDE; no requiere el plugin de LittleFS |
| Gráficas | Propias en SVG (`graficas.js`), sin bibliotecas externas | Funcionan sin internet y ocupan poca memoria |
| Bibliotecas Arduino | `WiFi`, `WebServer`, `LittleFS`, `Preferences` (incluidas) + **ArduinoJson** (única a instalar) | Mínimas instalaciones |
| Partición de memoria | `Huge APP (3MB No OTA/1MB SPIFFS)` | Espacio para la app web embebida y 1 MB para el historial |
| Hora | La envía el navegador al ESP32 al conectarse (`POST /api/hora`) | En modo AP no hay NTP ni reloj de respaldo |
| Historial real | LittleFS del ESP32 (`/pruebas/<folio>.json`) + copia en el navegador | Sobrevive a recargas y reinicios; accesible desde cualquier dispositivo |
| Historial simulado | Solo en el navegador (`localStorage`, clave separada) | Nunca se mezcla con los datos reales |
| Turbidez | Voltaje y turbidez relativa; UNT **solo** si hay calibración con patrones | No se usan fórmulas genéricas de UNT |

## 3. Pines (fijos)

| Señal | GPIO | Canal | Nota |
|---|---|---|---|
| Turbidez SEN0189 | GPIO34 | ADC1_CH6 | Solo entrada; compatible con Wi-Fi |
| pH | GPIO35 | ADC1_CH7 | Solo entrada; compatible con Wi-Fi |
| LED de estado | GPIO2 | — | LED integrado del DevKit |
| Tierra | GND | — | Común a ESP32, sensores y fuente de 5 V |

ADC: 12 bits, atenuación 11 dB, lectura con `analogReadMilliVolts()` (usa la calibración de fábrica del chip).
Rango útil aproximado: 0.15 V a 3.1 V. **Nunca más de 3.3 V en un GPIO.**

## 4. Estructura de carpetas

```
AquaMonitor/
├── README.md
├── docs/
│   ├── ARQUITECTURA.md          (este documento)
│   ├── FIRMWARE.md              (firmware, config.h, API detallada, calibración)
│   ├── CONEXIONES.md            (Etapa 3)
│   ├── CALIBRACION.md           (Etapa 5)
│   ├── CLASIFICACION.md         (Etapa 7)
│   ├── FORMATO_CSV.md           (Etapa 7)
│   └── PROCEDIMIENTO_PRUEBAS.md (Etapa 8)
├── web/                         (aplicación web)
│   ├── index.html
│   ├── css/estilos.css
│   └── js/
│       ├── config.js            (nombre del sistema, límites, parámetros)
│       ├── almacen.js           (historial: localStorage + ESP32)
│       ├── api.js               (comunicación con el ESP32)
│       ├── simulador.js         (modo simulación)
│       ├── clasificacion.js     (reglas de clasificación y alertas)
│       ├── graficas.js          (gráficas SVG sin internet)
│       └── app.js               (interfaz y navegación)
├── herramientas/
│   ├── generar_web_h.ps1        (convierte web/ en web_files.h, Windows)
│   └── generar_web_h.py         (equivalente en Python)
└── firmware/
    ├── 00_prueba_entorno/00_prueba_entorno.ino
    ├── 01_prueba_turbidez/01_prueba_turbidez.ino
    ├── 02_prueba_ph/02_prueba_ph.ino
    ├── 03_calibracion/03_calibracion.ino
    └── AquaMonitor_ESP32/
        ├── AquaMonitor_ESP32.ino
        ├── config.h             (valores ajustables: red, divisores, umbrales, calibración inicial)
        ├── tipos.h              (estructuras de datos)
        └── web_files.h          (generado)
```

Arduino IDE exige que cada `.ino` esté en una carpeta con su mismo nombre.

## 5. API JSON del ESP32 (base `http://192.168.4.1`)

| Método | Ruta | Uso |
|---|---|---|
| GET | `/api/estado` | Firmware, tiempo encendido, clientes, hora sincronizada, estado de sensores y calibración |
| GET | `/api/lecturas` | Lectura actual: voltajes, turbidez relativa/UNT, pH, validez de cada sensor |
| POST | `/api/hora` | El navegador envía la hora actual (`{"epoch_ms": ...}`) |
| GET / POST | `/api/calibracion` | Consultar / guardar coeficientes de calibración |
| GET | `/api/pruebas` | Lista de pruebas reales guardadas |
| POST | `/api/pruebas` | Crear o actualizar una prueba (por folio) |
| POST | `/api/pruebas/eliminar` | Eliminar una prueba (`{"folio": ...}`) |

Los POST usan `Content-Type: text/plain` con cuerpo JSON y el ESP32 responde con
`Access-Control-Allow-Origin: *`, para que la app también funcione abierta como archivo local.

Estados de sensor: `ok`, `desconectado`, `fuera_de_rango`, `inestable`, `sin_calibrar`.

El detalle de cuerpos y respuestas está en `docs/FIRMWARE.md`.

## 6. Modelo de datos de una prueba (resumen)

```
folio, origen (real | manual | simulado), fecha_inicio, fecha_fin, estado (abierta | finalizada),
entrada:{ turbidez, unidad_turbidez, voltaje_turbidez, ph, fecha, calibrado },
salida: { ...mismos campos... },
volumen_inicial_l, volumen_recuperado_l, tiempo_min, caudal_l_min,
reduccion_turbidez_pct (solo si entrada y salida comparables y válidas),
laboratorio:{ coliformes / E. coli, color, otros, responsable },
clasificacion, alertas[], estado_calibracion, observaciones
```

## 7. Clasificación (resumen; detalle en Etapa 7)

Estados: **Apta para consumo** (bloqueada por defecto) · **Apta para uso no potable** (solo con criterios
validados por Biotecnología) · **No apta** · **Evaluación pendiente / datos insuficientes**.
Referencias de la convocatoria: turbiedad ≤ 4.0 UNT; pH 6.5–8.5. Cumplir solo esos dos parámetros
**no** basta para declarar potable. El prototipo no certifica potabilidad: el agua experimental no debe beberse.
