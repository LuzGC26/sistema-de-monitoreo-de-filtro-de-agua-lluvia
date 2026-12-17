/* AquaMonitor · clasificacion.js
   Cálculos derivados, clasificación del agua de salida y alertas.

   Reglas (deben validarlas los integrantes de Biotecnología):
   1. APTA PARA CONSUMO: solo si TODA la evidencia registrada cumple:
      turbidez ≤ 4.0 UNT medida con instrumento calibrado, pH 6.5–8.5 calibrado,
      E. coli / coliformes termotolerantes no detectables, color verdadero ≤ 15 UC y
      el resto de parámetros fisicoquímicos aplicables de la NOM-127-SSA1-2021 marcados
      como "cumple" por Biotecnología. Con cualquier dato faltante, la categoría queda bloqueada.
      Aun así, el prototipo NO certifica potabilidad.
   2. APTA PARA USO NO POTABLE: solo con criterios definidos y validados por Biotecnología
      (pantalla Configuración). El sistema no inventa límites para riego o sanitarios.
   3. NO APTA: incumple algún criterio validado de uso no potable.
   4. EVALUACIÓN PENDIENTE: faltan mediciones, calibración, pruebas de laboratorio
      o criterios para decidir. */
window.AM = window.AM || {};

AM.calc = (function () {
  function valida(m, sensor) {
    return !!(m && m[sensor] && m[sensor].estado === 'ok' && typeof m[sensor].valor === 'number');
  }

  function turbidezComparable(prueba) {
    var e = prueba.entrada, s = prueba.salida;
    if (!valida(e, 'turbidez') || !valida(s, 'turbidez')) return false;
    if (e.turbidez.unidad !== s.turbidez.unidad) return false;
    if (e.turbidez.unidad !== 'UNT' && e.turbidez.unidad !== 'REL') return false; // el voltaje no es comparable
    return e.turbidez.valor > 0;
  }

  function reduccionTurbidez(prueba) {
    if (!turbidezComparable(prueba)) return null;
    var ti = prueba.entrada.turbidez.valor, tf = prueba.salida.turbidez.valor;
    return Math.round(1000 * (ti - tf) / ti) / 10;
  }

  function caudal(prueba) {
    var v = prueba.volumenRecuperadoL, t = prueba.tiempoMin;
    if (typeof v !== 'number' || typeof t !== 'number' || v <= 0 || t <= 0) return null;
    return Math.round(1000 * v / t) / 1000;
  }

  function origenDatos(prueba) {
    if (prueba.modo === 'simulado') return 'simulado';
    var o = [];
    [prueba.entrada, prueba.salida].forEach(function (m) { if (m && o.indexOf(m.origen) < 0) o.push(m.origen); });
    if (!o.length) return 'sin datos';
    return o.sort().join(' + ');
  }

  function estadoCalibracion(prueba) {
    var ms = [prueba.entrada, prueba.salida].filter(Boolean);
    if (!ms.length) return 'Sin mediciones';
    var total = 0, cal = 0;
    ms.forEach(function (m) {
      total += 2;
      if (m.turbidez && m.turbidez.calibrada) cal++;
      if (m.ph && m.ph.calibrado) cal++;
    });
    if (cal === total) return 'Calibrado';
    if (cal === 0) return 'Sin calibrar';
    return 'Parcial';
  }

  function unidadTexto(u) {
    return u === 'UNT' ? 'UNT' : (u === 'REL' ? '% rel.' : (u === 'V' ? 'V' : ''));
  }

  return {
    valida: valida, turbidezComparable: turbidezComparable, reduccionTurbidez: reduccionTurbidez,
    caudal: caudal, origenDatos: origenDatos, estadoCalibracion: estadoCalibracion, unidadTexto: unidadTexto
  };
})();

AM.clasificacion = (function () {
  var ETIQUETAS = {
    CONSUMO: 'Apta para consumo',
    NO_POTABLE: 'Apta para uso no potable',
    NO_APTA: 'No apta',
    PENDIENTE: 'Evaluación pendiente'
  };

  function criteriosNoPotableDefinidos(cfg) {
    var np = cfg.NO_POTABLE || {};
    var hayCriterio = typeof np.turbidezMaxUNT === 'number' || typeof np.phMin === 'number' || typeof np.phMax === 'number' || np.requiereAusenciaEcoli;
    return !!(np.usoPrevisto && np.validadoPor && hayCriterio);
  }

  function evaluarSalida(prueba) {
    var s = prueba.salida, lab = prueba.laboratorio || {};
    var turbUNT = null, fuenteTurb = '';
    if (typeof lab.turbidezLabUNT === 'number') { turbUNT = lab.turbidezLabUNT; fuenteTurb = 'laboratorio'; }
    else if (AM.calc.valida(s, 'turbidez') && s.turbidez.unidad === 'UNT' && s.turbidez.calibrada) { turbUNT = s.turbidez.valor; fuenteTurb = 'sensor calibrado'; }

    var ph = null, fuentePh = '';
    if (typeof lab.phLab === 'number') { ph = lab.phLab; fuentePh = 'laboratorio'; }
    else if (AM.calc.valida(s, 'ph') && s.ph.calibrado) { ph = s.ph.valor; fuentePh = 'sensor calibrado'; }

    return { turbUNT: turbUNT, fuenteTurb: fuenteTurb, ph: ph, fuentePh: fuentePh, lab: lab };
  }

  function res(v) { return v === null ? 'sin_dato' : (v ? 'cumple' : 'no_cumple'); }

  function clasificar(prueba, cfg) {
    cfg = cfg || AM.config;
    var R = AM.REFERENCIAS;
    var resultado = { codigo: 'PENDIENTE', etiqueta: ETIQUETAS.PENDIENTE, motivos: [], consumo: [], noPotable: [], usoNoPotable: '' };

    if (!prueba || !prueba.salida) {
      resultado.motivos.push('Falta la medición de salida.');
      return resultado;
    }

    var ev = evaluarSalida(prueba);
    var lab = ev.lab;

    // --- Criterios para consumo (referencias de la convocatoria / NOM-127-SSA1-2021) ---
    var cTurb = ev.turbUNT === null ? null : ev.turbUNT <= R.turbidezMaxUNT;
    var cPh = ev.ph === null ? null : (ev.ph >= R.phMin && ev.ph <= R.phMax);
    var cEcoli = lab.ecoli === 'no_detectable' ? true : (lab.ecoli === 'detectable' ? false : null);
    var cColor = typeof lab.colorUC === 'number' ? lab.colorUC <= R.colorMaxUC : null;
    var cFq = lab.fisicoquimicosCompletos === 'cumple' ? true : (lab.fisicoquimicosCompletos === 'no_cumple' ? false : null);

    resultado.consumo = [
      { parametro: 'Turbiedad', valor: ev.turbUNT, unidad: 'UNT', referencia: '≤ ' + R.turbidezMaxUNT + ' UNT', fuente: ev.fuenteTurb, resultado: res(cTurb) },
      { parametro: 'pH', valor: ev.ph, unidad: '', referencia: R.phMin + ' – ' + R.phMax, fuente: ev.fuentePh, resultado: res(cPh) },
      { parametro: 'E. coli / coliformes termotolerantes', valor: lab.ecoli === 'no_realizada' ? null : (lab.ecoli === 'no_detectable' ? 'No detectable' : 'Detectable'), unidad: '', referencia: 'No detectable', fuente: 'laboratorio', resultado: res(cEcoli) },
      { parametro: 'Color verdadero', valor: typeof lab.colorUC === 'number' ? lab.colorUC : null, unidad: 'UC', referencia: '≤ ' + R.colorMaxUC + ' UC', fuente: 'laboratorio', resultado: res(cColor) },
      { parametro: 'Demás parámetros aplicables NOM-127', valor: lab.fisicoquimicosCompletos === 'pendiente' ? null : (cFq ? 'Cumple' : 'No cumple'), unidad: '', referencia: 'Validación de Biotecnología', fuente: 'laboratorio', resultado: res(cFq) }
    ];

    var consumoCumple = [cTurb, cPh, cEcoli, cColor, cFq].every(function (x) { return x === true; });
    var consumoFalla = [cTurb, cPh, cEcoli, cColor, cFq].some(function (x) { return x === false; });

    if (consumoCumple) {
      resultado.codigo = 'CONSUMO';
      resultado.etiqueta = ETIQUETAS.CONSUMO;
      resultado.motivos.push('Toda la evidencia registrada cumple las referencias. El prototipo no certifica potabilidad: se requiere análisis de laboratorio acreditado.');
      return resultado;
    }
    if (consumoFalla) resultado.motivos.push('No cumple al menos una referencia para consumo humano.');
    else resultado.motivos.push('Consumo humano bloqueado: falta evidencia (' + resultado.consumo.filter(function (c) { return c.resultado === 'sin_dato'; }).map(function (c) { return c.parametro; }).join(', ') + ').');

    // --- Criterios de uso no potable (definidos por Biotecnología) ---
    if (!criteriosNoPotableDefinidos(cfg)) {
      resultado.motivos.push('No hay criterios de uso no potable validados por Biotecnología; no es posible decidir entre "uso no potable" y "no apta".');
      return resultado;
    }
    var np = cfg.NO_POTABLE;
    resultado.usoNoPotable = np.usoPrevisto;
    var lista = [];
    if (typeof np.turbidezMaxUNT === 'number') {
      lista.push({ parametro: 'Turbiedad', valor: ev.turbUNT, unidad: 'UNT', referencia: '≤ ' + np.turbidezMaxUNT + ' UNT', resultado: res(ev.turbUNT === null ? null : ev.turbUNT <= np.turbidezMaxUNT) });
    }
    if (typeof np.phMin === 'number' || typeof np.phMax === 'number') {
      var min = typeof np.phMin === 'number' ? np.phMin : -Infinity, max = typeof np.phMax === 'number' ? np.phMax : Infinity;
      lista.push({ parametro: 'pH', valor: ev.ph, unidad: '', referencia: (isFinite(min) ? min : '—') + ' – ' + (isFinite(max) ? max : '—'), resultado: res(ev.ph === null ? null : (ev.ph >= min && ev.ph <= max)) });
    }
    if (np.requiereAusenciaEcoli) {
      lista.push({ parametro: 'E. coli / coliformes termotolerantes', valor: cEcoli === null ? null : (cEcoli ? 'No detectable' : 'Detectable'), unidad: '', referencia: 'No detectable', resultado: res(cEcoli) });
    }
    resultado.noPotable = lista;

    if (lista.some(function (c) { return c.resultado === 'no_cumple'; })) {
      resultado.codigo = 'NO_APTA';
      resultado.etiqueta = ETIQUETAS.NO_APTA;
      resultado.motivos.push('Incumple criterios validados para uso no potable (' + np.usoPrevisto + ').');
    } else if (lista.some(function (c) { return c.resultado === 'sin_dato'; })) {
      resultado.motivos.push('Faltan datos para evaluar el uso no potable (' + lista.filter(function (c) { return c.resultado === 'sin_dato'; }).map(function (c) { return c.parametro; }).join(', ') + ').');
    } else {
      resultado.codigo = 'NO_POTABLE';
      resultado.etiqueta = ETIQUETAS.NO_POTABLE;
      resultado.motivos.push('Cumple los criterios validados para: ' + np.usoPrevisto + '.');
    }
    return resultado;
  }

  /* ---------- Alertas ---------- */
  function agregar(lista, nivel, codigo, mensaje) {
    if (!lista.some(function (a) { return a.codigo === codigo; })) lista.push({ nivel: nivel, codigo: codigo, mensaje: mensaje });
  }

  function alertasLectura(lectura, conexion, modo) {
    var a = [];
    if (conexion === 'perdida' || conexion === 'sin_conexion') {
      agregar(a, 'critica', 'conexion', modo === 'simulado' ? 'El ESP32 simulado no responde.' : 'Sin conexión con el ESP32. Verifique la red AquaMonitor-AP y la alimentación.');
      return a;
    }
    if (!lectura) return a;
    var t = lectura.turbidez, p = lectura.ph;
    if (t.estado === 'desconectado') agregar(a, 'critica', 'turb_desc', 'Sensor de turbidez desconectado o sin señal.');
    else if (t.estado !== 'ok' || t.valor === null) agregar(a, 'critica', 'turb_inv', 'Lectura de turbidez inválida (' + t.estado.replace(/_/g, ' ') + ').');
    else if (!t.calibrada) agregar(a, 'advertencia', 'turb_cal', 'Turbidez sin calibración en UNT: se muestra ' + (t.unidad === 'REL' ? 'turbidez relativa' : 'voltaje') + '.');
    else if (t.valor > AM.config.LIMITE_TURBIDEZ_UNT) agregar(a, 'info', 'turb_lim', 'La muestra en el vaso supera el límite de turbidez configurado (' + AM.config.LIMITE_TURBIDEZ_UNT + ' UNT). Es esperable si es agua de entrada.');

    if (p.estado === 'desconectado') agregar(a, 'critica', 'ph_desc', 'Sensor de pH desconectado o sin señal.');
    else if (p.estado !== 'ok') agregar(a, 'critica', 'ph_inv', 'Lectura de pH inválida (' + p.estado.replace(/_/g, ' ') + ').');
    else if (!p.calibrado || p.valor === null) agregar(a, 'advertencia', 'ph_cal', 'pH sin calibración: solo se muestra voltaje.');
    else if (p.valor < AM.REFERENCIAS.phMin || p.valor > AM.REFERENCIAS.phMax) agregar(a, 'advertencia', 'ph_rango', 'El pH de la muestra en el vaso está fuera del rango de referencia 6.5 – 8.5.');
    return a;
  }

  function alertasPrueba(prueba) {
    var a = [];
    if (!prueba) return a;
    if (!prueba.entrada) agregar(a, 'advertencia', 'falta_entrada', 'Falta la medición de entrada de la prueba ' + prueba.folio + '.');
    if (!prueba.salida) agregar(a, 'advertencia', 'falta_salida', 'Falta la medición de salida de la prueba ' + prueba.folio + '.');

    [['entrada', prueba.entrada], ['salida', prueba.salida]].forEach(function (par) {
      var m = par[1];
      if (!m) return;
      if (!AM.calc.valida(m, 'turbidez')) agregar(a, 'critica', 'inv_t_' + par[0], 'Turbidez de ' + par[0] + ' inválida o sin dato.');
      if (m.ph && m.ph.estado !== 'ok') agregar(a, 'critica', 'inv_p_' + par[0], 'pH de ' + par[0] + ' inválido.');
      if ((m.turbidez && !m.turbidez.calibrada) || (m.ph && !m.ph.calibrado)) agregar(a, 'advertencia', 'cal_' + par[0], 'Medición de ' + par[0] + ' sin calibración suficiente.');
      if (m.estable === false) agregar(a, 'advertencia', 'est_' + par[0], 'La medición de ' + par[0] + ' fue inestable durante la captura.');
    });

    var s = prueba.salida;
    if (s && AM.calc.valida(s, 'ph') && s.ph.calibrado && (s.ph.valor < AM.REFERENCIAS.phMin || s.ph.valor > AM.REFERENCIAS.phMax)) {
      agregar(a, 'critica', 'ph_salida', 'pH de salida (' + s.ph.valor.toFixed(2) + ') fuera del rango de referencia 6.5 – 8.5.');
    }
    if (s && AM.calc.valida(s, 'turbidez') && s.turbidez.unidad === 'UNT' && s.turbidez.valor > AM.config.LIMITE_TURBIDEZ_UNT) {
      agregar(a, 'critica', 'turb_salida', 'Turbidez de salida (' + s.turbidez.valor.toFixed(2) + ' UNT) supera el límite configurado de ' + AM.config.LIMITE_TURBIDEZ_UNT + ' UNT.');
    }
    if (!prueba.laboratorio || prueba.laboratorio.ecoli === 'no_realizada') agregar(a, 'advertencia', 'microbio', 'Faltan pruebas microbiológicas (E. coli / coliformes) de Biotecnología.');
    if (prueba.volumenRecuperadoL == null || prueba.tiempoMin == null) agregar(a, 'info', 'volumen', 'Registre el volumen recuperado y el tiempo de filtración.');

    var c = clasificar(prueba);
    if (c.codigo === 'PENDIENTE') agregar(a, 'advertencia', 'clasif', 'No es posible determinar la clasificación: ' + c.motivos[c.motivos.length - 1]);
    return a;
  }

  return { ETIQUETAS: ETIQUETAS, clasificar: clasificar, alertasLectura: alertasLectura, alertasPrueba: alertasPrueba, criteriosNoPotableDefinidos: criteriosNoPotableDefinidos };
})();
