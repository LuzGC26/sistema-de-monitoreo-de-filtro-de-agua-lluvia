/* AquaMonitor · api.js
   Comunicación con el ESP32 (modo real) mediante la API JSON.

   Formato esperado de GET /api/lecturas (lo implementa el firmware en la Etapa 6):
   {
     "ts_ms": 1765950000000,            // 0 si el ESP32 no tiene hora sincronizada
     "uptime_s": 120,
     "turbidez": { "estado": "ok", "unidad": "V|REL|UNT", "valor": 4.12,
                   "voltaje_v": 4.12, "calibrada": false },
     "ph":       { "estado": "ok", "valor": 7.01, "voltaje_v": 2.51, "calibrado": true }
   }
   estado: ok | desconectado | fuera_de_rango | inestable | sin_calibrar
*/
window.AM = window.AM || {};

AM.api = (function () {
  function base() {
    // Si la app se sirve desde el ESP32, se usa el mismo origen.
    if (location.protocol === 'http:' || location.protocol === 'https:') {
      if (location.hostname === '192.168.4.1' || location.hostname.indexOf('aquamonitor') === 0) return '';
    }
    return (AM.config.ESP32_URL || '').replace(/\/$/, '');
  }

  function solicitar(ruta, opciones) {
    opciones = opciones || {};
    var control = new AbortController();
    var temporizador = setTimeout(function () { control.abort(); }, AM.config.TIEMPO_ESPERA_MS);
    var init = { method: opciones.metodo || 'GET', signal: control.signal, cache: 'no-store' };
    if (opciones.cuerpo !== undefined) {
      // text/plain evita la solicitud previa CORS (preflight) cuando la app se abre como archivo local.
      init.headers = { 'Content-Type': 'text/plain' };
      init.body = JSON.stringify(opciones.cuerpo);
    }
    return fetch(base() + ruta, init)
      .then(function (r) {
        clearTimeout(temporizador);
        if (!r.ok) {
          return r.json().catch(function () { return {}; }).then(function (d) {
            throw new Error(d && d.error ? d.error : 'HTTP ' + r.status + ' en ' + ruta);
          });
        }
        return r.json();
      })
      .catch(function (e) {
        clearTimeout(temporizador);
        if (e.name === 'AbortError') throw new Error('Tiempo de espera agotado (' + ruta + ')');
        throw e;
      });
  }

  function numero(v) { return (typeof v === 'number' && isFinite(v)) ? v : null; }

  /* Convierte la respuesta del ESP32 al formato interno de la aplicación. */
  function normalizarLectura(d) {
    var t = d.turbidez || {};
    var p = d.ph || {};
    return {
      ts: Date.now(), // hora del navegador, que es la referencia del registro
      origen: 'real',
      uptime_s: d.uptime_s,
      turbidez: {
        estado: t.estado || 'desconectado',
        valor: numero(t.valor),
        unidad: (t.unidad === 'UNT' || t.unidad === 'REL') ? t.unidad : 'V',
        voltaje: numero(t.voltaje_v),
        voltajeAdc: numero(t.voltaje_adc_v),
        desvMv: numero(t.desv_mv),
        calibrada: t.calibrada === true && t.unidad === 'UNT'
      },
      ph: {
        estado: p.estado || 'desconectado',
        valor: numero(p.valor),
        voltaje: numero(p.voltaje_v),
        voltajeAdc: numero(p.voltaje_adc_v),
        desvMv: numero(p.desv_mv),
        calibrado: p.calibrado === true
      }
    };
  }

  return {
    base: base,
    estado: function () { return solicitar('/api/estado'); },
    lecturas: function () { return solicitar('/api/lecturas').then(normalizarLectura); },
    enviarHora: function () { return solicitar('/api/hora', { metodo: 'POST', cuerpo: { epoch_ms: Date.now() } }); },
    obtenerCalibracion: function () { return solicitar('/api/calibracion'); },
    // accion: ph_punto {ph} | ph_borrar | turb_referencia | turb_punto {unt} | turb_borrar
    calibrar: function (cuerpo) { return solicitar('/api/calibracion', { metodo: 'POST', cuerpo: cuerpo }); },
    listarPruebas: function () { return solicitar('/api/pruebas'); },
    guardarPrueba: function (prueba) { return solicitar('/api/pruebas', { metodo: 'POST', cuerpo: prueba }); },
    eliminarPrueba: function (folio) {
      // POST en lugar de DELETE para evitar la solicitud previa CORS.
      return solicitar('/api/pruebas/eliminar', { metodo: 'POST', cuerpo: { folio: folio } });
    }
  };
})();
