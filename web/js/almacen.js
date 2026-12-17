/* AquaMonitor · almacen.js
   Historial persistente de pruebas.

   - Modo REAL: se guarda en el navegador (localStorage) y, cuando hay conexión,
     se envía al ESP32, que lo conserva en su memoria LittleFS (Etapa 6).
   - Modo SIMULACIÓN: se guarda SOLO en el navegador, en una clave distinta.
     Un registro simulado nunca puede guardarse en el almacén real.

   Limitaciones de localStorage: unos 5 MB por sitio; los datos pertenecen a un navegador
   y a un origen (no se comparten entre el celular y la laptop, ni entre "archivo local" y
   http://192.168.4.1); se pierden si se borran los datos del sitio o se usa modo incógnito.
   Por eso se ofrece exportar a CSV y respaldo JSON. */
window.AM = window.AM || {};

AM.almacen = (function () {
  function clavePruebas(modo) { return modo === 'simulado' ? AM.CLAVES.pruebasSim : AM.CLAVES.pruebasReal; }
  function claveActiva(modo) { return modo === 'simulado' ? AM.CLAVES.pruebaActivaSim : AM.CLAVES.pruebaActivaReal; }

  function getModo() { return localStorage.getItem(AM.CLAVES.modo) === 'simulado' ? 'simulado' : 'real'; }
  function setModo(m) { localStorage.setItem(AM.CLAVES.modo, m === 'simulado' ? 'simulado' : 'real'); }

  function leerTodo(modo) {
    try {
      var datos = JSON.parse(localStorage.getItem(clavePruebas(modo)) || '[]');
      return Array.isArray(datos) ? datos : [];
    } catch (e) { return []; }
  }

  function escribirTodo(modo, lista) {
    try {
      localStorage.setItem(clavePruebas(modo), JSON.stringify(lista));
      return true;
    } catch (e) {
      // QuotaExceededError: almacenamiento del navegador lleno.
      throw new Error('No se pudo guardar: el almacenamiento del navegador está lleno. Exporte y elimine pruebas antiguas.');
    }
  }

  function listar(modo) {
    return leerTodo(modo || getModo()).sort(function (a, b) { return (b.creada || 0) - (a.creada || 0); });
  }

  function obtener(folio, modo) {
    return leerTodo(modo || getModo()).filter(function (p) { return p.folio === folio; })[0] || null;
  }

  function guardar(prueba) {
    var modo = prueba.modo;
    if (modo !== 'real' && modo !== 'simulado') throw new Error('Prueba sin modo definido.');
    if (modo === 'real' && prueba.folio.indexOf('SIM-') === 0) throw new Error('Un folio simulado no puede guardarse como real.');
    prueba.actualizada = Date.now();
    var lista = leerTodo(modo);
    var i = lista.findIndex(function (p) { return p.folio === prueba.folio; });
    if (i >= 0) lista[i] = prueba; else lista.push(prueba);
    escribirTodo(modo, lista);
    if (modo === 'real') sincronizar(prueba);
    return prueba;
  }

  /* Envío al ESP32 (sin bloquear la interfaz). Si falla, queda marcado para reintento. */
  function sincronizar(prueba) {
    if (!AM.api) return;
    AM.api.guardarPrueba(prueba).then(function () {
      marcarSincronizada(prueba.folio, true);
    }).catch(function () {
      marcarSincronizada(prueba.folio, false);
    });
  }

  function marcarSincronizada(folio, valor) {
    var lista = leerTodo('real');
    var p = lista.filter(function (x) { return x.folio === folio; })[0];
    if (p && p.sincronizadoESP32 !== valor) {
      p.sincronizadoESP32 = valor;
      escribirTodo('real', lista);
    }
  }

  function pendientesDeSincronizar() {
    return leerTodo('real').filter(function (p) { return p.sincronizadoESP32 !== true; });
  }

  function reintentarSincronizacion() { pendientesDeSincronizar().forEach(sincronizar); }

  /* Combina las pruebas guardadas en el ESP32 con las del navegador (gana la más reciente). */
  function combinarDesdeESP32(listaESP32) {
    if (!Array.isArray(listaESP32)) return 0;
    var lista = leerTodo('real');
    var cambios = 0;
    listaESP32.forEach(function (remota) {
      if (!remota || !remota.folio || remota.modo !== 'real') return;
      var i = lista.findIndex(function (p) { return p.folio === remota.folio; });
      remota.sincronizadoESP32 = true;
      if (i < 0) { lista.push(remota); cambios++; }
      else if ((remota.actualizada || 0) > (lista[i].actualizada || 0)) { lista[i] = remota; cambios++; }
    });
    if (cambios) escribirTodo('real', lista);
    return cambios;
  }

  function eliminar(folio, modo) {
    modo = modo || getModo();
    escribirTodo(modo, leerTodo(modo).filter(function (p) { return p.folio !== folio; }));
    if (getActiva(modo) === folio) setActiva(null, modo);
    if (modo === 'real' && AM.api) AM.api.eliminarPrueba(folio).catch(function () {});
  }

  function nuevoFolio(modo) {
    var d = new Date();
    var fecha = d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0');
    var prefijo = (modo === 'simulado' ? 'SIM-' : 'AM-') + fecha + '-';
    var max = 0;
    leerTodo(modo).forEach(function (p) {
      if (p.folio.indexOf(prefijo) === 0) max = Math.max(max, parseInt(p.folio.slice(prefijo.length), 10) || 0);
    });
    return prefijo + String(max + 1).padStart(2, '0');
  }

  function crearPrueba(modo, datos) {
    datos = datos || {};
    var p = {
      folio: nuevoFolio(modo),
      modo: modo,
      estado: 'abierta',
      creada: Date.now(),
      finalizada: null,
      responsable: datos.responsable || '',
      descripcion: datos.descripcion || '',
      escenarioSimulado: modo === 'simulado' ? AM.simulador.getEscenario() : null,
      entrada: null,
      salida: null,
      volumenInicialL: datos.volumenInicialL != null ? datos.volumenInicialL : AM.config.VOLUMEN_OBJETIVO_L,
      volumenRecuperadoL: null,
      tiempoMin: null,
      cronometroInicio: null,
      laboratorio: {
        ecoli: 'no_realizada',          // no_realizada | no_detectable | detectable
        coliformesTotales: 'no_realizada',
        colorUC: null,
        turbidezLabUNT: null,
        phLab: null,
        fisicoquimicosCompletos: 'pendiente', // pendiente | cumple | no_cumple
        responsable: '',
        fecha: '',
        notas: ''
      },
      observaciones: [],
      sincronizadoESP32: false
    };
    guardar(p);
    setActiva(p.folio, modo);
    return p;
  }

  function getActiva(modo) { return localStorage.getItem(claveActiva(modo || getModo())); }
  function setActiva(folio, modo) {
    if (folio) localStorage.setItem(claveActiva(modo || getModo()), folio);
    else localStorage.removeItem(claveActiva(modo || getModo()));
  }

  function exportarRespaldo(modo) {
    return JSON.stringify({ sistema: AM.config.NOMBRE_SISTEMA, version: AM.VERSION, modo: modo, exportado: new Date().toISOString(), pruebas: leerTodo(modo) }, null, 2);
  }

  function importarRespaldo(texto, modo) {
    var datos = JSON.parse(texto);
    var pruebas = Array.isArray(datos) ? datos : datos.pruebas;
    if (!Array.isArray(pruebas)) throw new Error('El archivo no contiene pruebas.');
    var lista = leerTodo(modo);
    var agregadas = 0, rechazadas = 0;
    pruebas.forEach(function (p) {
      if (!p || !p.folio || p.modo !== modo) { rechazadas++; return; }
      var i = lista.findIndex(function (x) { return x.folio === p.folio; });
      if (i >= 0) lista[i] = p; else lista.push(p);
      agregadas++;
    });
    escribirTodo(modo, lista);
    return { agregadas: agregadas, rechazadas: rechazadas };
  }

  function espacioUsadoKB() {
    var total = 0;
    for (var i = 0; i < localStorage.length; i++) {
      var k = localStorage.key(i);
      if (k.indexOf('aquamonitor_') === 0) total += (localStorage.getItem(k) || '').length * 2;
    }
    return Math.round(total / 1024);
  }

  return {
    getModo: getModo, setModo: setModo,
    listar: listar, obtener: obtener, guardar: guardar, eliminar: eliminar,
    crearPrueba: crearPrueba, getActiva: getActiva, setActiva: setActiva,
    exportarRespaldo: exportarRespaldo, importarRespaldo: importarRespaldo,
    combinarDesdeESP32: combinarDesdeESP32, reintentarSincronizacion: reintentarSincronizacion,
    pendientesDeSincronizar: pendientesDeSincronizar, espacioUsadoKB: espacioUsadoKB
  };
})();
