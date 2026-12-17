/* AquaMonitor · app.js
   Interfaz: navegación, lectura periódica, módulos de panel, mediciones, historial,
   gráficas, laboratorio y configuración. */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var TITULOS = {
    panel: 'Panel general', mediciones: 'Mediciones', historial: 'Historial de pruebas',
    analisis: 'Gráficas y análisis', laboratorio: 'Laboratorio y clasificación', calibracion: 'Calibración de sensores',
    configuracion: 'Configuración', informacion: 'Información y normativa'
  };

  var estado = {
    modo: AM.almacen.getModo(),
    vista: 'panel',
    conexion: 'conectando',   // conectando | conectado | perdida | sin_conexion
    lectura: null,
    tendencia: [],
    fallos: 0,
    huboConexion: false,
    horaEnviada: false,
    captura: null,
    temporizador: null
  };

  /* ===================== Utilidades de formato ===================== */
  function esc(t) {
    return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function dos(n) { return String(n).padStart(2, '0'); }
  function fmtFecha(ms, conSeg) {
    if (!ms) return '—';
    var d = new Date(ms);
    return dos(d.getDate()) + '/' + dos(d.getMonth() + 1) + '/' + d.getFullYear() + ' ' + dos(d.getHours()) + ':' + dos(d.getMinutes()) + (conSeg === false ? '' : ':' + dos(d.getSeconds()));
  }
  function fmtIso(ms) {
    if (!ms) return '';
    var d = new Date(ms);
    return d.getFullYear() + '-' + dos(d.getMonth() + 1) + '-' + dos(d.getDate()) + ' ' + dos(d.getHours()) + ':' + dos(d.getMinutes()) + ':' + dos(d.getSeconds());
  }
  function num(v, d) { return (typeof v === 'number' && isFinite(v)) ? v.toFixed(d) : '—'; }

  function fmtTurb(t) {
    if (!t || typeof t.valor !== 'number') return '—';
    if (t.unidad === 'UNT') return t.valor.toFixed(2) + ' UNT';
    if (t.unidad === 'REL') return t.valor.toFixed(1) + ' % rel.';
    return t.valor.toFixed(3) + ' V';
  }
  function fmtPh(p) {
    if (!p) return '—';
    if (typeof p.valor === 'number') return p.valor.toFixed(2);
    if (typeof p.voltaje === 'number') return p.voltaje.toFixed(3) + ' V';
    return '—';
  }
  function notaTurb(t) {
    if (!t) return '';
    if (t.estado !== 'ok') return 'Lectura no válida';
    if (t.unidad === 'UNT') return t.calibrada ? 'Calibrada en UNT' : 'UNT sin calibración';
    if (t.unidad === 'REL') return 'Turbidez relativa · no equivale a UNT';
    return 'Voltaje del sensor · sin calibración';
  }
  function notaPh(p) {
    if (!p) return '';
    if (p.estado !== 'ok') return 'Lectura no válida';
    if (typeof p.valor === 'number') return p.calibrado ? 'Calibrado' : 'Sin calibración';
    return 'Voltaje · requiere calibración';
  }

  var TEXTO_SENSOR = { ok: 'En operación', desconectado: 'Desconectado', fuera_de_rango: 'Fuera de rango', inestable: 'Inestable', sin_calibrar: 'Sin calibrar' };
  function indicador(nivel, texto) {
    var ico = nivel === 'ok' ? 'i-ok' : (nivel === 'error' ? 'i-error' : 'i-alerta');
    return '<span class="estado estado-' + nivel + '"><svg class="ico"><use href="#' + ico + '"/></svg>' + esc(texto) + '</span>';
  }
  function chipClasificacion(c) {
    var clase = { CONSUMO: 'c-consumo', NO_POTABLE: 'c-nopotable', NO_APTA: 'c-noapta', PENDIENTE: 'c-pendiente' }[c.codigo];
    var ico = { CONSUMO: 'i-ok', NO_POTABLE: 'i-info', NO_APTA: 'i-error', PENDIENTE: 'i-alerta' }[c.codigo];
    var texto = c.etiqueta + (c.codigo === 'NO_POTABLE' && c.usoNoPotable ? ' (' + c.usoNoPotable + ')' : '');
    return '<span class="clasif ' + clase + '"><svg class="ico"><use href="#' + ico + '"/></svg>' + esc(texto) + '</span>';
  }

  function notificar(mensaje, tipo) {
    var n = $('notificacion');
    n.textContent = mensaje;
    n.className = 'notificacion' + (tipo ? ' notificacion-' + tipo : '');
    n.hidden = false;
    clearTimeout(n._t);
    n._t = setTimeout(function () { n.hidden = true; }, 4200);
  }

  function abrirModal(titulo, html, botones) {
    $('modalTitulo').textContent = titulo;
    $('modalCuerpo').innerHTML = html;
    var pie = $('modalPie');
    pie.innerHTML = '';
    (botones || []).forEach(function (b) {
      var btn = document.createElement('button');
      btn.className = 'boton ' + (b.clase || '');
      btn.textContent = b.texto;
      btn.addEventListener('click', b.accion);
      pie.appendChild(btn);
    });
    $('modal').hidden = false;
  }
  function cerrarModal() { $('modal').hidden = true; }

  function numeroDe(valor) {
    if (valor === '' || valor == null) return null;
    var n = parseFloat(String(valor).replace(',', '.'));
    return isFinite(n) ? n : null;
  }

  function descargar(nombre, contenido, tipo) {
    var blob = new Blob([contenido], { type: tipo });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = nombre;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  function marcaArchivo() {
    var d = new Date();
    return d.getFullYear() + dos(d.getMonth() + 1) + dos(d.getDate()) + '-' + dos(d.getHours()) + dos(d.getMinutes());
  }

  /* ===================== Prueba activa ===================== */
  function pruebaActiva() {
    var folio = AM.almacen.getActiva(estado.modo);
    var p = folio ? AM.almacen.obtener(folio, estado.modo) : null;
    return (p && p.estado === 'abierta') ? p : null;
  }
  function pruebaParaPanel() {
    return pruebaActiva() || AM.almacen.listar(estado.modo)[0] || null;
  }
  function guardarPrueba(p) {
    try { AM.almacen.guardar(p); return true; }
    catch (e) { notificar(e.message, 'error'); return false; }
  }

  /* ===================== Lectura periódica ===================== */
  function ciclo() {
    var fuente = estado.modo === 'simulado' ? AM.simulador.leer() : AM.api.lecturas();
    var modoAlIniciar = estado.modo;
    fuente.then(function (l) {
      if (modoAlIniciar !== estado.modo) return;
      estado.lectura = l;
      estado.fallos = 0;
      estado.conexion = 'conectado';
      estado.huboConexion = true;
      estado.tendencia.push(l);
      if (estado.tendencia.length > 90) estado.tendencia.shift();
      if (estado.modo === 'real' && !estado.horaEnviada) alConectarESP32();
      if (estado.captura) avanzarCaptura(l);
    }).catch(function () {
      if (modoAlIniciar !== estado.modo) return;
      estado.fallos++;
      if (estado.fallos >= AM.config.FALLOS_PARA_DESCONEXION) {
        estado.conexion = estado.huboConexion ? 'perdida' : 'sin_conexion';
        estado.lectura = null;
        estado.horaEnviada = false;
        if (estado.captura) cancelarCaptura('Se perdió la conexión durante la captura. Repita la medición.');
      }
    }).then(function () {
      if (modoAlIniciar !== estado.modo) return;
      renderVivo();
      estado.temporizador = setTimeout(ciclo, AM.config.INTERVALO_LECTURA_MS);
    });
  }

  function alConectarESP32() {
    estado.horaEnviada = true;
    AM.api.enviarHora().catch(function () { estado.horaEnviada = false; });
    AM.api.listarPruebas().then(function (lista) {
      var n = AM.almacen.combinarDesdeESP32(Array.isArray(lista) ? lista : (lista && lista.pruebas));
      if (n) { notificar(n + ' prueba(s) recuperadas del ESP32.'); renderVista(); }
      AM.almacen.reintentarSincronizacion();
    }).catch(function () {});
  }

  function reiniciarLectura() {
    clearTimeout(estado.temporizador);
    estado.lectura = null;
    estado.tendencia = [];
    estado.fallos = 0;
    estado.huboConexion = false;
    estado.horaEnviada = false;
    estado.conexion = 'conectando';
    if (estado.captura) cancelarCaptura('Captura cancelada por cambio de modo.');
    ciclo();
  }

  /* ===================== Modo ===================== */
  function aplicarModo() {
    var sim = estado.modo === 'simulado';
    document.body.classList.toggle('modo-simulacion', sim);
    $('avisoSimulacion').hidden = !sim;
    document.querySelectorAll('.selector-modo button').forEach(function (b) {
      b.classList.toggle('activo', b.dataset.modo === estado.modo);
      b.setAttribute('aria-pressed', b.dataset.modo === estado.modo);
    });
    $('pieModo').textContent = sim ? 'Modo simulación' : 'Modo real';
  }

  function cambiarModo(m) {
    if (m === estado.modo) return;
    estado.modo = m;
    AM.almacen.setModo(m);
    aplicarModo();
    reiniciarLectura();
    renderVista();
    notificar(m === 'simulado' ? 'Modo simulación activado. Los datos se guardan por separado.' : 'Modo real activado.');
  }

  /* ===================== Navegación ===================== */
  function mostrarVista(v) {
    if (!TITULOS[v]) v = 'panel';
    estado.vista = v;
    document.querySelectorAll('.vista').forEach(function (s) { s.hidden = s.id !== 'vista-' + v; });
    document.querySelectorAll('.navegacion a').forEach(function (a) { a.classList.toggle('activo', a.dataset.vista === v); });
    $('tituloVista').textContent = TITULOS[v];
    $('barraLateral').classList.remove('abierta');
    renderVista();
  }

  function renderVista() {
    renderConexion();
    switch (estado.vista) {
      case 'panel': renderPanel(); break;
      case 'mediciones': renderMediciones(); break;
      case 'historial': renderHistorial(); break;
      case 'analisis': renderAnalisis(); break;
      case 'laboratorio': renderLaboratorio(); break;
      case 'calibracion': renderCalibracion(true); break;
      case 'configuracion': renderConfiguracion(); break;
    }
  }

  /* Actualización tras cada lectura: solo lo que cambia en vivo. */
  function renderVivo() {
    renderConexion();
    if (estado.vista === 'panel') renderPanel();
    if (estado.vista === 'mediciones') renderLecturaMediciones();
    if (estado.vista === 'calibracion') renderCalibracion(false);
  }

  function renderConexion() {
    var c = $('estadoConexion');
    var textos = {
      conectando: 'Conectando…',
      conectado: estado.modo === 'simulado' ? 'ESP32 simulado' : 'ESP32 conectado',
      perdida: 'Conexión perdida',
      sin_conexion: 'ESP32 sin conexión'
    };
    c.className = 'estado-conexion ' + estado.conexion;
    c.querySelector('.texto').textContent = textos[estado.conexion];
  }

  /* ===================== Panel general ===================== */
  function renderPanel() {
    var l = estado.lectura;
    var conectado = estado.conexion === 'conectado';
    $('pConexion').innerHTML = conectado ? indicador('ok', estado.modo === 'simulado' ? 'Simulado en línea' : 'En línea') :
      (estado.conexion === 'conectando' ? indicador('aviso', 'Conectando') : indicador('error', estado.conexion === 'perdida' ? 'Conexión perdida' : 'Sin conexión'));
    function sensorTexto(s, calib) {
      if (!l) return indicador('aviso', 'Sin datos');
      if (s.estado !== 'ok') return indicador('error', TEXTO_SENSOR[s.estado] || s.estado);
      return calib ? indicador('ok', 'En operación') : indicador('aviso', 'Sin calibración');
    }
    $('pSensorTurb').innerHTML = sensorTexto(l && l.turbidez, l && l.turbidez.calibrada);
    $('pSensorPh').innerHTML = sensorTexto(l && l.ph, l && l.ph.calibrado && typeof l.ph.valor === 'number');
    $('pUltima').textContent = l ? fmtFecha(l.ts) : (estado.tendencia.length ? fmtFecha(estado.tendencia[estado.tendencia.length - 1].ts) : '—');

    $('pOrigenLectura').textContent = l ? (l.origen === 'simulado' ? 'Simulado · muestra de ' + l.muestraSimulada : 'Sensor real') : '';
    $('pTurbActual').textContent = l ? fmtTurb(l.turbidez) : '—';
    $('pTurbNota').textContent = l ? notaTurb(l.turbidez) : '';
    $('pPhActual').textContent = l ? fmtPh(l.ph) : '—';
    $('pPhNota').textContent = l ? notaPh(l.ph) : '';
    renderTendencia();

    var p = pruebaParaPanel();
    var alertas = AM.clasificacion.alertasLectura(l, estado.conexion === 'conectando' ? 'conectado' : estado.conexion, estado.modo);
    if (p) {
      $('pFolio').textContent = p.folio;
      $('pEstadoPrueba').textContent = p.estado === 'abierta' ? 'En curso' : 'Finalizada';
      $('pTurbEnt').textContent = fmtTurb(p.entrada && p.entrada.turbidez);
      $('pTurbSal').textContent = fmtTurb(p.salida && p.salida.turbidez);
      $('pPhEnt').textContent = fmtPh(p.entrada && p.entrada.ph);
      $('pPhSal').textContent = fmtPh(p.salida && p.salida.ph);
      var red = AM.calc.reduccionTurbidez(p);
      $('pReduccion').textContent = red === null ? 'No calculable' : red.toFixed(1) + ' %' + (p.entrada.turbidez.unidad === 'REL' ? ' (señal relativa)' : '');
      $('pVolIni').textContent = num(p.volumenInicialL, 1) + ' L';
      $('pVolRec').textContent = num(p.volumenRecuperadoL, 1) + ' L';
      $('pTiempo').textContent = p.cronometroInicio ? 'En curso' : num(p.tiempoMin, 1) + ' min';
      var q = AM.calc.caudal(p);
      $('pCaudal').textContent = q === null ? '—' : q.toFixed(3) + ' L/min';
      $('pClasificacion').innerHTML = chipClasificacion(AM.clasificacion.clasificar(p));
      alertas = alertas.concat(AM.clasificacion.alertasPrueba(p));
    } else {
      $('pFolio').textContent = '— sin pruebas registradas';
      $('pEstadoPrueba').textContent = '';
      ['pTurbEnt', 'pTurbSal', 'pPhEnt', 'pPhSal', 'pReduccion', 'pVolIni', 'pVolRec', 'pTiempo', 'pCaudal'].forEach(function (id) { $(id).textContent = '—'; });
      $('pClasificacion').innerHTML = chipClasificacion(AM.clasificacion.clasificar(null));
      alertas.push({ nivel: 'info', codigo: 'sin_prueba', mensaje: 'No hay pruebas registradas. Cree una en el módulo Mediciones.' });
    }
    renderAlertas($('pAlertas'), alertas);
  }

  function renderAlertas(ul, alertas) {
    var orden = { critica: 0, advertencia: 1, info: 2 };
    alertas.sort(function (a, b) { return orden[a.nivel] - orden[b.nivel]; });
    if (!alertas.length) { ul.innerHTML = '<li class="alerta alerta-ok">' + indicador('ok', 'Sin alertas activas.') + '</li>'; return; }
    var etiqueta = { critica: 'Crítica', advertencia: 'Advertencia', info: 'Aviso' };
    ul.innerHTML = alertas.map(function (a) {
      return '<li class="alerta alerta-' + a.nivel + '"><span class="alerta-nivel">' + etiqueta[a.nivel] + '</span><span>' + esc(a.mensaje) + '</span></li>';
    }).join('');
  }

  function renderTendencia() {
    var cont = $('gTendencia');
    var datos = estado.tendencia;
    if (!datos.length) return AM.graficas.sinDatos(cont, 'Esperando lecturas…');
    var ultima = datos[datos.length - 1];
    var unidad = ultima.turbidez.unidad;
    var pts = datos.filter(function (l) { return l.turbidez.unidad === unidad; }).map(function (l) { return { x: l.ts, y: l.turbidez.valor }; });
    AM.graficas.lineas(cont, {
      series: [{ nombre: 'Turbidez', color: AM.graficas.COLORES.unica, puntos: pts }],
      unidad: AM.calc.unidadTexto(unidad), decimales: unidad === 'V' ? 3 : 2, alto: 170,
      vacio: 'Esperando lecturas…'
    });
  }

  /* ===================== Mediciones ===================== */
  function muestraSeleccionada() {
    var r = document.querySelector('input[name="muestra"]:checked');
    return r ? r.value : 'entrada';
  }

  function renderMediciones() {
    var p = pruebaActiva();
    $('mSinPrueba').hidden = !!p;
    $('mConPrueba').hidden = !p;
    $('mSimControles').hidden = estado.modo !== 'simulado';
    if (estado.modo === 'simulado') {
      $('selEscenario').value = AM.simulador.getEscenario();
      $('descEscenario').textContent = AM.simulador.ESCENARIOS.filter(function (e) { return e.id === AM.simulador.getEscenario(); })[0].descripcion;
    }
    if (!p) return;

    $('mFolio').textContent = p.folio;
    $('mEstado').textContent = 'En curso';
    $('mCreada').textContent = 'Creada ' + fmtFecha(p.creada, false) + (p.responsable ? ' · ' + p.responsable : '');
    AM.simulador.setMuestra(muestraSeleccionada());
    $('btnCapturar').textContent = 'Capturar medición de ' + muestraSeleccionada();
    renderLecturaMediciones();

    // Comparación
    function fila(nombre, a, b) { return '<tr><td>' + nombre + '</td><td class="num">' + a + '</td><td class="num">' + b + '</td></tr>'; }
    var e = p.entrada, s = p.salida;
    $('mComparacion').innerHTML =
      fila('Turbidez', fmtTurb(e && e.turbidez), fmtTurb(s && s.turbidez)) +
      fila('pH', fmtPh(e && e.ph), fmtPh(s && s.ph)) +
      fila('Fecha', e ? fmtFecha(e.fecha) : '—', s ? fmtFecha(s.fecha) : '—') +
      fila('Origen', e ? e.origen : '—', s ? s.origen : '—') +
      fila('Estabilidad', e ? (e.estable === false ? 'Inestable' : 'Estable') : '—', s ? (s.estable === false ? 'Inestable' : 'Estable') : '—');
    var red = AM.calc.reduccionTurbidez(p);
    $('mReduccion').textContent = red !== null ? 'Reducción de turbidez: ' + red.toFixed(1) + ' %' + (e.turbidez.unidad === 'REL' ? ' (señal relativa, no equivale a UNT).' : '.') :
      (e && s ? 'Reducción no calculable: las mediciones no están en la misma unidad válida (UNT o % relativo).' : 'Capture entrada y salida para calcular la reducción.');

    // Volumen y tiempo
    var f = $('formVolumen');
    if (document.activeElement.form !== f) {
      f.volumenInicialL.value = p.volumenInicialL != null ? p.volumenInicialL : '';
      f.volumenRecuperadoL.value = p.volumenRecuperadoL != null ? p.volumenRecuperadoL : '';
      f.tiempoMin.value = p.tiempoMin != null ? p.tiempoMin : '';
    }
    var q = AM.calc.caudal(p);
    $('mCaudal').value = q === null ? '' : q.toFixed(3);
    $('btnCronometro').textContent = p.cronometroInicio ? 'Detener cronómetro' : 'Iniciar cronómetro';
    actualizarCronometro();

    $('mObservaciones').innerHTML = (p.observaciones || []).slice().reverse().map(function (o) {
      return '<li><span class="texto-tenue">' + fmtFecha(o.fecha, false) + (o.autor ? ' · ' + esc(o.autor) : '') + '</span>' + esc(o.texto) + '</li>';
    }).join('') || '<li class="texto-tenue">Sin observaciones.</li>';
  }

  function renderLecturaMediciones() {
    var l = estado.lectura;
    $('mTurb').textContent = l ? fmtTurb(l.turbidez) : '—';
    $('mTurbNota').textContent = l ? notaTurb(l.turbidez) : (estado.conexion === 'conectado' ? '' : 'Sin conexión con el ESP32');
    $('mPh').textContent = l ? fmtPh(l.ph) : '—';
    $('mPhNota').textContent = l ? notaPh(l.ph) : '';
    $('btnCapturar').disabled = !l || !!estado.captura;
  }

  function actualizarCronometro() {
    var p = pruebaActiva();
    var span = $('mCronometro');
    if (!p || !p.cronometroInicio) { span.textContent = ''; return; }
    var s = Math.floor((Date.now() - p.cronometroInicio) / 1000);
    span.textContent = 'Transcurrido ' + dos(Math.floor(s / 3600)) + ':' + dos(Math.floor(s / 60) % 60) + ':' + dos(s % 60);
  }

  function mensajeMedicion(texto, tipo) {
    var m = $('mMensaje');
    m.hidden = !texto;
    m.className = 'mensaje' + (tipo ? ' mensaje-' + tipo : '');
    m.textContent = texto || '';
  }

  function iniciarCaptura() {
    var p = pruebaActiva();
    if (!p) return;
    if (estado.conexion !== 'conectado' || !estado.lectura) { mensajeMedicion('No hay lecturas disponibles. Verifique la conexión con el ESP32.', 'error'); return; }
    var tipo = muestraSeleccionada();
    if (p[tipo] && !confirm('La prueba ya tiene una medición de ' + tipo + '. ¿Reemplazarla?')) return;
    estado.captura = { tipo: tipo, folio: p.folio, lecturas: [], objetivo: Math.max(3, AM.config.LECTURAS_POR_CAPTURA | 0) };
    $('mProgreso').hidden = false;
    actualizarProgreso();
    mensajeMedicion('Capturando ' + tipo + '. Mantenga los sensores sumergidos y sin mover.', 'info');
    renderLecturaMediciones();
  }

  function actualizarProgreso() {
    var c = estado.captura;
    if (!c) return;
    var pct = Math.round(100 * c.lecturas.length / c.objetivo);
    $('mProgreso').querySelector('.progreso-barra').style.width = pct + '%';
    $('mProgreso').querySelector('span').textContent = c.lecturas.length + ' de ' + c.objetivo + ' lecturas';
  }

  function cancelarCaptura(motivo) {
    estado.captura = null;
    $('mProgreso').hidden = true;
    mensajeMedicion(motivo, 'error');
    renderLecturaMediciones();
  }

  function avanzarCaptura(l) {
    var c = estado.captura;
    c.lecturas.push(l);
    actualizarProgreso();
    if (c.lecturas.length < c.objetivo) return;
    estado.captura = null;
    $('mProgreso').hidden = true;
    terminarCaptura(c);
    renderLecturaMediciones();
  }

  function estadistica(valores) {
    var n = valores.length;
    if (!n) return null;
    var media = valores.reduce(function (a, b) { return a + b; }, 0) / n;
    var desv = Math.sqrt(valores.reduce(function (a, b) { return a + (b - media) * (b - media); }, 0) / n);
    return { media: media, desv: desv };
  }

  function resumirSensor(lecturas, clave) {
    var ultimo = lecturas[lecturas.length - 1][clave];
    // Válida = sensor en estado "ok" (y misma unidad en turbidez). Un pH sin calibrar es válido
    // pero solo aporta voltaje.
    var validas = lecturas.map(function (l) { return l[clave]; }).filter(function (s) {
      return s.estado === 'ok' && (clave !== 'turbidez' || (s.unidad === ultimo.unidad && typeof s.valor === 'number'));
    });
    var voltajes = validas.map(function (s) { return s.voltaje; }).filter(function (v) { return typeof v === 'number'; });
    var ev = estadistica(voltajes);
    var r = { estado: ultimo.estado, valor: null, voltaje: ev ? Math.round(ev.media * 1000) / 1000 : null, desv: null, n: validas.length };
    if (clave === 'turbidez') { r.unidad = ultimo.unidad; r.calibrada = ultimo.calibrada === true; }
    else { r.calibrado = ultimo.calibrado === true; }
    // Se exige que la mayoría de las lecturas sean válidas.
    if (validas.length < Math.ceil(lecturas.length * 0.6)) {
      if (r.estado === 'ok') r.estado = 'inestable';
      return r;
    }
    r.estado = 'ok';
    var valores = validas.map(function (s) { return s.valor; }).filter(function (v) { return typeof v === 'number'; });
    if (valores.length === validas.length) {
      var e = estadistica(valores);
      r.valor = Math.round(e.media * 1000) / 1000;
      r.desv = Math.round(e.desv * 1000) / 1000;
    } else {
      r.calibrado = false; // sin valor de pH: solo voltaje
      r.desv = ev ? Math.round(ev.desv * 1000) / 1000 : null;
    }
    return r;
  }

  function terminarCaptura(c) {
    var p = AM.almacen.obtener(c.folio, estado.modo);
    if (!p || p.estado !== 'abierta') { mensajeMedicion('La prueba ya no está abierta.', 'error'); return; }
    var t = resumirSensor(c.lecturas, 'turbidez');
    var ph = resumirSensor(c.lecturas, 'ph');
    if (t.estado !== 'ok' && ph.estado !== 'ok') {
      mensajeMedicion('Captura rechazada: ambos sensores entregaron lecturas inválidas. Revise conexiones y repita.', 'error');
      return;
    }
    var estable = true;
    if (t.estado === 'ok' && t.valor > 0 && t.desv / t.valor > AM.config.ESTABILIDAD_TURBIDEZ_REL_MAX) estable = false;
    if (ph.estado === 'ok' && typeof ph.valor === 'number' && ph.desv > AM.config.ESTABILIDAD_PH_MAX) estable = false;
    p[c.tipo] = {
      fecha: Date.now(),
      origen: estado.modo === 'simulado' ? 'simulado' : 'real',
      turbidez: t, ph: ph,
      nLecturas: c.lecturas.length,
      estable: estable,
      escenario: estado.modo === 'simulado' ? AM.simulador.getEscenario() : null
    };
    if (!guardarPrueba(p)) return;
    var avisos = [];
    if (t.estado !== 'ok') avisos.push('turbidez inválida');
    if (ph.estado !== 'ok') avisos.push('pH inválido');
    if (!estable) avisos.push('lecturas inestables');
    mensajeMedicion('Medición de ' + c.tipo + ' guardada en ' + p.folio + (avisos.length ? ' con observaciones: ' + avisos.join(', ') + '.' : '.'), avisos.length ? 'aviso' : 'ok');
    renderMediciones();
  }

  function guardarManual(ev) {
    ev.preventDefault();
    var p = pruebaActiva();
    if (!p) return;
    var f = ev.target;
    var tipo = muestraSeleccionada();
    var turb = numeroDe(f.turbidez.value), ph = numeroDe(f.ph.value);
    if (turb === null && ph === null) { notificar('Capture al menos un valor.', 'error'); return; }
    if (ph !== null && (ph < 0 || ph > 14)) { notificar('El pH debe estar entre 0 y 14.', 'error'); return; }
    if (turb !== null && turb < 0) { notificar('La turbidez no puede ser negativa.', 'error'); return; }
    if (p[tipo] && !confirm('La prueba ya tiene una medición de ' + tipo + '. ¿Reemplazarla?')) return;
    var unidad = f.unidad.value;
    p[tipo] = {
      fecha: Date.now(),
      origen: 'manual',
      instrumento: f.instrumento.value.trim(),
      turbidez: { estado: turb === null ? 'sin_dato' : 'ok', valor: turb, unidad: unidad, voltaje: null, calibrada: turb !== null && unidad === 'UNT', n: 1 },
      ph: { estado: ph === null ? 'sin_dato' : 'ok', valor: ph, voltaje: null, calibrado: ph !== null, n: 1 },
      nLecturas: 1,
      estable: true
    };
    if (!guardarPrueba(p)) return;
    f.reset();
    f.hidden = true;
    mensajeMedicion('Medición manual de ' + tipo + ' guardada.', 'ok');
    renderMediciones();
  }

  function guardarVolumen(ev) {
    ev.preventDefault();
    var p = pruebaActiva();
    if (!p) return;
    var f = ev.target;
    var vi = numeroDe(f.volumenInicialL.value), vr = numeroDe(f.volumenRecuperadoL.value), t = numeroDe(f.tiempoMin.value);
    if ([vi, vr, t].some(function (x) { return x !== null && x < 0; })) { notificar('Los valores no pueden ser negativos.', 'error'); return; }
    if (t === 0) { notificar('El tiempo de filtración debe ser mayor que cero.', 'error'); return; }
    if (vi !== null && vr !== null && vr > vi * 1.05) { notificar('El volumen recuperado no puede superar al alimentado.', 'error'); return; }
    p.volumenInicialL = vi; p.volumenRecuperadoL = vr; p.tiempoMin = t;
    if (guardarPrueba(p)) { notificar('Volumen y tiempo guardados.'); renderMediciones(); }
  }

  function alternarCronometro() {
    var p = pruebaActiva();
    if (!p) return;
    if (!p.cronometroInicio) {
      if (p.tiempoMin != null && !confirm('Ya hay un tiempo registrado (' + p.tiempoMin + ' min). ¿Reemplazarlo con el cronómetro?')) return;
      p.cronometroInicio = Date.now();
      notificar('Cronómetro iniciado. Se conserva aunque recargue la página.');
    } else {
      p.tiempoMin = Math.round((Date.now() - p.cronometroInicio) / 6000) / 10;
      p.cronometroInicio = null;
      notificar('Tiempo registrado: ' + p.tiempoMin + ' min.');
    }
    if (guardarPrueba(p)) renderMediciones();
  }

  function agregarObservacion(ev) {
    ev.preventDefault();
    var p = pruebaActiva();
    var texto = ev.target.texto.value.trim();
    if (!p || !texto) return;
    p.observaciones = p.observaciones || [];
    p.observaciones.push({ fecha: Date.now(), texto: texto, autor: p.responsable || '' });
    if (guardarPrueba(p)) { ev.target.reset(); renderMediciones(); }
  }

  function finalizarPrueba() {
    var p = pruebaActiva();
    if (!p) return;
    var faltantes = [];
    if (!p.entrada) faltantes.push('medición de entrada');
    if (!p.salida) faltantes.push('medición de salida');
    if (p.volumenRecuperadoL == null) faltantes.push('volumen recuperado');
    if (p.tiempoMin == null && !p.cronometroInicio) faltantes.push('tiempo de filtración');
    var texto = '<p>Al finalizar, la prueba <strong>' + esc(p.folio) + '</strong> ya no admite nuevas capturas de sensores. Los resultados de laboratorio se pueden agregar después.</p>';
    if (p.cronometroInicio) texto += '<p>El cronómetro está en marcha: se detendrá y se registrará el tiempo.</p>';
    if (faltantes.length) texto += '<p class="mensaje mensaje-aviso">Falta: ' + esc(faltantes.join(', ')) + '. La prueba quedará incompleta.</p>';
    texto += '<p>Clasificación preliminar: ' + chipClasificacion(AM.clasificacion.clasificar(p)) + '</p>';
    abrirModal('Finalizar prueba', texto, [
      { texto: 'Cancelar', accion: cerrarModal },
      { texto: 'Finalizar', clase: 'primario', accion: function () {
        if (p.cronometroInicio) { p.tiempoMin = Math.round((Date.now() - p.cronometroInicio) / 6000) / 10; p.cronometroInicio = null; }
        p.estado = 'finalizada';
        p.finalizada = Date.now();
        p.clasificacionAlFinalizar = AM.clasificacion.clasificar(p).codigo;
        if (guardarPrueba(p)) {
          AM.almacen.setActiva(null, estado.modo);
          cerrarModal();
          notificar('Prueba ' + p.folio + ' finalizada. Exporte el CSV como evidencia.');
          renderMediciones();
        }
      } }
    ]);
  }

  /* ===================== Historial ===================== */
  function pruebasFiltradas() {
    var q = $('fBuscar').value.trim().toLowerCase();
    var cl = $('fClasif').value, es = $('fEstado').value;
    var desde = $('fDesde').value ? new Date($('fDesde').value + 'T00:00:00').getTime() : null;
    var hasta = $('fHasta').value ? new Date($('fHasta').value + 'T23:59:59').getTime() : null;
    return AM.almacen.listar(estado.modo).filter(function (p) {
      if (es && p.estado !== es) return false;
      if (desde && p.creada < desde) return false;
      if (hasta && p.creada > hasta) return false;
      if (cl && AM.clasificacion.clasificar(p).codigo !== cl) return false;
      if (q) {
        var texto = [p.folio, p.responsable, p.descripcion].concat((p.observaciones || []).map(function (o) { return o.texto; })).join(' ').toLowerCase();
        if (texto.indexOf(q) < 0) return false;
      }
      return true;
    });
  }

  function unidadPrueba(p) {
    var a = p.entrada && p.entrada.turbidez && p.entrada.turbidez.valor != null ? p.entrada.turbidez.unidad : null;
    var b = p.salida && p.salida.turbidez && p.salida.turbidez.valor != null ? p.salida.turbidez.unidad : null;
    if (a && b && a !== b) return AM.calc.unidadTexto(a) + ' / ' + AM.calc.unidadTexto(b);
    return AM.calc.unidadTexto(a || b) || '—';
  }
  function valorTurb(m) { return m && m.turbidez && typeof m.turbidez.valor === 'number' ? m.turbidez.valor : null; }
  function valorPh(m) { return m && m.ph && typeof m.ph.valor === 'number' ? m.ph.valor : null; }

  function renderHistorial() {
    var lista = pruebasFiltradas();
    var total = AM.almacen.listar(estado.modo).length;
    $('hConteo').textContent = lista.length + ' de ' + total + ' prueba(s) · ' + (estado.modo === 'simulado' ? 'datos SIMULADOS' : 'datos reales');
    var tbody = $('tablaHistorial').querySelector('tbody');
    if (!lista.length) { tbody.innerHTML = '<tr><td colspan="15" class="vacio">Sin registros' + (total ? ' con estos filtros' : '') + '.</td></tr>'; return; }
    tbody.innerHTML = lista.map(function (p) {
      var red = AM.calc.reduccionTurbidez(p), q = AM.calc.caudal(p);
      var dTurb = p.salida && p.salida.turbidez && p.salida.turbidez.unidad === 'V' ? 3 : 2;
      return '<tr data-folio="' + esc(p.folio) + '">' +
        '<td class="folio">' + esc(p.folio) + '</td>' +
        '<td>' + fmtFecha(p.creada, false) + '</td>' +
        '<td class="num">' + num(valorTurb(p.entrada), dTurb) + '</td>' +
        '<td class="num">' + num(valorTurb(p.salida), dTurb) + '</td>' +
        '<td>' + esc(unidadPrueba(p)) + '</td>' +
        '<td class="num">' + (red === null ? '—' : red.toFixed(1) + ' %') + '</td>' +
        '<td class="num">' + num(valorPh(p.entrada), 2) + '</td>' +
        '<td class="num">' + num(valorPh(p.salida), 2) + '</td>' +
        '<td class="num">' + num(p.volumenInicialL, 1) + ' / ' + num(p.volumenRecuperadoL, 1) + '</td>' +
        '<td class="num">' + num(p.tiempoMin, 1) + '</td>' +
        '<td class="num">' + (q === null ? '—' : q.toFixed(3)) + '</td>' +
        '<td>' + chipClasificacion(AM.clasificacion.clasificar(p)) + '</td>' +
        '<td>' + AM.calc.estadoCalibracion(p) + '</td>' +
        '<td><span class="origen origen-' + AM.calc.origenDatos(p).replace(/\W+/g, '') + '">' + esc(AM.calc.origenDatos(p)) + '</span></td>' +
        '<td>' + (p.estado === 'abierta' ? 'Abierta' : 'Finalizada') + '</td></tr>';
    }).join('');
  }

  function detalleMedicion(nombre, m) {
    if (!m) return '<h3>' + nombre + '</h3><p class="texto-tenue">Sin medición.</p>';
    return '<h3>' + nombre + '</h3><dl class="datos">' +
      '<div><dt>Fecha</dt><dd>' + fmtFecha(m.fecha) + '</dd></div>' +
      '<div><dt>Origen</dt><dd>' + esc(m.origen) + (m.instrumento ? ' (' + esc(m.instrumento) + ')' : '') + '</dd></div>' +
      '<div><dt>Turbidez</dt><dd>' + fmtTurb(m.turbidez) + ' · ' + esc(notaTurb(m.turbidez)) + '</dd></div>' +
      '<div><dt>Voltaje turbidez</dt><dd>' + num(m.turbidez && m.turbidez.voltaje, 3) + ' V</dd></div>' +
      '<div><dt>pH</dt><dd>' + fmtPh(m.ph) + ' · ' + esc(notaPh(m.ph)) + '</dd></div>' +
      '<div><dt>Voltaje pH</dt><dd>' + num(m.ph && m.ph.voltaje, 3) + ' V</dd></div>' +
      '<div><dt>Lecturas promediadas</dt><dd>' + (m.nLecturas || 1) + (m.estable === false ? ' · inestable' : '') + '</dd></div>' +
      '</dl>';
  }

  function abrirDetalle(folio) {
    var p = AM.almacen.obtener(folio, estado.modo);
    if (!p) return;
    var c = AM.clasificacion.clasificar(p);
    var lab = p.laboratorio || {};
    var red = AM.calc.reduccionTurbidez(p), q = AM.calc.caudal(p);
    var html = (p.modo === 'simulado' ? '<p class="mensaje mensaje-aviso">Registro SIMULADO (escenario: ' + esc(p.escenarioSimulado || '—') + '). No es un resultado experimental.</p>' : '') +
      '<dl class="datos">' +
      '<div><dt>Estado</dt><dd>' + (p.estado === 'abierta' ? 'Abierta' : 'Finalizada ' + fmtFecha(p.finalizada, false)) + '</dd></div>' +
      '<div><dt>Creada</dt><dd>' + fmtFecha(p.creada) + '</dd></div>' +
      '<div><dt>Responsable</dt><dd>' + esc(p.responsable || '—') + '</dd></div>' +
      '<div><dt>Descripción</dt><dd>' + esc(p.descripcion || '—') + '</dd></div>' +
      '<div><dt>Reducción de turbidez</dt><dd>' + (red === null ? 'No calculable' : red.toFixed(1) + ' %') + '</dd></div>' +
      '<div><dt>Volumen alimentado / recuperado</dt><dd>' + num(p.volumenInicialL, 1) + ' / ' + num(p.volumenRecuperadoL, 1) + ' L</dd></div>' +
      '<div><dt>Tiempo · caudal</dt><dd>' + num(p.tiempoMin, 1) + ' min · ' + (q === null ? '—' : q.toFixed(3) + ' L/min') + '</dd></div>' +
      '<div><dt>Calibración</dt><dd>' + AM.calc.estadoCalibracion(p) + '</dd></div>' +
      '<div><dt>Origen</dt><dd>' + esc(AM.calc.origenDatos(p)) + '</dd></div>' +
      (p.modo === 'real' ? '<div><dt>Copia en ESP32</dt><dd>' + (p.sincronizadoESP32 ? 'Sí' : 'Pendiente') + '</dd></div>' : '') +
      '</dl><div class="rejilla-2">' + detalleMedicion('Entrada', p.entrada) + detalleMedicion('Salida', p.salida) + '</div>' +
      '<h3>Clasificación</h3><p>' + chipClasificacion(c) + '</p><ul>' + c.motivos.map(function (m) { return '<li>' + esc(m) + '</li>'; }).join('') + '</ul>' +
      '<h3>Laboratorio</h3><p>E. coli: ' + esc(lab.ecoli || 'no_realizada').replace(/_/g, ' ') + ' · Color: ' + num(lab.colorUC, 1) + ' UC · Otros parámetros: ' + esc(lab.fisicoquimicosCompletos || 'pendiente') + (lab.notas ? '<br>' + esc(lab.notas) : '') + '</p>' +
      '<h3>Observaciones</h3><ul>' + ((p.observaciones || []).map(function (o) { return '<li>' + fmtFecha(o.fecha, false) + ' · ' + esc(o.texto) + '</li>'; }).join('') || '<li class="texto-tenue">Sin observaciones.</li>') + '</ul>' +
      '<h3>Alertas</h3><ul class="lista-alertas" id="detAlertas"></ul>';
    var botones = [{ texto: 'Eliminar', clase: 'peligro', accion: function () {
      if (!confirm('¿Eliminar definitivamente la prueba ' + p.folio + '? Esta acción no se puede deshacer.')) return;
      AM.almacen.eliminar(p.folio, estado.modo);
      cerrarModal(); notificar('Prueba eliminada.'); renderVista();
    } }];
    botones.push({ texto: 'Laboratorio', accion: function () { cerrarModal(); $('lPrueba').dataset.seleccion = p.folio; location.hash = 'laboratorio'; } });
    if (p.estado === 'abierta') botones.push({ texto: 'Reanudar prueba', clase: 'primario', accion: function () { AM.almacen.setActiva(p.folio, estado.modo); cerrarModal(); location.hash = 'mediciones'; } });
    else botones.push({ texto: 'Cerrar', clase: 'primario', accion: cerrarModal });
    abrirModal('Prueba ' + p.folio, html, botones);
    renderAlertas($('detAlertas'), AM.clasificacion.alertasPrueba(p));
  }

  function csvCampo(v) {
    if (v === null || v === undefined) return '';
    var s = String(v);
    if (typeof v === 'string' && /^[=+\-@]/.test(s)) s = "'" + s; // evita fórmulas en Excel
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  function exportarCSV() {
    var lista = pruebasFiltradas();
    if (!lista.length) { notificar('No hay registros para exportar.', 'error'); return; }
    var columnas = ['folio', 'modo', 'origen_datos', 'estado', 'fecha_inicio', 'fecha_fin', 'responsable', 'descripcion',
      'fecha_medicion_entrada', 'fecha_medicion_salida', 'turbidez_entrada', 'turbidez_salida', 'unidad_turbidez',
      'voltaje_turbidez_entrada_v', 'voltaje_turbidez_salida_v', 'reduccion_turbidez_pct', 'ph_entrada', 'ph_salida',
      'volumen_inicial_l', 'volumen_recuperado_l', 'tiempo_filtracion_min', 'caudal_promedio_l_min',
      'clasificacion', 'motivo_clasificacion', 'estado_calibracion', 'ecoli', 'coliformes_totales', 'color_uc',
      'turbidez_lab_unt', 'ph_lab', 'otros_parametros_nom127', 'responsable_lab', 'notas_lab', 'observaciones', 'escenario_simulado'];
    var filas = lista.map(function (p) {
      var c = AM.clasificacion.clasificar(p), lab = p.laboratorio || {};
      return [p.folio, p.modo, AM.calc.origenDatos(p), p.estado, fmtIso(p.creada), fmtIso(p.finalizada), p.responsable, p.descripcion,
        p.entrada ? fmtIso(p.entrada.fecha) : '', p.salida ? fmtIso(p.salida.fecha) : '',
        valorTurb(p.entrada), valorTurb(p.salida), unidadPrueba(p),
        p.entrada && p.entrada.turbidez ? p.entrada.turbidez.voltaje : null, p.salida && p.salida.turbidez ? p.salida.turbidez.voltaje : null,
        AM.calc.reduccionTurbidez(p), valorPh(p.entrada), valorPh(p.salida),
        p.volumenInicialL, p.volumenRecuperadoL, p.tiempoMin, AM.calc.caudal(p),
        c.etiqueta, c.motivos.join(' | '), AM.calc.estadoCalibracion(p), lab.ecoli, lab.coliformesTotales, lab.colorUC,
        lab.turbidezLabUNT, lab.phLab, lab.fisicoquimicosCompletos, lab.responsable, lab.notas,
        (p.observaciones || []).map(function (o) { return fmtIso(o.fecha) + ' ' + o.texto; }).join(' | '), p.escenarioSimulado
      ].map(csvCampo).join(',');
    });
    var contenido = '\ufeff' + columnas.join(',') + '\r\n' + filas.join('\r\n') + '\r\n';
    var nombre = AM.config.NOMBRE_SISTEMA.replace(/\W+/g, '') + '_historial_' + (estado.modo === 'simulado' ? 'SIMULADO' : 'REAL') + '_' + marcaArchivo() + '.csv';
    descargar(nombre, contenido, 'text/csv;charset=utf-8');
    notificar('CSV exportado: ' + nombre);
  }

  function exportarRespaldo() {
    var nombre = AM.config.NOMBRE_SISTEMA.replace(/\W+/g, '') + '_respaldo_' + (estado.modo === 'simulado' ? 'SIMULADO' : 'REAL') + '_' + marcaArchivo() + '.json';
    descargar(nombre, AM.almacen.exportarRespaldo(estado.modo), 'application/json');
    notificar('Respaldo exportado: ' + nombre);
  }

  function importarRespaldo(ev) {
    var archivo = ev.target.files[0];
    if (!archivo) return;
    var lector = new FileReader();
    lector.onload = function () {
      try {
        var r = AM.almacen.importarRespaldo(lector.result, estado.modo);
        notificar(r.agregadas + ' prueba(s) importadas' + (r.rechazadas ? '; ' + r.rechazadas + ' rechazadas por no corresponder al modo actual.' : '.'), r.rechazadas ? 'aviso' : '');
        renderVista();
      } catch (e) { notificar('Archivo no válido: ' + e.message, 'error'); }
      ev.target.value = '';
    };
    lector.readAsText(archivo);
  }

  /* ===================== Gráficas y análisis ===================== */
  function renderAnalisis() {
    var unidad = $('aUnidad').value;
    var lista = AM.almacen.listar(estado.modo).slice().reverse();
    if ($('aAlcance').value === 'finalizadas') lista = lista.filter(function (p) { return p.estado === 'finalizada'; });
    var C = AM.graficas.COLORES;
    var uTxt = AM.calc.unidadTexto(unidad);

    function turbEn(m) { return m && m.turbidez && m.turbidez.estado === 'ok' && m.turbidez.unidad === unidad && typeof m.turbidez.valor === 'number' ? m.turbidez.valor : null; }
    function phEn(m) { return m && m.ph && m.ph.estado === 'ok' && m.ph.calibrado && typeof m.ph.valor === 'number' ? m.ph.valor : null; }

    var conTurb = lista.filter(function (p) { return turbEn(p.entrada) !== null || turbEn(p.salida) !== null; });
    AM.graficas.barras($('gTurbidez'), {
      categorias: conTurb.map(function (p) { return p.folio; }),
      series: [
        { nombre: 'Entrada', color: C.entrada, valores: conTurb.map(function (p) { return turbEn(p.entrada); }) },
        { nombre: 'Salida', color: C.salida, valores: conTurb.map(function (p) { return turbEn(p.salida); }) }
      ],
      unidad: uTxt, decimales: 2,
      referencia: unidad === 'UNT' ? { valor: AM.REFERENCIAS.turbidezMaxUNT, etiqueta: 'Referencia 4.0 UNT' } : null,
      vacio: 'Sin pruebas con turbidez válida en ' + uTxt + '.'
    });

    var conPh = lista.filter(function (p) { return phEn(p.entrada) !== null || phEn(p.salida) !== null; });
    AM.graficas.barras($('gPh'), {
      categorias: conPh.map(function (p) { return p.folio; }),
      series: [
        { nombre: 'Entrada', color: C.entrada, valores: conPh.map(function (p) { return phEn(p.entrada); }) },
        { nombre: 'Salida', color: C.salida, valores: conPh.map(function (p) { return phEn(p.salida); }) }
      ],
      unidad: 'pH', decimales: 2, ticks: [0, 2, 4, 6, 8, 10, 12, 14],
      banda: { min: AM.REFERENCIAS.phMin, max: AM.REFERENCIAS.phMax, etiqueta: 'Intervalo de referencia 6.5 – 8.5' },
      vacio: 'Sin pruebas con pH calibrado.'
    });

    var conRed = lista.filter(function (p) { return AM.calc.reduccionTurbidez(p) !== null && p.entrada.turbidez.unidad === unidad; });
    AM.graficas.barras($('gReduccion'), {
      categorias: conRed.map(function (p) { return p.folio; }),
      series: [{ nombre: 'Reducción', color: C.unica, valores: conRed.map(function (p) { return AM.calc.reduccionTurbidez(p); }) }],
      unidad: '%', decimales: 1, maxY: 100,
      vacio: 'Sin pruebas con entrada y salida comparables en ' + uTxt + '.'
    });

    function serieTiempo(sel, clave) {
      return lista.filter(function (p) { return p[clave] && sel(p[clave]) !== null; }).map(function (p) { return { x: p[clave].fecha, y: sel(p[clave]), etiqueta: p.folio + ' · ' + fmtFecha(p[clave].fecha, false) }; });
    }
    var formatoFecha = function (ms) { var d = new Date(ms); return dos(d.getDate()) + '/' + dos(d.getMonth() + 1) + ' ' + dos(d.getHours()) + ':' + dos(d.getMinutes()); };
    AM.graficas.lineas($('gEvolTurb'), {
      series: [{ nombre: 'Salida', color: C.salida, puntos: serieTiempo(turbEn, 'salida') }],
      unidad: uTxt, decimales: 2, formatoX: formatoFecha,
      referencia: unidad === 'UNT' ? { valor: AM.REFERENCIAS.turbidezMaxUNT, etiqueta: 'Referencia 4.0 UNT' } : null,
      vacio: 'Se requieren al menos dos mediciones de salida en ' + uTxt + '.'
    });
    AM.graficas.lineas($('gEvolPh'), {
      series: [{ nombre: 'Salida', color: C.salida, puntos: serieTiempo(phEn, 'salida') }],
      unidad: 'pH', decimales: 2, formatoX: formatoFecha,
      banda: { min: AM.REFERENCIAS.phMin, max: AM.REFERENCIAS.phMax, etiqueta: 'Referencia 6.5 – 8.5' },
      vacio: 'Se requieren al menos dos mediciones de pH de salida.'
    });

    // Resumen
    var conteo = { CONSUMO: 0, NO_POTABLE: 0, NO_APTA: 0, PENDIENTE: 0 };
    lista.forEach(function (p) { conteo[AM.clasificacion.clasificar(p).codigo]++; });
    var reds = conRed.map(function (p) { return AM.calc.reduccionTurbidez(p); });
    var caudales = lista.map(AM.calc.caudal).filter(function (x) { return x !== null; });
    var salidasUNT = lista.filter(function (p) { return turbEn(p.salida) !== null && unidad === 'UNT'; });
    var bajoRef = salidasUNT.filter(function (p) { return turbEn(p.salida) <= AM.REFERENCIAS.turbidezMaxUNT; }).length;
    function prom(a) { return a.length ? a.reduce(function (x, y) { return x + y; }, 0) / a.length : null; }
    $('aResumen').innerHTML = '<table class="tabla tabla-compacta"><tbody>' +
      '<tr><td>Pruebas analizadas</td><td class="num">' + lista.length + '</td></tr>' +
      '<tr><td>Reducción promedio de turbidez (' + uTxt + ')</td><td class="num">' + (prom(reds) === null ? '—' : prom(reds).toFixed(1) + ' %') + '</td></tr>' +
      '<tr><td>Caudal promedio</td><td class="num">' + (prom(caudales) === null ? '—' : prom(caudales).toFixed(3) + ' L/min') + '</td></tr>' +
      '<tr><td>Salidas ≤ 4.0 UNT (calibradas)</td><td class="num">' + (unidad === 'UNT' ? bajoRef + ' de ' + salidasUNT.length : 'N/A') + '</td></tr>' +
      '</tbody></table><table class="tabla tabla-compacta"><thead><tr><th>Clasificación</th><th class="num">Pruebas</th></tr></thead><tbody>' +
      Object.keys(conteo).map(function (k) { return '<tr><td>' + chipClasificacion({ codigo: k, etiqueta: AM.clasificacion.ETIQUETAS[k] }) + '</td><td class="num">' + conteo[k] + '</td></tr>'; }).join('') +
      '</tbody></table>' + (estado.modo === 'simulado' ? '<p class="mensaje mensaje-aviso">Resultados de datos SIMULADOS.</p>' : '');
  }

  /* ===================== Laboratorio ===================== */
  function renderLaboratorio() {
    var sel = $('lPrueba');
    var lista = AM.almacen.listar(estado.modo);
    var preferida = sel.dataset.seleccion || sel.value || AM.almacen.getActiva(estado.modo) || (lista[0] && lista[0].folio);
    delete sel.dataset.seleccion;
    sel.innerHTML = lista.map(function (p) { return '<option value="' + esc(p.folio) + '">' + esc(p.folio) + ' · ' + fmtFecha(p.creada, false) + (p.estado === 'abierta' ? ' (abierta)' : '') + '</option>'; }).join('');
    $('lContenido').hidden = !lista.length;
    if (!lista.length) { sel.innerHTML = '<option>Sin pruebas registradas</option>'; return; }
    if (lista.some(function (p) { return p.folio === preferida; })) sel.value = preferida;
    var p = AM.almacen.obtener(sel.value, estado.modo);
    var lab = p.laboratorio || {};
    var f = $('formLab');
    ['ecoli', 'coliformesTotales', 'fisicoquimicosCompletos', 'responsable', 'fecha', 'notas'].forEach(function (k) { f[k].value = lab[k] || f[k].options && f[k].options[0].value || ''; });
    ['colorUC', 'turbidezLabUNT', 'phLab'].forEach(function (k) { f[k].value = typeof lab[k] === 'number' ? lab[k] : ''; });
    renderClasificacionDetalle(p);
  }

  function filaCriterio(c) {
    var t = { cumple: indicador('ok', 'Cumple'), no_cumple: indicador('error', 'No cumple'), sin_dato: indicador('aviso', 'Sin dato') }[c.resultado];
    var v = c.valor === null ? '—' : (typeof c.valor === 'number' ? c.valor.toFixed(2) + (c.unidad ? ' ' + c.unidad : '') : esc(c.valor));
    return '<tr><td>' + esc(c.parametro) + '</td><td class="num">' + v + '</td><td>' + esc(c.referencia) + '</td><td>' + esc(c.fuente || '') + '</td><td>' + t + '</td></tr>';
  }

  function renderClasificacionDetalle(p) {
    var c = AM.clasificacion.clasificar(p);
    var np = AM.config.NO_POTABLE;
    var html = '<p>' + chipClasificacion(c) + '</p><ul>' + c.motivos.map(function (m) { return '<li>' + esc(m) + '</li>'; }).join('') + '</ul>' +
      '<h3>Consumo humano · referencias NOM-127-SSA1-2021</h3>' +
      '<table class="tabla tabla-compacta"><thead><tr><th>Parámetro</th><th class="num">Valor</th><th>Referencia</th><th>Fuente</th><th>Resultado</th></tr></thead><tbody>' +
      c.consumo.map(filaCriterio).join('') + '</tbody></table>' +
      '<h3>Uso no potable' + (np.usoPrevisto ? ' · ' + esc(np.usoPrevisto) : '') + '</h3>';
    if (!AM.clasificacion.criteriosNoPotableDefinidos(AM.config)) {
      html += '<p class="mensaje mensaje-aviso">Sin criterios validados por Biotecnología. Regístrelos en Configuración.</p>';
    } else {
      html += '<table class="tabla tabla-compacta"><thead><tr><th>Parámetro</th><th class="num">Valor</th><th>Criterio</th><th></th><th>Resultado</th></tr></thead><tbody>' +
        c.noPotable.map(filaCriterio).join('') + '</tbody></table>' +
        '<p class="texto-tenue">Validado por ' + esc(np.validadoPor) + (np.fechaValidacion ? ' el ' + esc(np.fechaValidacion) : '') + '. Fundamento: ' + esc(np.fundamento || 'no registrado') + '.</p>';
    }
    html += '<p class="mensaje mensaje-aviso">El prototipo no certifica la potabilidad del agua. El agua experimental no debe beberse.</p>';
    $('lClasificacion').innerHTML = html;
  }

  function guardarLaboratorio(ev) {
    ev.preventDefault();
    var p = AM.almacen.obtener($('lPrueba').value, estado.modo);
    if (!p) return;
    var f = ev.target;
    var lab = {
      ecoli: f.ecoli.value, coliformesTotales: f.coliformesTotales.value,
      colorUC: numeroDe(f.colorUC.value), turbidezLabUNT: numeroDe(f.turbidezLabUNT.value), phLab: numeroDe(f.phLab.value),
      fisicoquimicosCompletos: f.fisicoquimicosCompletos.value,
      responsable: f.responsable.value.trim(), fecha: f.fecha.value, notas: f.notas.value.trim()
    };
    if (lab.phLab !== null && (lab.phLab < 0 || lab.phLab > 14)) { notificar('El pH debe estar entre 0 y 14.', 'error'); return; }
    if ([lab.colorUC, lab.turbidezLabUNT].some(function (x) { return x !== null && x < 0; })) { notificar('Los valores no pueden ser negativos.', 'error'); return; }
    var hayResultados = lab.ecoli !== 'no_realizada' || lab.coliformesTotales !== 'no_realizada' || lab.colorUC !== null || lab.turbidezLabUNT !== null || lab.phLab !== null || lab.fisicoquimicosCompletos !== 'pendiente';
    if (hayResultados && !lab.responsable) { notificar('Indique el responsable de Biotecnología que reporta los resultados.', 'error'); return; }
    p.laboratorio = lab;
    if (guardarPrueba(p)) { notificar('Resultados de laboratorio guardados en ' + p.folio + '.'); renderLaboratorio(); }
  }


  /* ===================== Calibración ===================== */
  var calDatos = null, calCargando = false;

  function mensajeCal(texto, tipo) {
    var m = $('calMensaje');
    m.hidden = !texto;
    m.className = 'mensaje' + (tipo ? ' mensaje-' + tipo : '');
    m.textContent = texto || '';
  }

  function renderCalibracion(recargar) {
    var real = estado.modo === 'real';
    var conectado = real && estado.conexion === 'conectado';
    $('calAvisoModo').hidden = real;
    document.querySelectorAll('#vista-calibracion button').forEach(function (b) { b.disabled = !conectado; });
    $('calOrigen').textContent = real ? (conectado ? 'ESP32 conectado' : 'ESP32 sin conexión') : 'Simulación';

    var l = estado.lectura;
    function fila(nombre, s, valor) {
      if (!s) return '<tr><td>' + nombre + '</td><td colspan="5" class="texto-tenue">Sin lectura</td></tr>';
      var nivel = s.estado === 'ok' ? 'ok' : (s.estado === 'inestable' ? 'aviso' : 'error');
      return '<tr><td>' + nombre + '</td><td>' + indicador(nivel, TEXTO_SENSOR[s.estado] || s.estado) + '</td>' +
        '<td class="num">' + num(s.voltajeAdc, 3) + ' V</td><td class="num">' + num(s.voltaje, 3) + ' V</td>' +
        '<td class="num">' + (typeof s.desvMv === 'number' ? '± ' + s.desvMv.toFixed(0) + ' mV' : '—') + '</td><td class="num">' + valor + '</td></tr>';
    }
    $('calSenales').innerHTML = fila('Turbidez (GPIO34)', l && l.turbidez, l ? fmtTurb(l.turbidez) : '—') + fila('pH (GPIO35)', l && l.ph, l ? fmtPh(l.ph) : '—');

    if (!real) { calDatos = null; pintarCalibracion(); return; }
    if (conectado && (recargar || !calDatos) && !calCargando) {
      calCargando = true;
      AM.api.obtenerCalibracion().then(function (d) { calDatos = d; pintarCalibracion(); })
        .catch(function (e) { mensajeCal('No se pudo leer la calibración: ' + e.message, 'error'); })
        .then(function () { calCargando = false; });
    } else if (recargar) {
      pintarCalibracion();
    }
  }

  function pintarCalibracion() {
    var d = calDatos;
    if (!d) {
      $('calPhPuntos').innerHTML = '<tr><td colspan="2" class="texto-tenue">' + (estado.modo === 'real' ? 'Conecte el ESP32 para consultar la calibración.' : 'No aplica en simulación.') + '</td></tr>';
      $('calTurbPuntos').innerHTML = '';
      $('calPhEstado').textContent = '';
      $('calTurbRef').textContent = '';
      return;
    }
    var pp = (d.ph && d.ph.puntos) || [];
    $('calPhPuntos').innerHTML = pp.length ? pp.map(function (p) { return '<tr><td class="num">' + p.ph.toFixed(2) + '</td><td class="num">' + p.voltaje_v.toFixed(4) + '</td></tr>'; }).join('') :
      '<tr><td colspan="2" class="texto-tenue">Sin puntos registrados.</td></tr>';
    $('calPhEstado').innerHTML = d.ph.calibrado ?
      indicador('ok', 'Calibrado') + ' · pH = ' + d.ph.pendiente_ph_por_v.toFixed(3) + ' × V + ' + d.ph.ordenada_ph.toFixed(3) + (d.ph.fecha_ms ? ' · ' + fmtFecha(d.ph.fecha_ms, false) : '') + ' · origen: ' + esc(d.ph.origen) :
      indicador('aviso', 'Sin calibrar') + ' · ' + esc(d.ph.problema || '');
    var t = d.turbidez || {};
    $('calTurbRef').innerHTML = typeof t.referencia_clara_v === 'number' ?
      indicador('ok', 'Referencia: ' + t.referencia_clara_v.toFixed(3) + ' V') + (t.fecha_referencia_ms ? ' · ' + fmtFecha(t.fecha_referencia_ms, false) : '') :
      indicador('aviso', 'Sin referencia de agua clara: se reporta voltaje');
    var tp = t.puntos_unt || [];
    $('calTurbPuntos').innerHTML = tp.length ? tp.map(function (p) { return '<tr><td class="num">' + p.unt.toFixed(2) + '</td><td class="num">' + p.voltaje_v.toFixed(4) + '</td></tr>'; }).join('') +
      (tp.length < 2 ? '<tr><td colspan="2" class="texto-tenue">Se requiere al menos otro punto para reportar UNT.</td></tr>' : '') :
      '<tr><td colspan="2" class="texto-tenue">Sin puntos en UNT: no se reportan UNT.</td></tr>';
  }

  function accionCalibracion(cuerpo, confirmacion) {
    if (confirmacion && !confirm(confirmacion)) return;
    mensajeCal('Enviando al ESP32…', 'info');
    AM.api.calibrar(cuerpo).then(function (d) {
      calDatos = d;
      pintarCalibracion();
      mensajeCal(d.mensaje || 'Calibración actualizada.', 'ok');
    }).catch(function (e) { mensajeCal(e.message, 'error'); });
  }

  /* ===================== Configuración ===================== */
  function aplicarTextos() {
    document.querySelectorAll('[data-texto]').forEach(function (n) { n.textContent = AM.config[n.dataset.texto] || ''; });
    document.title = AM.config.NOMBRE_SISTEMA + ' · Monitoreo de calidad del agua';
    $('version').textContent = AM.VERSION;
  }

  function renderConfiguracion() {
    var f = $('formSistema');
    ['NOMBRE_SISTEMA', 'ESP32_URL', 'INSTITUCION', 'PROYECTO', 'LIMITE_TURBIDEZ_UNT', 'LECTURAS_POR_CAPTURA'].forEach(function (k) { f[k].value = AM.config[k]; });
    var g = $('formNoPotable'), np = AM.config.NO_POTABLE;
    ['usoPrevisto', 'fundamento', 'validadoPor', 'fechaValidacion'].forEach(function (k) { g[k].value = np[k] || ''; });
    ['turbidezMaxUNT', 'phMin', 'phMax'].forEach(function (k) { g[k].value = typeof np[k] === 'number' ? np[k] : ''; });
    g.requiereAusenciaEcoli.value = np.requiereAusenciaEcoli ? 'true' : 'false';
    $('cAlmacen').innerHTML =
      '<div><dt>Pruebas reales en este navegador</dt><dd>' + AM.almacen.listar('real').length + '</dd></div>' +
      '<div><dt>Pruebas simuladas</dt><dd>' + AM.almacen.listar('simulado').length + '</dd></div>' +
      '<div><dt>Pruebas reales sin copia en ESP32</dt><dd>' + AM.almacen.pendientesDeSincronizar().length + '</dd></div>' +
      '<div><dt>Espacio usado</dt><dd>' + AM.almacen.espacioUsadoKB() + ' KB de ~5000 KB</dd></div>' +
      '<div><dt>Origen de la aplicación</dt><dd>' + esc(location.protocol === 'file:' ? 'Archivo local' : location.host) + '</dd></div>' +
      '<div><dt>Dirección de la API</dt><dd>' + esc(AM.api.base() || location.origin) + '</dd></div>';
  }

  function guardarSistema(ev) {
    ev.preventDefault();
    var f = ev.target;
    var limite = numeroDe(f.LIMITE_TURBIDEZ_UNT.value), n = parseInt(f.LECTURAS_POR_CAPTURA.value, 10);
    if (limite === null || limite <= 0) { notificar('Límite de turbidez no válido.', 'error'); return; }
    if (!(n >= 3 && n <= 20)) { notificar('Las lecturas por captura deben estar entre 3 y 20.', 'error'); return; }
    if (!f.NOMBRE_SISTEMA.value.trim()) { notificar('El nombre del sistema no puede quedar vacío.', 'error'); return; }
    AM.guardarConfig({
      NOMBRE_SISTEMA: f.NOMBRE_SISTEMA.value.trim(), ESP32_URL: f.ESP32_URL.value.trim(),
      INSTITUCION: f.INSTITUCION.value.trim(), PROYECTO: f.PROYECTO.value.trim(),
      LIMITE_TURBIDEZ_UNT: limite, LECTURAS_POR_CAPTURA: n
    });
    aplicarTextos();
    notificar('Configuración guardada.');
    renderConfiguracion();
  }

  function guardarNoPotable(ev) {
    ev.preventDefault();
    var f = ev.target;
    var np = {
      usoPrevisto: f.usoPrevisto.value.trim(), turbidezMaxUNT: numeroDe(f.turbidezMaxUNT.value),
      phMin: numeroDe(f.phMin.value), phMax: numeroDe(f.phMax.value),
      requiereAusenciaEcoli: f.requiereAusenciaEcoli.value === 'true',
      fundamento: f.fundamento.value.trim(), validadoPor: f.validadoPor.value.trim(), fechaValidacion: f.fechaValidacion.value
    };
    var hayCriterio = np.turbidezMaxUNT !== null || np.phMin !== null || np.phMax !== null;
    if (hayCriterio && (!np.usoPrevisto || !np.validadoPor || !np.fundamento)) {
      notificar('Indique uso previsto, fundamento y quién valida los criterios.', 'error'); return;
    }
    if (np.phMin !== null && np.phMax !== null && np.phMin >= np.phMax) { notificar('El pH mínimo debe ser menor que el máximo.', 'error'); return; }
    AM.guardarConfig({ NO_POTABLE: np });
    notificar('Criterios de uso no potable guardados.');
    renderConfiguracion();
  }

  /* ===================== Inicio ===================== */
  function iniciar() {
    aplicarTextos();
    aplicarModo();

    document.querySelectorAll('.selector-modo button').forEach(function (b) {
      b.addEventListener('click', function () { cambiarModo(b.dataset.modo); });
    });
    window.addEventListener('hashchange', function () { mostrarVista(location.hash.slice(1)); });
    $('botonMenu').addEventListener('click', function () { $('barraLateral').classList.toggle('abierta'); });
    $('modalCerrar').addEventListener('click', cerrarModal);
    $('modal').addEventListener('click', function (e) { if (e.target === $('modal')) cerrarModal(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') cerrarModal(); });

    // Mediciones
    $('formNuevaPrueba').addEventListener('submit', function (ev) {
      ev.preventDefault();
      var f = ev.target;
      var vi = numeroDe(f.volumenInicialL.value);
      if (vi !== null && vi <= 0) { notificar('El volumen inicial debe ser mayor que cero.', 'error'); return; }
      if (estado.modo === 'simulado') AM.simulador.reiniciar();
      var p = AM.almacen.crearPrueba(estado.modo, { responsable: f.responsable.value.trim(), descripcion: f.descripcion.value.trim(), volumenInicialL: vi });
      notificar('Prueba ' + p.folio + ' creada.');
      document.querySelector('input[name="muestra"][value="entrada"]').checked = true;
      mensajeMedicion('');
      renderMediciones();
    });
    $('btnCambiarPrueba').addEventListener('click', function () {
      var p = pruebaActiva();
      if (p && !confirm('La prueba ' + p.folio + ' quedará abierta en el historial (podrá reanudarla). ¿Crear una nueva?')) return;
      AM.almacen.setActiva(null, estado.modo);
      renderMediciones();
    });
    $('btnFinalizar').addEventListener('click', finalizarPrueba);
    document.querySelectorAll('input[name="muestra"]').forEach(function (r) {
      r.addEventListener('change', function () {
        AM.simulador.setMuestra(muestraSeleccionada());
        estado.tendencia = [];
        mensajeMedicion('Cambio a muestra de ' + muestraSeleccionada() + '. Enjuague los sensores y espere a que la lectura se estabilice antes de capturar.', 'info');
        renderMediciones();
      });
    });
    $('btnCapturar').addEventListener('click', iniciarCaptura);
    $('btnManual').addEventListener('click', function () { $('formManual').hidden = !$('formManual').hidden; });
    $('btnCancelarManual').addEventListener('click', function () { $('formManual').hidden = true; });
    $('formManual').addEventListener('submit', guardarManual);
    $('formVolumen').addEventListener('submit', guardarVolumen);
    $('btnCronometro').addEventListener('click', alternarCronometro);
    $('formObservacion').addEventListener('submit', agregarObservacion);
    var sel = $('selEscenario');
    sel.innerHTML = AM.simulador.ESCENARIOS.map(function (e) { return '<option value="' + e.id + '">' + esc(e.nombre) + '</option>'; }).join('');
    sel.addEventListener('change', function () {
      AM.simulador.setEscenario(sel.value);
      estado.tendencia = [];
      var p = pruebaActiva();
      if (p) { p.escenarioSimulado = sel.value; guardarPrueba(p); }
      renderMediciones();
    });
    setInterval(actualizarCronometro, 1000);

    // Historial
    ['fBuscar', 'fClasif', 'fEstado', 'fDesde', 'fHasta'].forEach(function (id) {
      $(id).addEventListener('input', renderHistorial);
      $(id).addEventListener('change', renderHistorial);
    });
    $('tablaHistorial').querySelector('tbody').addEventListener('click', function (e) {
      var tr = e.target.closest('tr[data-folio]');
      if (tr) abrirDetalle(tr.dataset.folio);
    });
    $('btnCSV').addEventListener('click', exportarCSV);
    $('btnRespaldo').addEventListener('click', exportarRespaldo);
    $('inImportar').addEventListener('change', importarRespaldo);

    // Análisis
    $('aUnidad').addEventListener('change', renderAnalisis);
    $('aAlcance').addEventListener('change', renderAnalisis);
    var redibujar;
    window.addEventListener('resize', function () { clearTimeout(redibujar); redibujar = setTimeout(renderVista, 250); });

    // Laboratorio
    $('lPrueba').addEventListener('change', renderLaboratorio);
    $('formLab').addEventListener('submit', guardarLaboratorio);


    // Calibración
    $('formCalPh').addEventListener('submit', function (ev) {
      ev.preventDefault();
      var ph = numeroDe(ev.target.ph.value);
      if (ph === null || ph < 0 || ph > 14) { mensajeCal('Indique un pH entre 0 y 14.', 'error'); return; }
      var l = estado.lectura;
      if (l && l.ph.estado !== 'ok') { mensajeCal('La señal de pH no es válida (' + l.ph.estado + '). Espere a que se estabilice.', 'error'); return; }
      accionCalibracion({ accion: 'ph_punto', ph: ph });
    });
    $('btnBorrarCalPh').addEventListener('click', function () { accionCalibracion({ accion: 'ph_borrar' }, '¿Borrar la calibración de pH guardada en el ESP32?'); });
    $('btnCalClara').addEventListener('click', function () { accionCalibracion({ accion: 'turb_referencia' }, '¿El sensor está sumergido en agua purificada limpia y la lectura es estable?'); });
    $('formCalTurb').addEventListener('submit', function (ev) {
      ev.preventDefault();
      var unt = numeroDe(ev.target.unt.value);
      if (unt === null || unt < 0) { mensajeCal('Indique la turbidez del patrón en UNT.', 'error'); return; }
      accionCalibracion({ accion: 'turb_punto', unt: unt }, '¿El valor ' + unt + ' UNT proviene de un patrón o de un turbidímetro, y el sensor está sumergido en esa misma muestra?');
    });
    $('btnBorrarCalTurb').addEventListener('click', function () { accionCalibracion({ accion: 'turb_borrar' }, '¿Borrar la calibración de turbidez guardada en el ESP32?'); });

    // Configuración
    $('formSistema').addEventListener('submit', guardarSistema);
    $('formNoPotable').addEventListener('submit', guardarNoPotable);
    $('btnBorrarSim').addEventListener('click', function () {
      if (!confirm('¿Borrar todas las pruebas SIMULADAS de este navegador? Los datos reales no se modifican.')) return;
      localStorage.removeItem(AM.CLAVES.pruebasSim);
      localStorage.removeItem(AM.CLAVES.pruebaActivaSim);
      notificar('Datos simulados eliminados.');
      renderVista();
    });
    $('btnRestablecer').addEventListener('click', function () {
      if (!confirm('¿Restablecer la configuración y los criterios de uso no potable a los valores iniciales?')) return;
      AM.restablecerConfig();
      aplicarTextos();
      notificar('Configuración restablecida.');
      renderConfiguracion();
    });

    mostrarVista(location.hash.slice(1) || 'panel');
    ciclo();
  }

  document.addEventListener('DOMContentLoaded', iniciar);
})();
