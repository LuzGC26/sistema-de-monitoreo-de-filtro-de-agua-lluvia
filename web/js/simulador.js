/* AquaMonitor · simulador.js
   Modo simulación. Genera lecturas con el MISMO formato que entrega el ESP32 (ver api.js),
   marcadas siempre con origen "simulado". Nunca se guardan junto con los datos reales.

   Rangos usados y su justificación (supuestos de demostración, no resultados):
   - Agua de entrada (agua turbia preparada por la Coordinación): 60–120 UNT.
     Supuesto: escurrimiento pluvial con sedimento suele estar en decenas a cientos de UNT.
   - pH de entrada: 6.0–6.8. El agua de lluvia en equilibrio con CO2 tiene pH ≈ 5.6;
     el contacto con superficies y sedimento lo eleva ligeramente.
   - Salida con filtración adecuada (grava, arena sílica y carbón activado): 1.5–3.5 UNT,
     pH 6.9–7.6 (el carbón activado de coco puede elevar el pH en los primeros litros).
   - Filtración deficiente (canales preferenciales, medios sin lavar): 9–25 UNT.
   - pH fuera de rango: 8.8–9.2 (carbón activado sin enjuagar suficiente).
   - Ruido de lectura: ±2 % en turbidez y ±0.03 en pH.
   - Sin calibración: voltaje de salida del SEN0189 entre 4.05 y 4.21 V (voltaje ilustrativo,
     sin conversión a UNT).
*/
window.AM = window.AM || {};

AM.simulador = (function () {
  var ESCENARIOS = [
    { id: 'exitosa', nombre: 'Filtración exitosa', descripcion: 'Salida ≤ 4 UNT y pH dentro de 6.5–8.5. Sensores calibrados.' },
    { id: 'deficiente', nombre: 'Filtración deficiente', descripcion: 'Salida con turbidez alta (9–25 UNT).' },
    { id: 'ph_fuera', nombre: 'pH fuera de rango', descripcion: 'pH de salida entre 8.8 y 9.2.' },
    { id: 'falla_turbidez', nombre: 'Falla del sensor de turbidez', descripcion: 'Señal de turbidez ausente (sensor desconectado).' },
    { id: 'falla_ph', nombre: 'Falla del sensor de pH', descripcion: 'Señal de pH saturada (lectura inválida).' },
    { id: 'sin_calibracion', nombre: 'Sensores sin calibrar', descripcion: 'Solo voltajes; sin UNT ni pH calibrado.' },
    { id: 'perdida_conexion', nombre: 'Pérdida de conexión del ESP32', descripcion: 'El dispositivo simulado deja de responder.' }
  ];

  var escenario = localStorage.getItem(AM.CLAVES.escenarioSim) || 'exitosa';
  var muestra = 'entrada';
  var bases = null;

  function azar(min, max) { return min + Math.random() * (max - min); }
  function ruido(valor, relativo) { return valor * (1 + (Math.random() * 2 - 1) * relativo); }
  function redondear(v, d) { var f = Math.pow(10, d); return Math.round(v * f) / f; }

  function generarBases() {
    var b = {
      entrada: { unt: azar(60, 120), ph: azar(6.0, 6.8), volt: azar(4.05, 4.12) },
      salida: { unt: azar(1.5, 3.5), ph: azar(6.9, 7.6), volt: azar(4.18, 4.21) }
    };
    if (escenario === 'deficiente') b.salida.unt = azar(9, 25);
    if (escenario === 'ph_fuera') b.salida.ph = azar(8.8, 9.2);
    bases = b;
  }

  function reiniciar() { generarBases(); }

  function setEscenario(id) {
    if (!ESCENARIOS.some(function (e) { return e.id === id; })) return;
    escenario = id;
    localStorage.setItem(AM.CLAVES.escenarioSim, id);
    generarBases();
  }

  function leerSincrono() {
    if (!bases) generarBases();
    var b = bases[muestra];
    var lectura = {
      ts: Date.now(),
      origen: 'simulado',
      muestraSimulada: muestra,
      turbidez: { estado: 'ok', valor: null, unidad: 'UNT', voltaje: null, calibrada: true },
      ph: { estado: 'ok', valor: null, voltaje: null, calibrado: true }
    };

    // Turbidez
    if (escenario === 'falla_turbidez') {
      lectura.turbidez = { estado: 'desconectado', valor: null, unidad: 'V', voltaje: redondear(azar(0, 0.03), 3), calibrada: false };
    } else if (escenario === 'sin_calibracion') {
      var v = redondear(ruido(b.volt, 0.002), 3);
      lectura.turbidez = { estado: 'ok', valor: v, unidad: 'V', voltaje: v, calibrada: false };
    } else {
      lectura.turbidez.valor = redondear(Math.max(0, ruido(b.unt, 0.02)), 2);
    }

    // pH
    if (escenario === 'falla_ph') {
      lectura.ph = { estado: 'fuera_de_rango', valor: null, voltaje: redondear(azar(3.05, 3.1), 3), calibrado: true };
    } else if (escenario === 'sin_calibracion') {
      lectura.ph = { estado: 'ok', valor: null, voltaje: redondear(azar(2.45, 2.6), 3), calibrado: false };
    } else {
      lectura.ph.valor = redondear(b.ph + (Math.random() * 2 - 1) * 0.03, 2);
    }
    return lectura;
  }

  /* Misma interfaz que AM.api.lecturas(): devuelve una promesa. */
  function leer() {
    return new Promise(function (resolve, reject) {
      setTimeout(function () {
        if (escenario === 'perdida_conexion') reject(new Error('Sin respuesta del ESP32 simulado'));
        else resolve(leerSincrono());
      }, 120);
    });
  }

  return {
    ESCENARIOS: ESCENARIOS,
    leer: leer,
    reiniciar: reiniciar,
    setEscenario: setEscenario,
    getEscenario: function () { return escenario; },
    setMuestra: function (m) { muestra = (m === 'salida') ? 'salida' : 'entrada'; },
    getMuestra: function () { return muestra; }
  };
})();
