/*
  AquaMonitor · AquaMonitor_ESP32.ino
  Firmware completo del sistema de monitoreo del filtro de agua de lluvia.

  - Lee turbidez (GPIO34) y pH (GPIO35) con filtrado de ruido.
  - Detecta sensores desconectados, saturados o inestables.
  - Calibración de pH (2–3 puntos) y de turbidez (referencia de agua clara y, opcional, UNT
    con patrones o turbidímetro). Se guarda en memoria no volátil (Preferences).
  - Historial de pruebas REALES en LittleFS (sobrevive reinicios).
  - Red Wi-Fi propia "AquaMonitor-AP" y aplicación web en http://192.168.4.1
  - API JSON: /api/estado, /api/lecturas, /api/hora, /api/calibracion,
              /api/pruebas, /api/pruebas/eliminar
  - Comandos por Monitor Serie (115200): escriba "ayuda".

  Placa: ESP32 Dev Module · Partition Scheme: Huge APP (3MB No OTA/1MB SPIFFS)
  Biblioteca: ArduinoJson 7.x (Benoit Blanchon)
  Todos los valores ajustables están en config.h
*/

#include <WiFi.h>
#include <WebServer.h>
#include <LittleFS.h>
#include <Preferences.h>
#include <ArduinoJson.h>
#include "config.h"
#include "tipos.h"
#include "web_files.h"

WebServer servidor(80);
Preferences prefs;

/* ===================== Hora ===================== */
// El ESP32 en modo AP no tiene reloj de red: la aplicación envía la hora del navegador.
int64_t baseEpochMs = 0;
bool horaSincronizada = false;
int64_t ahoraMs() { return horaSincronizada ? baseEpochMs + (int64_t)millis() : 0; }

/* ===================== Muestreo ===================== */
uint16_t bufTurb[MUESTRAS_VENTANA];
uint16_t bufPh[MUESTRAS_VENTANA];
uint16_t indiceMuestra = 0;
bool ventanaLlena = false;
unsigned long ultimaMuestra = 0, ultimoResumen = 0;

LecturaSensor lecTurb = { "desconectado", 0, 0, 0, false, 0, "V", false };
LecturaSensor lecPh   = { "desconectado", 0, 0, 0, false, 0, "", false };
uint32_t lecturasCalculadas = 0;

float factorDivisor(float rSup, float rInf) {
  if (rSup <= 0.0f || rInf <= 0.0f) return 1.0f;
  return (rSup + rInf) / rInf;
}
const float FACTOR_TURB = factorDivisor(TURB_R_SUPERIOR_OHM, TURB_R_INFERIOR_OHM);
const float FACTOR_PH   = factorDivisor(PH_R_SUPERIOR_OHM, PH_R_INFERIOR_OHM);

/* ===================== Calibración ===================== */
CalPh calPh;
CalTurb calTurb;
bool calPhDesdeMemoria = false, calTurbDesdeMemoria = false;

void calPhDesdeConfig() {
  memset(&calPh, 0, sizeof(calPh));
  calPh.n = PH_CAL_N_PUNTOS > 3 ? 3 : PH_CAL_N_PUNTOS;
  for (int i = 0; i < calPh.n; i++) { calPh.ph[i] = PH_CAL_PH[i]; calPh.v[i] = PH_CAL_VOLTAJE_V[i]; }
}
void calTurbDesdeConfig() {
  memset(&calTurb, 0, sizeof(calTurb));
  calTurb.vClara = TURB_REFERENCIA_CLARA_V;
  calTurb.n = TURB_CAL_N_PUNTOS > 5 ? 5 : TURB_CAL_N_PUNTOS;
  for (int i = 0; i < calTurb.n; i++) { calTurb.unt[i] = TURB_CAL_UNT[i]; calTurb.v[i] = TURB_CAL_VOLTAJE_V[i]; }
}

void cargarCalibracion() {
  prefs.begin("aquamonitor", true);
  calPhDesdeMemoria = prefs.getBytesLength("cal_ph") == sizeof(CalPh);
  calTurbDesdeMemoria = prefs.getBytesLength("cal_turb") == sizeof(CalTurb);
  if (calPhDesdeMemoria) prefs.getBytes("cal_ph", &calPh, sizeof(CalPh)); else calPhDesdeConfig();
  if (calTurbDesdeMemoria) prefs.getBytes("cal_turb", &calTurb, sizeof(CalTurb)); else calTurbDesdeConfig();
  prefs.end();
}
void guardarCalPh() {
  prefs.begin("aquamonitor", false); prefs.putBytes("cal_ph", &calPh, sizeof(CalPh)); prefs.end();
  calPhDesdeMemoria = true;
}
void guardarCalTurb() {
  prefs.begin("aquamonitor", false); prefs.putBytes("cal_turb", &calTurb, sizeof(CalTurb)); prefs.end();
  calTurbDesdeMemoria = true;
}
void borrarCalPh() {
  prefs.begin("aquamonitor", false); prefs.remove("cal_ph"); prefs.end();
  calPhDesdeMemoria = false; calPhDesdeConfig();
}
void borrarCalTurb() {
  prefs.begin("aquamonitor", false); prefs.remove("cal_turb"); prefs.end();
  calTurbDesdeMemoria = false; calTurbDesdeConfig();
}

// Ajuste lineal por mínimos cuadrados: pH = pendiente × V + ordenada
bool ajustePh(float &pendiente, float &ordenada, String &problema) {
  if (calPh.n < 2) { problema = "Se requieren al menos 2 puntos de calibración de pH."; return false; }
  float sx = 0, sy = 0, sxx = 0, sxy = 0, vmin = 99, vmax = -99;
  for (int i = 0; i < calPh.n; i++) {
    sx += calPh.v[i]; sy += calPh.ph[i]; sxx += calPh.v[i] * calPh.v[i]; sxy += calPh.v[i] * calPh.ph[i];
    vmin = min(vmin, calPh.v[i]); vmax = max(vmax, calPh.v[i]);
  }
  float n = calPh.n, den = n * sxx - sx * sx;
  if (vmax - vmin < 0.03f || fabsf(den) < 1e-9f) { problema = "Los voltajes de los puntos son casi iguales; revise la sonda y las soluciones."; return false; }
  pendiente = (n * sxy - sx * sy) / den;
  ordenada = (sy - pendiente * sx) / n;
  if (fabsf(pendiente) < PH_PENDIENTE_MIN_ABS || fabsf(pendiente) > PH_PENDIENTE_MAX_ABS) {
    problema = "Pendiente fuera del intervalo esperado (" + String(pendiente, 2) + " pH/V).";
    return false;
  }
  return true;
}

// Interpolación lineal por tramos entre puntos (UNT, V). Sin extrapolación.
bool turbidezUNT(float v, float &unt) {
  if (calTurb.n < 2) return false;
  int idx[5];
  for (int i = 0; i < calTurb.n; i++) idx[i] = i;
  for (int i = 0; i < calTurb.n; i++)
    for (int j = i + 1; j < calTurb.n; j++)
      if (calTurb.v[idx[j]] < calTurb.v[idx[i]]) { int t = idx[i]; idx[i] = idx[j]; idx[j] = t; }
  float vmin = calTurb.v[idx[0]], vmax = calTurb.v[idx[calTurb.n - 1]];
  if (vmax - vmin < 0.005f) return false;
  if (v < vmin - TURB_MARGEN_INTERPOLACION_V || v > vmax + TURB_MARGEN_INTERPOLACION_V) return false;
  float vc = constrain(v, vmin, vmax);
  for (int k = 0; k < calTurb.n - 1; k++) {
    float v0 = calTurb.v[idx[k]], v1 = calTurb.v[idx[k + 1]];
    if (vc >= v0 && vc <= v1) {
      float u0 = calTurb.unt[idx[k]], u1 = calTurb.unt[idx[k + 1]];
      unt = (v1 - v0) < 1e-6f ? u0 : u0 + (vc - v0) * (u1 - u0) / (v1 - v0);
      if (unt < 0) unt = 0;
      return true;
    }
  }
  return false;
}

/* ===================== Filtrado ===================== */
Resumen resumir(const uint16_t* buf) {
  uint16_t n = ventanaLlena ? MUESTRAS_VENTANA : indiceMuestra;
  Resumen r = { 0, 0, n };
  if (n == 0) return r;
  uint16_t ord[MUESTRAS_VENTANA];
  memcpy(ord, buf, n * sizeof(uint16_t));
  // Ordenamiento por inserción (n ≤ 50)
  for (int i = 1; i < n; i++) { uint16_t x = ord[i]; int j = i - 1; while (j >= 0 && ord[j] > x) { ord[j + 1] = ord[j]; j--; } ord[j + 1] = x; }
  int recorte = n / 5;                     // 20 % en cada extremo
  float suma = 0; int cuenta = 0;
  for (int i = recorte; i < n - recorte; i++) { suma += ord[i]; cuenta++; }
  r.mv = cuenta ? suma / cuenta : ord[n / 2];
  float media = 0;
  for (int i = 0; i < n; i++) media += buf[i];
  media /= n;
  float var = 0;
  for (int i = 0; i < n; i++) var += (buf[i] - media) * (buf[i] - media);
  r.desv = sqrtf(var / n);
  return r;
}

const char* estadoSenal(const Resumen& r, float desvMax) {
  if (r.n < MUESTRAS_VENTANA / 2) return "inestable";
  if (r.mv < ADC_MV_DESCONECTADO) return "desconectado";
  if (r.mv > ADC_MV_SATURADO) return "fuera_de_rango";
  if (r.desv > desvMax) return "inestable";
  return "ok";
}

void actualizarLecturas() {
  Resumen rt = resumir(bufTurb);
  Resumen rp = resumir(bufPh);

  // ---- Turbidez ----
  lecTurb.mvAdc = rt.mv; lecTurb.desvMv = rt.desv;
  lecTurb.voltajeSensor = rt.mv / 1000.0f * FACTOR_TURB;
  lecTurb.estado = estadoSenal(rt, TURB_DESV_MAX_MV);
  lecTurb.tieneValor = false; lecTurb.calibrado = false; lecTurb.unidad = "V";
  if (strcmp(lecTurb.estado, "ok") == 0) {
    float unt;
    if (turbidezUNT(lecTurb.voltajeSensor, unt)) {
      lecTurb.unidad = "UNT"; lecTurb.valor = unt; lecTurb.calibrado = true;
    } else if (calTurb.vClara > 0.1f) {
      float rel = (calTurb.vClara - lecTurb.voltajeSensor) / calTurb.vClara * 100.0f;
      lecTurb.unidad = "REL"; lecTurb.valor = rel < 0 ? 0 : rel;
    } else {
      lecTurb.unidad = "V"; lecTurb.valor = lecTurb.voltajeSensor;
    }
    lecTurb.tieneValor = true;
  }

  // ---- pH ----
  lecPh.mvAdc = rp.mv; lecPh.desvMv = rp.desv;
  lecPh.voltajeSensor = rp.mv / 1000.0f * FACTOR_PH;
  lecPh.estado = estadoSenal(rp, PH_DESV_MAX_MV);
  lecPh.tieneValor = false; lecPh.calibrado = false;
  float m, b; String problema;
  if (strcmp(lecPh.estado, "ok") == 0 && ajustePh(m, b, problema)) {
    float ph = m * lecPh.voltajeSensor + b;
    if (ph < 0.0f || ph > 14.0f) lecPh.estado = "fuera_de_rango";
    else { lecPh.valor = ph; lecPh.tieneValor = true; lecPh.calibrado = true; }
  }
  lecturasCalculadas++;
}

void muestrear() {
  bufTurb[indiceMuestra] = analogReadMilliVolts(PIN_TURBIDEZ);
  bufPh[indiceMuestra] = analogReadMilliVolts(PIN_PH);
  indiceMuestra++;
  if (indiceMuestra >= MUESTRAS_VENTANA) { indiceMuestra = 0; ventanaLlena = true; }
}

/* ===================== Utilidades HTTP ===================== */
void cabecerasCors() {
  servidor.sendHeader("Access-Control-Allow-Origin", "*");
  servidor.sendHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  servidor.sendHeader("Access-Control-Allow-Headers", "Content-Type");
  servidor.sendHeader("Cache-Control", "no-store");
}

void enviarJson(int codigo, JsonDocument& doc) {
  String salida;
  serializeJson(doc, salida);
  cabecerasCors();
  servidor.send(codigo, "application/json", salida);
}

void enviarError(int codigo, const String& mensaje) {
  JsonDocument doc;
  doc["ok"] = false;
  doc["error"] = mensaje;
  enviarJson(codigo, doc);
}

bool leerCuerpo(JsonDocument& doc) {
  if (!servidor.hasArg("plain")) { enviarError(400, "Solicitud sin cuerpo JSON."); return false; }
  const String& cuerpo = servidor.arg("plain");
  if (cuerpo.length() > MAX_BYTES_PRUEBA) { enviarError(413, "El contenido excede el tamaño permitido."); return false; }
  DeserializationError e = deserializeJson(doc, cuerpo);
  if (e) { enviarError(400, String("JSON no válido: ") + e.c_str()); return false; }
  if (!doc.is<JsonObject>()) { enviarError(400, "Se esperaba un objeto JSON."); return false; }
  return true;
}

void redondear(JsonVariant destino, float valor, int decimales) {
  float f = powf(10, decimales);
  destino.set(roundf(valor * f) / f);
}

void lecturaJson(JsonObject o, const LecturaSensor& l, bool conUnidad) {
  o["estado"] = l.estado;
  if (l.tieneValor) redondear(o["valor"], l.valor, strcmp(l.unidad, "V") == 0 ? 3 : 2); else o["valor"] = nullptr;
  if (conUnidad) o["unidad"] = l.unidad;
  redondear(o["voltaje_v"], l.voltajeSensor, 3);
  redondear(o["voltaje_adc_v"], l.mvAdc / 1000.0f, 3);
  redondear(o["desv_mv"], l.desvMv, 1);
  o[conUnidad ? "calibrada" : "calibrado"] = l.calibrado;
}

/* ===================== Historial en LittleFS ===================== */
const char* DIR_PRUEBAS = "/pruebas";

bool folioValido(const String& f) {
  if (f.length() < 3 || f.length() > 40) return false;
  for (size_t i = 0; i < f.length(); i++) {
    char c = f[i];
    if (!isalnum(c) && c != '-' && c != '_') return false;
  }
  return true;
}
String rutaPrueba(const String& folio) { return String(DIR_PRUEBAS) + "/" + folio + ".json"; }

int contarPruebas() {
  int n = 0;
  File dir = LittleFS.open(DIR_PRUEBAS);
  if (!dir || !dir.isDirectory()) return 0;
  File f = dir.openNextFile();
  while (f) { if (String(f.name()).endsWith(".json")) n++; f = dir.openNextFile(); }
  return n;
}

/* ===================== Manejadores de la API ===================== */
void apiEstado() {
  JsonDocument doc;
  doc["dispositivo"] = "AquaMonitor-ESP32";
  doc["firmware"] = FIRMWARE_VERSION;
  doc["uptime_s"] = millis() / 1000;
  doc["heap_libre"] = ESP.getFreeHeap();
  doc["clientes_wifi"] = WiFi.softAPgetStationNum();
  doc["hora_sincronizada"] = horaSincronizada;
  doc["hora_ms"] = ahoraMs();
  JsonObject ap = doc["red"].to<JsonObject>();
  ap["ssid"] = AP_SSID;
  ap["ip"] = WiFi.softAPIP().toString();
  JsonObject fs = doc["almacenamiento"].to<JsonObject>();
  fs["total_bytes"] = LittleFS.totalBytes();
  fs["usado_bytes"] = LittleFS.usedBytes();
  fs["pruebas"] = contarPruebas();
  JsonObject s = doc["sensores"].to<JsonObject>();
  s["turbidez"] = lecTurb.estado;
  s["ph"] = lecPh.estado;
  float m, b; String problema;
  JsonObject c = doc["calibracion"].to<JsonObject>();
  c["ph"] = ajustePh(m, b, problema);
  c["turbidez_referencia"] = calTurb.vClara > 0.1f;
  c["turbidez_unt"] = calTurb.n >= 2;
  JsonObject d = doc["divisor"].to<JsonObject>();
  redondear(d["factor_turbidez"], FACTOR_TURB, 4);
  redondear(d["factor_ph"], FACTOR_PH, 4);
  enviarJson(200, doc);
}

void apiLecturas() {
  JsonDocument doc;
  doc["ts_ms"] = ahoraMs();
  doc["uptime_s"] = millis() / 1000;
  doc["hora_sincronizada"] = horaSincronizada;
  doc["n_muestras"] = ventanaLlena ? MUESTRAS_VENTANA : indiceMuestra;
  lecturaJson(doc["turbidez"].to<JsonObject>(), lecTurb, true);
  lecturaJson(doc["ph"].to<JsonObject>(), lecPh, false);
  enviarJson(200, doc);
}

void apiHora() {
  JsonDocument doc;
  if (!leerCuerpo(doc)) return;
  if (!doc["epoch_ms"].is<double>() && !doc["epoch_ms"].is<int64_t>()) { enviarError(400, "Falta epoch_ms."); return; }
  int64_t epoch = doc["epoch_ms"].as<int64_t>();
  if (epoch < 1700000000000LL) { enviarError(400, "Hora no válida."); return; }
  baseEpochMs = epoch - (int64_t)millis();
  horaSincronizada = true;
  JsonDocument r;
  r["ok"] = true;
  r["hora_ms"] = ahoraMs();
  enviarJson(200, r);
}

void calibracionJson(JsonDocument& doc) {
  JsonObject ph = doc["ph"].to<JsonObject>();
  JsonArray pp = ph["puntos"].to<JsonArray>();
  for (int i = 0; i < calPh.n; i++) {
    JsonObject p = pp.add<JsonObject>();
    redondear(p["ph"], calPh.ph[i], 2);
    redondear(p["voltaje_v"], calPh.v[i], 4);
  }
  float m, b; String problema;
  bool ok = ajustePh(m, b, problema);
  ph["calibrado"] = ok;
  if (ok) { redondear(ph["pendiente_ph_por_v"], m, 4); redondear(ph["ordenada_ph"], b, 4); }
  else ph["problema"] = problema;
  ph["origen"] = calPhDesdeMemoria ? "memoria" : "config.h";
  ph["fecha_ms"] = calPh.fecha;

  JsonObject t = doc["turbidez"].to<JsonObject>();
  if (calTurb.vClara > 0.1f) redondear(t["referencia_clara_v"], calTurb.vClara, 4); else t["referencia_clara_v"] = nullptr;
  t["fecha_referencia_ms"] = calTurb.fechaRef;
  JsonArray tp = t["puntos_unt"].to<JsonArray>();
  for (int i = 0; i < calTurb.n; i++) {
    JsonObject p = tp.add<JsonObject>();
    redondear(p["unt"], calTurb.unt[i], 2);
    redondear(p["voltaje_v"], calTurb.v[i], 4);
  }
  t["calibrada_unt"] = calTurb.n >= 2;
  t["origen"] = calTurbDesdeMemoria ? "memoria" : "config.h";
  t["fecha_ms"] = calTurb.fecha;

  JsonObject d = doc["divisor"].to<JsonObject>();
  redondear(d["factor_turbidez"], FACTOR_TURB, 4);
  redondear(d["factor_ph"], FACTOR_PH, 4);

  JsonObject a = doc["actual"].to<JsonObject>();
  a["turbidez_estado"] = lecTurb.estado;
  redondear(a["turbidez_voltaje_v"], lecTurb.voltajeSensor, 4);
  a["ph_estado"] = lecPh.estado;
  redondear(a["ph_voltaje_v"], lecPh.voltajeSensor, 4);
}

void apiCalibracionGet() {
  JsonDocument doc;
  calibracionJson(doc);
  enviarJson(200, doc);
}

// Voltaje para un punto: el indicado en la solicitud o la lectura actual (debe ser estable).
bool voltajePunto(JsonDocument& sol, const LecturaSensor& l, float& v) {
  if (sol["voltaje_v"].is<float>()) { v = sol["voltaje_v"].as<float>(); return v > 0.0f && v < 6.0f; }
  if (strcmp(l.estado, "ok") != 0) return false;
  v = l.voltajeSensor;
  return true;
}

void apiCalibracionPost() {
  JsonDocument sol;
  if (!leerCuerpo(sol)) return;
  String accion = sol["accion"] | "";
  String mensaje;
  float v;

  if (accion == "ph_punto") {
    if (!sol["ph"].is<float>()) { enviarError(400, "Indique el pH de la solución."); return; }
    float ph = sol["ph"].as<float>();
    if (ph < 0 || ph > 14) { enviarError(400, "El pH debe estar entre 0 y 14."); return; }
    if (!voltajePunto(sol, lecPh, v)) { enviarError(409, String("Lectura de pH no válida (") + lecPh.estado + "). Espere a que se estabilice."); return; }
    int i;
    for (i = 0; i < calPh.n; i++) if (fabsf(calPh.ph[i] - ph) < 0.5f) break;
    if (i == calPh.n) {
      if (calPh.n >= 3) { enviarError(409, "Ya hay 3 puntos. Borre la calibración de pH para empezar de nuevo."); return; }
      calPh.n++;
    }
    calPh.ph[i] = ph; calPh.v[i] = v; calPh.fecha = ahoraMs();
    guardarCalPh();
    mensaje = "Punto pH " + String(ph, 2) + " registrado con " + String(v, 3) + " V.";
  } else if (accion == "ph_borrar") {
    borrarCalPh();
    mensaje = "Calibración de pH borrada (se usan los valores de config.h).";
  } else if (accion == "turb_referencia") {
    if (!voltajePunto(sol, lecTurb, v)) { enviarError(409, String("Lectura de turbidez no válida (") + lecTurb.estado + ")."); return; }
    calTurb.vClara = v; calTurb.fechaRef = ahoraMs();
    guardarCalTurb();
    mensaje = "Referencia de agua clara registrada: " + String(v, 3) + " V.";
  } else if (accion == "turb_punto") {
    if (!sol["unt"].is<float>()) { enviarError(400, "Indique la turbidez en UNT del patrón o del turbidímetro."); return; }
    float unt = sol["unt"].as<float>();
    if (unt < 0 || unt > 4000) { enviarError(400, "Valor de UNT fuera de intervalo."); return; }
    if (!voltajePunto(sol, lecTurb, v)) { enviarError(409, String("Lectura de turbidez no válida (") + lecTurb.estado + ")."); return; }
    int i;
    for (i = 0; i < calTurb.n; i++) if (fabsf(calTurb.unt[i] - unt) < 0.01f) break;
    if (i == calTurb.n) {
      if (calTurb.n >= 5) { enviarError(409, "Ya hay 5 puntos. Borre la calibración de turbidez para empezar de nuevo."); return; }
      calTurb.n++;
    }
    calTurb.unt[i] = unt; calTurb.v[i] = v; calTurb.fecha = ahoraMs();
    guardarCalTurb();
    mensaje = "Punto " + String(unt, 2) + " UNT registrado con " + String(v, 3) + " V.";
  } else if (accion == "turb_borrar") {
    borrarCalTurb();
    mensaje = "Calibración de turbidez borrada (se usan los valores de config.h).";
  } else {
    enviarError(400, "Acción no reconocida. Use ph_punto, ph_borrar, turb_referencia, turb_punto o turb_borrar.");
    return;
  }
  actualizarLecturas();
  JsonDocument doc;
  doc["ok"] = true;
  doc["mensaje"] = mensaje;
  calibracionJson(doc);
  enviarJson(200, doc);
}

void apiPruebasGet() {
  cabecerasCors();
  servidor.setContentLength(CONTENT_LENGTH_UNKNOWN);
  servidor.send(200, "application/json", "");
  servidor.sendContent("[");
  bool primero = true;
  File dir = LittleFS.open(DIR_PRUEBAS);
  if (dir && dir.isDirectory()) {
    File f = dir.openNextFile();
    char buf[512];
    while (f) {
      String nombre = f.name();
      if (!f.isDirectory() && nombre.endsWith(".json") && !nombre.startsWith("_")) {
        if (!primero) servidor.sendContent(",");
        primero = false;
        while (f.available()) {
          size_t n = f.read((uint8_t*)buf, sizeof(buf));
          servidor.sendContent(buf, n);
        }
      }
      f.close();
      f = dir.openNextFile();
    }
  }
  servidor.sendContent("]");
  servidor.sendContent("");
}

void apiPruebasPost() {
  JsonDocument doc;
  if (!leerCuerpo(doc)) return;
  String folio = doc["folio"] | "";
  String modo = doc["modo"] | "";
  if (!folioValido(folio)) { enviarError(400, "Folio no válido."); return; }
  if (modo != "real" || folio.startsWith("SIM-")) { enviarError(400, "El ESP32 solo guarda pruebas reales; las simuladas permanecen en el navegador."); return; }
  const String& cuerpo = servidor.arg("plain");
  size_t libre = LittleFS.totalBytes() - LittleFS.usedBytes();
  if (libre < cuerpo.length() + RESERVA_LITTLEFS_BYTES) { enviarError(507, "Memoria del ESP32 llena. Exporte el historial y elimine pruebas antiguas."); return; }
  String tmp = String(DIR_PRUEBAS) + "/_tmp.json";
  File f = LittleFS.open(tmp, "w");
  if (!f) { enviarError(500, "No se pudo escribir en LittleFS."); return; }
  size_t escritos = f.print(cuerpo);
  f.close();
  if (escritos != cuerpo.length()) { LittleFS.remove(tmp); enviarError(500, "Escritura incompleta en LittleFS."); return; }
  String ruta = rutaPrueba(folio);
  if (LittleFS.exists(ruta)) LittleFS.remove(ruta);
  if (!LittleFS.rename(tmp, ruta)) { enviarError(500, "No se pudo guardar la prueba."); return; }
  JsonDocument r;
  r["ok"] = true;
  r["folio"] = folio;
  r["bytes"] = escritos;
  enviarJson(200, r);
}

void apiPruebasEliminar() {
  JsonDocument doc;
  if (!leerCuerpo(doc)) return;
  String folio = doc["folio"] | "";
  if (!folioValido(folio)) { enviarError(400, "Folio no válido."); return; }
  String ruta = rutaPrueba(folio);
  if (!LittleFS.exists(ruta)) { enviarError(404, "La prueba no existe en el ESP32."); return; }
  LittleFS.remove(ruta);
  JsonDocument r;
  r["ok"] = true;
  r["folio"] = folio;
  enviarJson(200, r);
}

/* ===================== Archivos de la aplicación web ===================== */
void servirArchivo(const ArchivoWeb& a) {
  servidor.sendHeader("Content-Encoding", "gzip");
  servidor.sendHeader("Cache-Control", "no-cache");
  servidor.send_P(200, a.tipo, (PGM_P)a.datos, a.longitud);
}

void noEncontrado() {
  if (servidor.method() == HTTP_OPTIONS) { cabecerasCors(); servidor.send(204); return; }
  if (servidor.uri().startsWith("/api/")) { enviarError(404, "Ruta de API no encontrada: " + servidor.uri()); return; }
  servidor.send(404, "text/plain; charset=utf-8", "No encontrado. Abra http://192.168.4.1/");
}

void configurarRutas() {
  for (size_t i = 0; i < WEB_NUM_ARCHIVOS; i++) {
    const ArchivoWeb* a = &WEB_ARCHIVOS[i];
    servidor.on(a->ruta, HTTP_GET, [a]() { servirArchivo(*a); });
    if (strcmp(a->ruta, "/index.html") == 0) servidor.on("/", HTTP_GET, [a]() { servirArchivo(*a); });
  }
  servidor.on("/api/estado", HTTP_GET, apiEstado);
  servidor.on("/api/lecturas", HTTP_GET, apiLecturas);
  servidor.on("/api/hora", HTTP_POST, apiHora);
  servidor.on("/api/calibracion", HTTP_GET, apiCalibracionGet);
  servidor.on("/api/calibracion", HTTP_POST, apiCalibracionPost);
  servidor.on("/api/pruebas", HTTP_GET, apiPruebasGet);
  servidor.on("/api/pruebas", HTTP_POST, apiPruebasPost);
  servidor.on("/api/pruebas/eliminar", HTTP_POST, apiPruebasEliminar);
  servidor.onNotFound(noEncontrado);
}

/* ===================== Monitor Serie ===================== */
void imprimirLectura() {
  Serial.printf("[%lus] Turbidez: %-14s GPIO34=%4.0f mV (±%.0f) sensor=%.3f V",
                millis() / 1000, lecTurb.estado, lecTurb.mvAdc, lecTurb.desvMv, lecTurb.voltajeSensor);
  if (lecTurb.tieneValor && strcmp(lecTurb.unidad, "V") != 0) Serial.printf(" -> %.2f %s", lecTurb.valor, strcmp(lecTurb.unidad, "REL") == 0 ? "% rel" : "UNT");
  Serial.printf("\n       pH:       %-14s GPIO35=%4.0f mV (±%.0f) sensor=%.3f V",
                lecPh.estado, lecPh.mvAdc, lecPh.desvMv, lecPh.voltajeSensor);
  if (lecPh.tieneValor) Serial.printf(" -> pH %.2f", lecPh.valor); else Serial.print(" (sin calibrar)");
  Serial.println();
}

void imprimirCalibracion() {
  float m, b; String problema;
  Serial.printf("Divisor: factor turbidez=%.4f  factor pH=%.4f\n", FACTOR_TURB, FACTOR_PH);
  Serial.printf("pH (%s): %d punto(s)\n", calPhDesdeMemoria ? "memoria" : "config.h", calPh.n);
  for (int i = 0; i < calPh.n; i++) Serial.printf("   pH %.2f  <-  %.4f V\n", calPh.ph[i], calPh.v[i]);
  if (ajustePh(m, b, problema)) Serial.printf("   pH = %.4f x V + %.4f\n", m, b); else Serial.printf("   Sin calibrar: %s\n", problema.c_str());
  Serial.printf("Turbidez (%s): referencia agua clara = %.4f V, %d punto(s) UNT\n", calTurbDesdeMemoria ? "memoria" : "config.h", calTurb.vClara, calTurb.n);
  for (int i = 0; i < calTurb.n; i++) Serial.printf("   %.2f UNT  <-  %.4f V\n", calTurb.unt[i], calTurb.v[i]);
}

void imprimirAyuda() {
  Serial.println("Comandos: lectura | continuo | calibracion | estado | ayuda");
}

bool modoContinuo = false;
void atenderSerie() {
  if (!Serial.available()) return;
  String cmd = Serial.readStringUntil('\n');
  cmd.trim(); cmd.toLowerCase();
  if (cmd == "lectura" || cmd == "l") imprimirLectura();
  else if (cmd == "continuo" || cmd == "c") { modoContinuo = !modoContinuo; Serial.printf("Modo continuo: %s\n", modoContinuo ? "activado" : "desactivado"); }
  else if (cmd == "calibracion" || cmd == "cal") imprimirCalibracion();
  else if (cmd == "estado" || cmd == "e") {
    Serial.printf("Red %s  IP %s  clientes %d  heap %u  LittleFS %u/%u bytes  pruebas %d  hora %s\n", AP_SSID,
                  WiFi.softAPIP().toString().c_str(), WiFi.softAPgetStationNum(), ESP.getFreeHeap(),
                  (unsigned)LittleFS.usedBytes(), (unsigned)LittleFS.totalBytes(), contarPruebas(), horaSincronizada ? "sincronizada" : "sin sincronizar");
  } else if (cmd.length()) imprimirAyuda();
}

/* ===================== LED de estado ===================== */
// Apagado con parpadeo lento: sin clientes · Encendido fijo: cliente conectado ·
// Parpadeo rápido: algún sensor desconectado o fuera de rango.
void actualizarLed() {
  bool falla = strcmp(lecTurb.estado, "desconectado") == 0 || strcmp(lecPh.estado, "desconectado") == 0 ||
               strcmp(lecTurb.estado, "fuera_de_rango") == 0 || strcmp(lecPh.estado, "fuera_de_rango") == 0;
  unsigned long t = millis();
  bool encendido;
  if (falla) encendido = (t / 150) % 2;
  else if (WiFi.softAPgetStationNum() > 0) encendido = true;
  else encendido = (t % 2000) < 100;
  digitalWrite(PIN_LED, encendido);
}

/* ===================== Programa principal ===================== */
void setup() {
  Serial.begin(115200);
  delay(600);
  pinMode(PIN_LED, OUTPUT);
  analogReadResolution(12);
  analogSetPinAttenuation(PIN_TURBIDEZ, ADC_11db);
  analogSetPinAttenuation(PIN_PH, ADC_11db);

  Serial.println("\n========================================");
  Serial.printf(" AquaMonitor ESP32 · firmware %s\n", FIRMWARE_VERSION);
  Serial.println("========================================");

  if (!LittleFS.begin(true)) Serial.println("ERROR: no se pudo montar LittleFS. El historial no se guardará en el ESP32.");
  else {
    if (!LittleFS.exists(DIR_PRUEBAS)) LittleFS.mkdir(DIR_PRUEBAS);
    Serial.printf("LittleFS: %u de %u bytes usados, %d prueba(s) guardadas\n", (unsigned)LittleFS.usedBytes(), (unsigned)LittleFS.totalBytes(), contarPruebas());
  }
  cargarCalibracion();
  imprimirCalibracion();

  WiFi.mode(WIFI_AP);
  WiFi.setSleep(false);
  if (WiFi.softAP(AP_SSID, AP_CLAVE, AP_CANAL, 0, AP_MAX_CLIENTES)) {
    Serial.printf("Red Wi-Fi: %s  clave: %s\n", AP_SSID, AP_CLAVE);
    Serial.printf("Aplicación: http://%s\n", WiFi.softAPIP().toString().c_str());
  } else {
    Serial.println("ERROR: no se pudo crear la red Wi-Fi.");
  }
  configurarRutas();
  servidor.begin();
  Serial.printf("Aplicación web embebida: %u archivo(s)\n", (unsigned)WEB_NUM_ARCHIVOS);
  imprimirAyuda();
}

unsigned long ultimoReporteSerie = 0;
void loop() {
  unsigned long t = millis();
  if (t - ultimaMuestra >= PERIODO_MUESTRA_MS) { ultimaMuestra = t; muestrear(); }
  if (t - ultimoResumen >= PERIODO_RESUMEN_MS) { ultimoResumen = t; actualizarLecturas(); }
  servidor.handleClient();
  atenderSerie();
  actualizarLed();
  if (modoContinuo && t - ultimoReporteSerie >= 1000) { ultimoReporteSerie = t; imprimirLectura(); }
}
