# AquaMonitor · Monitoreo de calidad del agua para un filtro de agua de lluvia

**Hackathon de Ingenierías 2026 · Reto 2: Filtro de agua de lluvia** · Área de Computación / Sistemas Computacionales

AquaMonitor mide la **turbidez** y el **pH** del agua a la **entrada** y a la **salida** de un filtro de PVC por gravedad
(40 L), guarda el **registro histórico** de cada prueba y **clasifica el agua de salida** con alertas, tomando como
referencia la NOM-127-SSA1-2021. Funciona **sin internet**: el ESP32 crea su propia red Wi-Fi y aloja la aplicación web.

> ⚠️ El prototipo **no certifica la potabilidad** del agua. El pH y la turbidez no bastan para declarar potable un agua.
> El agua experimental no debe beberse.

---

## 1. Requisitos del reto y cómo se cumplen

| Requisito (Computación) | Implementación | Estado |
|---|---|---|
| Adquisición de datos con microcontrolador y sensores | ESP32 + sensor de turbidez SEN0189 (GPIO34) + sensor de pH (GPIO35), filtrado digital y detección de fallas | ✅ Probado con hardware real |
| Registro histórico de lecturas de entrada y salida | Pruebas con folio, guardadas en el ESP32 (LittleFS) y en el navegador; exportación CSV y respaldo JSON | ✅ Probado |
| App que clasifique el agua de salida y genere alertas | Aplicación web: Apta para consumo / Apta para uso no potable / No apta / Evaluación pendiente, con alertas de sensores y de parámetros | ✅ Probada |

## 2. Arquitectura

```
 Muestra de ENTRADA ─┐
 Muestra de SALIDA  ─┴─> vaso de muestreo (los mismos dos sensores para ambas muestras)
                            │
         ┌──────────────────┴───────────────────┐
  Sensor de turbidez SEN0189            Sonda de pH + módulo analógico (BNC)
         │                                      │
  Divisor 10 kΩ / 15 kΩ                 Divisor 10 kΩ / 15 kΩ
         │                                      │
      GPIO34 (ADC1)                          GPIO35 (ADC1)
         └──────────────────┬───────────────────┘
                        ESP32 DevKit
      filtrado · calibración · historial (LittleFS) · API JSON · Wi-Fi propio
                            │  Wi-Fi "AquaMonitor-AP" · http://192.168.4.1
          Laptop / celular con navegador → aplicación web AquaMonitor
```

- **Sin internet:** el ESP32 trabaja como punto de acceso Wi-Fi y sirve la aplicación desde su memoria.
- **Protección del ESP32:** los sensores entregan hasta 5 V y el ESP32 acepta como máximo 3.3 V; cada señal pasa por un
  divisor de voltaje de 10 kΩ / 15 kΩ (factor 1.667).
- **Modo simulación:** permite demostrar la aplicación sin hardware. Los datos simulados llevan folio `SIM-` y nunca se
  mezclan con los reales.

Detalle completo: [`docs/ARQUITECTURA.md`](docs/ARQUITECTURA.md) · Firmware y API: [`docs/FIRMWARE.md`](docs/FIRMWARE.md)

## 3. Componentes

| Componente | Uso |
|---|---|
| ESP32 DevKit (USB) | Adquisición, procesamiento, almacenamiento, red Wi-Fi y servidor web |
| Sensor de turbidez SEN0189 (modo analógico "A") | Turbidez relativa del agua |
| Sonda de pH + módulo analógico con conector BNC | pH del agua |
| Resistencias 10 kΩ y 15 kΩ (2 divisores) | Bajar la señal de 5 V a un máximo de 3 V |
| Protoboard y cables Dupont | Conexiones |
| Soluciones amortiguadoras pH 4, 7 y 10 | Calibración y verificación del pH |
| Agua purificada embotellada | Referencia de agua clara para la turbidez |

## 4. Cómo funciona el software

### Firmware (`firmware/AquaMonitor_ESP32/`)

| Archivo | Contenido |
|---|---|
| `AquaMonitor_ESP32.ino` | Muestreo, filtrado, calibración, API JSON, historial y servidor web |
| `config.h` | Todos los valores ajustables: red, pines, divisores, umbrales y calibración de respaldo |
| `tipos.h` | Estructuras de datos y función auxiliar `redondear()` |
| `web_files.h` | La aplicación web comprimida e incrustada (se genera con `herramientas/`) |

- **Muestreo y filtrado:** una muestra de cada sensor cada 20 ms; ventana de 50 muestras (≈ 1 s); media recortada
  (descarta el 20 % más alto y el 20 % más bajo) y desviación estándar.
- **Detección de fallas:** `desconectado` (< 40 mV en el pin), `fuera_de_rango` (> 3.1 V), `inestable` (variación alta).
- **pH:** ajuste lineal por mínimos cuadrados con 2 o 3 buffers; rechaza pendientes sospechosas (fuera de 1 a 30 pH/V).
- **Turbidez:** porcentaje de atenuación respecto al agua clara (**turbidez relativa**). Solo reporta UNT si se calibra con
  al menos 2 muestras medidas con turbidímetro, y nunca extrapola. No se usa ninguna fórmula genérica de conversión a UNT.
- **Persistencia:** la calibración se guarda en la memoria no volátil del ESP32; las pruebas, en LittleFS
  (`/pruebas/<folio>.json`). Ambas sobreviven a reinicios.

### Aplicación web (`web/`)

| Archivo | Contenido |
|---|---|
| `js/api.js` | Comunicación con el ESP32 |
| `js/almacen.js` | Historial (navegador + ESP32), separación real / simulado |
| `js/clasificacion.js` | Reglas de clasificación (NOM-127) y alertas |
| `js/graficas.js` | Gráficas SVG propias (funcionan sin internet) |
| `js/simulador.js` | Modo simulación con escenarios de falla |
| `js/app.js` | Pantallas: Panel, Mediciones, Historial, Gráficas, Laboratorio, Calibración, Configuración |

**Clasificación del agua de salida.** Cada parámetro se compara con la NOM-127-SSA1-2021 (turbiedad ≤ 4.0 UNT,
pH 6.5–8.5, E. coli no detectable, color verdadero ≤ 15 UC y demás parámetros). "Apta para consumo" queda **bloqueada**
mientras falte cualquier evidencia. "Apta para uso no potable" y "No apta" usan criterios que define y valida Biotecnología.
Sin evidencia suficiente, el resultado es **"Evaluación pendiente"**.

## 5. Calibración realizada (17/12/2026)

| Sensor | Procedimiento | Resultado |
|---|---|---|
| pH | Buffers pH 7.00 y 4.00, sonda estabilizada antes de cada registro | pH 7.00 → 1.1860 V · pH 4.00 → 1.6241 V · **pH = −6.848 × V + 15.122** |
| pH (verificación) | Buffers **no usados** para calibrar | pH 10 → **9.94** · pH 7 (nueva lectura) → ≈ 7.0 |
| Turbidez | Referencia de agua clara con agua purificada embotellada | **3.094 V = 0 % relativo** |
| Turbidez (respuesta) | Agua purificada contra agua con tierra (Monitor Serie) | 3.07 V contra 1.90 V: la señal baja con la turbidez |

La calibración está guardada en el ESP32 y, como respaldo, en `config.h`. Si se mueve el potenciómetro del módulo de
pH, hay que recalibrar.

## 6. Resultados de la prueba con el filtro

Prueba del 17/12/2026, 07:11, origen **real** (sensores del sistema):

| Indicador | Entrada | Salida | Resultado |
|---|---|---|---|
| Turbidez (relativa, no UNT) | 22.77 % | 0.00 % | Sin turbidez detectable por el sensor respecto al agua purificada |
| pH | 7.17 | 7.86 | Ambos dentro de 6.5–8.5 |
| Volumen | 40.0 L alimentados | 20.0 L recuperados al cierre del registro | |
| Tiempo · caudal | 10.0 min | 2.000 L/min | |
| Clasificación | | | **Evaluación pendiente** (falta microbiología) |

**Contraste con el laboratorio de Biotecnología** (misma agua filtrada, equipo "Monica"):

| Parámetro | Agua problema | Agua filtrada | Observación |
|---|---|---|---|
| pH (potenciómetro, n = 3) | 5.82 | 7.96 ± 0.11 | El sensor del sistema midió 7.86: diferencia de 0.1 |
| Turbidez (absorbancia 455/500/550 nm) | 0.070–0.073 A | Por debajo del límite de detección | 1.er lugar de 5 equipos. Absorbancia, no UNT |
| Color aparente (SAC 436/525/620 nm) | 5.1 / 5.5 / 3.6 m⁻¹ | Por debajo del límite de detección | 1.er lugar de 5 equipos. SAC, no UC |
| E. coli / coliformes (Petrifilm) | Pendiente | Pendiente | Sin resultado al cierre de este documento |

Notas para interpretar los resultados:

- El "0.00 %" de turbidez significa que la salida quedó **igual o más clara que el agua purificada de referencia**; es el
  límite de lo que mide el sensor, no una turbidez cero exacta.
- El pH de entrada del sistema (7.17, agua del depósito del equipo) y el del agua problema del laboratorio (5.82) no
  corresponden a la misma muestra ni al mismo momento; no deben compararse como un mismo dato.
- El aumento de pH en la salida es esperable con carbón activado y medios nuevos.
- Se recuperaron 20 de 40 L al cerrar el registro: parte del agua queda retenida al saturar los medios.

Detalle: [`docs/RESULTADOS.md`](docs/RESULTADOS.md)

## 7. Uso rápido

**Cargar el firmware**

1. Arduino IDE 2.3.x con el paquete **esp32 by Espressif Systems** 3.3.x
   (gestor de placas: `https://espressif.github.io/arduino-esp32/package_esp32_index.json`) y la biblioteca
   **ArduinoJson** 7.x (Benoit Blanchon).
2. Abrir `firmware/AquaMonitor_ESP32/AquaMonitor_ESP32.ino`.
3. Herramientas: placa `ESP32 Dev Module`, Partition Scheme `Huge APP (3MB No OTA/1MB SPIFFS)`, puerto COM del ESP32.
4. Subir. El Monitor Serie (115200 baudios) muestra la red y la dirección de la aplicación.

**Usar la aplicación**

1. Conectarse a la red Wi-Fi **`AquaMonitor-AP`** (clave `aquamonitor2026`).
2. Abrir **`http://192.168.4.1`** y elegir **Modo real**.
3. **Calibración de sensores:** registrar los buffers de pH y la referencia de agua clara.
4. **Mediciones:** crear una prueba, capturar entrada y salida, registrar volumen y tiempo, finalizar.
5. **Historial:** exportar CSV y respaldo JSON. **Gráficas y análisis:** comparar pruebas.
6. **Laboratorio y clasificación:** capturar los resultados de Biotecnología.

Sin hardware: abrir `web/index.html` con doble clic y elegir **Simulación**.

**Comandos del Monitor Serie:** `l` (lectura), `c` (lectura continua), `cal` (calibración), `e` (estado).

## 8. Depuración con hardware real

Al conectar los sensores, la aplicación mostraba "—" aunque el Monitor Serie sí tenía lecturas. Causa: en ArduinoJson 7,
`JsonVariant destino = obj["clave"]` **no crea** el campo cuando no existe, así que `/api/lecturas` salía sin valores
numéricos. Se corrigió haciendo que `redondear()` (en `tipos.h`) reciba el campo directamente y lo cree al escribir.
El error no aparecía en las pruebas de la aplicación contra un servidor simulado: solo se detectó con el hardware real.

## 9. Limitaciones y trabajo futuro

- Turbidez en **UNT**: requiere al menos 2 muestras medidas con turbidímetro; la aplicación ya permite registrarlas.
- Microbiología, color en UC y demás parámetros de la NOM-127 dependen de análisis de laboratorio.
- Criterios de uso no potable: deben definirlos y validarlos Biotecnología (pantalla **Configuración**).
- Posibles ampliaciones: sensores de temperatura y conductividad/TDS, y medición en línea en la salida del filtro.
- Alimentar el ESP32 con laptop o power bank: con algunos cargadores de pared la señal de pH se vuelve inestable.

## 10. Estructura del repositorio

```
├── README.md
├── docs/
│   ├── ARQUITECTURA.md        arquitectura, API y modelo de datos
│   ├── FIRMWARE.md            firmware, config.h, API detallada, calibración, problemas comunes
│   └── RESULTADOS.md          calibración y resultados de la prueba con el filtro
├── firmware/
│   ├── 00_prueba_entorno/     prueba de placa, Wi-Fi y lectura de los pines ADC
│   └── AquaMonitor_ESP32/     firmware definitivo
├── herramientas/              generan web_files.h a partir de web/
└── web/                       aplicación web (HTML, CSS y JavaScript sin dependencias externas)
```

## 11. Seguridad y referencias

- Nunca conectar una señal de 5 V directamente a un GPIO del ESP32.
- Mantener placas y conectores secos; sumergir solo las partes del sensor diseñadas para ello.
- NOM-127-SSA1-2021, *Agua para uso y consumo humano. Límites permisibles de la calidad del agua*. Verificar su
  vigencia antes de afirmar cumplimiento.
