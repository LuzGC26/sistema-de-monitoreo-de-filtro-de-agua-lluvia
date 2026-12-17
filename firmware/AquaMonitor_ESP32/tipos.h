/*
  AquaMonitor · tipos.h
  Estructuras del firmware. Están en un archivo aparte porque Arduino IDE genera
  los prototipos de las funciones antes que el código del .ino.
*/
#pragma once
#include <Arduino.h>

// Resumen estadístico de una ventana de muestras del ADC
struct Resumen { float mv; float desv; uint16_t n; };

// Lectura procesada de un sensor
struct LecturaSensor {
  const char* estado;    // ok | desconectado | fuera_de_rango | inestable
  float mvAdc;           // voltaje filtrado en el GPIO (mV)
  float desvMv;          // desviación estándar en la ventana (mV)
  float voltajeSensor;   // voltaje en la salida del sensor (V) = mvAdc/1000 × factor
  bool tieneValor;
  float valor;
  const char* unidad;    // turbidez: UNT | REL | V
  bool calibrado;
};

// Calibración de pH: hasta 3 puntos (pH, voltaje del sensor)
struct CalPh {
  uint8_t n;
  float ph[3];
  float v[3];
  int64_t fecha;
};

// Calibración de turbidez: referencia de agua clara y hasta 5 puntos (UNT, voltaje del sensor)
struct CalTurb {
  float vClara;
  int64_t fechaRef;
  uint8_t n;
  float unt[5];
  float v[5];
  int64_t fecha;
};
