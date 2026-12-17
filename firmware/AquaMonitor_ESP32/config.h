/*
  AquaMonitor · config.h
  TODOS los valores ajustables del firmware están en este archivo.
  Después de cambiar algo: Verificar (✓) y Subir (→) en Arduino IDE.

  ⚠ No conecte señales de 5 V directamente a un GPIO del ESP32 (máximo 3.3 V).
*/
#pragma once

// ===================== Red Wi-Fi propia (Access Point) =====================
#define AP_SSID          "AquaMonitor-AP"
#define AP_CLAVE         "aquamonitor2026"   // mínimo 8 caracteres
#define AP_CANAL         6
#define AP_MAX_CLIENTES  4
// Dirección: http://192.168.4.1 (valor por defecto del ESP32 en modo AP)

// ===================== Pines (no cambiar sin actualizar la documentación) =====================
#define PIN_TURBIDEZ  34   // ADC1_CH6, solo entrada
#define PIN_PH        35   // ADC1_CH7, solo entrada
#define PIN_LED        2   // LED integrado del DevKit

// ===================== Divisores de voltaje =====================
// Factor = (R_SUPERIOR + R_INFERIOR) / R_INFERIOR. Voltaje del sensor = voltaje en el GPIO × factor.
//   R_SUPERIOR: entre la salida del sensor y el GPIO.
//   R_INFERIOR: entre el GPIO y GND.
// Mida cada resistencia con el multímetro y escriba el valor REAL en ohms (mejora la exactitud).
// Si un sensor NO lleva divisor (su salida nunca supera 3.1 V), ponga R_SUPERIOR en 0.
#define TURB_R_SUPERIOR_OHM   10000.0f   // 10 kΩ
#define TURB_R_INFERIOR_OHM   15000.0f   // 15 kΩ  → factor 1.667 (5.0 V → 3.0 V)
#define PH_R_SUPERIOR_OHM     10000.0f   // pendiente de confirmar con la foto del módulo de pH
#define PH_R_INFERIOR_OHM     15000.0f

// ===================== Muestreo y filtrado =====================
#define PERIODO_MUESTRA_MS      20    // una muestra de cada sensor cada 20 ms
#define MUESTRAS_VENTANA        50    // ventana de 50 muestras ≈ 1 s
#define PERIODO_RESUMEN_MS     500    // se recalcula la lectura cada 0.5 s
// Filtro: mediana + media recortada (se descarta el 20 % más alto y el 20 % más bajo).

// ===================== Detección de fallas (voltaje en el GPIO, mV) =====================
// Con divisor, la resistencia inferior lleva el GPIO a 0 V si el sensor se desconecta.
#define ADC_MV_DESCONECTADO     40    // por debajo: sensor desconectado o sin alimentación
#define ADC_MV_SATURADO       3100    // por encima: fuera del rango del ADC
#define TURB_DESV_MAX_MV        60    // variación mayor dentro de la ventana: lectura inestable
#define PH_DESV_MAX_MV          40

// ===================== Calibración inicial (opcional) =====================
// Lo normal es calibrar desde la aplicación web (pantalla "Calibración"); esos valores se
// guardan en la memoria del ESP32 y tienen prioridad sobre los de aquí.
// Use estas constantes solo si ya midió los voltajes (por ejemplo, con el Monitor Serie).
// NO invente valores: déjelos en 0 hasta tener mediciones reales.

// pH: voltaje del SENSOR (después de aplicar el factor del divisor) en cada solución amortiguadora.
#define PH_CAL_N_PUNTOS   0                       // 0 = sin calibración; 2 o 3 con datos reales
static const float PH_CAL_PH[3]        = { 7.00f, 4.00f, 10.00f };
static const float PH_CAL_VOLTAJE_V[3] = { 0.0f,  0.0f,  0.0f  };
// Validación de la pendiente (unidades de pH por volt). Fuera de este intervalo la
// calibración se rechaza por sospechosa (sonda dañada, solución equivocada, cable suelto).
#define PH_PENDIENTE_MIN_ABS   1.0f
#define PH_PENDIENTE_MAX_ABS  30.0f

// Turbidez, referencia de agua clara: voltaje del SEN0189 en agua limpia (purificada embotellada).
// Permite reportar turbidez RELATIVA (% de atenuación), que NO equivale a UNT.
#define TURB_REFERENCIA_CLARA_V  0.0f            // 0 = sin referencia

// Turbidez en UNT: solo con patrones de turbidez o muestras medidas con turbidímetro.
// Fuera del intervalo de voltajes calibrado NO se reportan UNT (no se extrapola).
#define TURB_CAL_N_PUNTOS   0                    // 0 = sin calibración en UNT; 2 a 5 con datos reales
static const float TURB_CAL_UNT[5]        = { 0.0f, 0.0f, 0.0f, 0.0f, 0.0f };
static const float TURB_CAL_VOLTAJE_V[5]  = { 0.0f, 0.0f, 0.0f, 0.0f, 0.0f };
#define TURB_MARGEN_INTERPOLACION_V  0.010f      // tolerancia en los extremos del intervalo calibrado

// ===================== Historial =====================
#define MAX_BYTES_PRUEBA       16384  // tamaño máximo de una prueba (JSON)
#define RESERVA_LITTLEFS_BYTES 16384  // espacio libre mínimo que se conserva

#define FIRMWARE_VERSION "1.0.0"
