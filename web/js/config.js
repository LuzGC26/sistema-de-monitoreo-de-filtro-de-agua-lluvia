/* AquaMonitor · config.js
   Configuración general. Para cambiar el nombre del sistema, edite NOMBRE_SISTEMA.
   Los valores editables desde la pantalla "Configuración" se guardan en el navegador
   y tienen prioridad sobre los valores por defecto de este archivo. */
window.AM = window.AM || {};

AM.VERSION = '1.0.0';

AM.configDefecto = {
  NOMBRE_SISTEMA: 'AquaMonitor',
  INSTITUCION: 'División de Ingenierías · Hackathon de Ingenierías 2026',
  PROYECTO: 'Reto 2 · Filtro de agua de lluvia (PVC, 40 L)',

  // Dirección del ESP32 cuando la app se abre desde la computadora (file://).
  // Si la app se abre desde el propio ESP32 (http://192.168.4.1) se usa ese mismo origen.
  ESP32_URL: 'http://192.168.4.1',
  INTERVALO_LECTURA_MS: 2000,
  TIEMPO_ESPERA_MS: 4000,
  FALLOS_PARA_DESCONEXION: 2,

  // Captura de una medición: número de lecturas consecutivas que se promedian.
  LECTURAS_POR_CAPTURA: 5,
  // Variación máxima aceptada durante la captura (desviación estándar).
  ESTABILIDAD_PH_MAX: 0.10,
  ESTABILIDAD_TURBIDEZ_REL_MAX: 0.05, // 5 % del valor medio

  // Límite de turbidez configurable para alertas (UNT). Por defecto, referencia de la convocatoria.
  LIMITE_TURBIDEZ_UNT: 4.0,

  VOLUMEN_OBJETIVO_L: 40,
  CAUDAL_OBJETIVO_L_MIN: 0.67, // objetivo interno del equipo (40 L en 60 min); no es requisito oficial

  // Criterios de uso no potable: los define y valida Biotecnología. Vacíos por defecto.
  NO_POTABLE: {
    usoPrevisto: '',
    turbidezMaxUNT: null,
    phMin: null,
    phMax: null,
    requiereAusenciaEcoli: true,
    fundamento: '',
    validadoPor: '',
    fechaValidacion: ''
  }
};

/* Referencias de la convocatoria (Reto 2), tomadas de la NOM-127-SSA1-2021.
   No son editables: se muestran como referencia. */
AM.REFERENCIAS = {
  turbidezMaxUNT: 4.0,
  phMin: 6.5,
  phMax: 8.5,
  colorMaxUC: 15,
  fuente: 'Convocatoria Hackathon de Ingenierías 202680, Reto 2, con base en NOM-127-SSA1-2021 (DOF 02/05/2022).',
  microbiologico: 'E. coli o coliformes fecales u organismos termotolerantes: no detectable (NOM-127-SSA1-2021).'
};

AM.CLAVES = {
  config: 'aquamonitor_config_v1',
  modo: 'aquamonitor_modo_v1',
  pruebasReal: 'aquamonitor_pruebas_real_v1',
  pruebasSim: 'aquamonitor_pruebas_simulado_v1',
  pruebaActivaReal: 'aquamonitor_prueba_activa_real_v1',
  pruebaActivaSim: 'aquamonitor_prueba_activa_simulado_v1',
  escenarioSim: 'aquamonitor_escenario_sim_v1'
};

AM.cargarConfig = function () {
  var guardada = {};
  try { guardada = JSON.parse(localStorage.getItem(AM.CLAVES.config) || '{}'); } catch (e) { guardada = {}; }
  var cfg = JSON.parse(JSON.stringify(AM.configDefecto));
  Object.keys(guardada).forEach(function (k) {
    if (k === 'NO_POTABLE' && guardada[k]) {
      Object.keys(guardada[k]).forEach(function (j) { cfg.NO_POTABLE[j] = guardada[k][j]; });
    } else if (k in cfg) {
      cfg[k] = guardada[k];
    }
  });
  AM.config = cfg;
  return cfg;
};

AM.guardarConfig = function (parcial) {
  var guardada = {};
  try { guardada = JSON.parse(localStorage.getItem(AM.CLAVES.config) || '{}'); } catch (e) { guardada = {}; }
  Object.keys(parcial).forEach(function (k) { guardada[k] = parcial[k]; });
  localStorage.setItem(AM.CLAVES.config, JSON.stringify(guardada));
  return AM.cargarConfig();
};

AM.restablecerConfig = function () {
  localStorage.removeItem(AM.CLAVES.config);
  return AM.cargarConfig();
};

AM.cargarConfig();
