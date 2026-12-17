/*
  AquaMonitor - 00_prueba_entorno.ino
  ETAPA 1: Comprobar que Arduino IDE, la placa ESP32, el puerto COM
  y la red Wi-Fi propia (Access Point) funcionan.

  NO conecte sensores todavia. Solo el ESP32 por USB.

  Que hace:
    1. Imprime en el Monitor Serie (115200 baudios) los datos del chip.
    2. Crea la red Wi-Fi "AquaMonitor-AP" (clave: aquamonitor2026).
    3. Publica una pagina de prueba en http://192.168.4.1
    4. Publica un JSON de prueba en http://192.168.4.1/api/estado
    5. Hace parpadear el LED integrado (GPIO2) cada segundo.

  Sin bibliotecas externas: solo las incluidas en el paquete ESP32.
*/

#include <WiFi.h>
#include <WebServer.h>

// ---- Configuracion (se mantendra igual en el sistema final) ----
const char* AP_SSID  = "AquaMonitor-AP";
const char* AP_CLAVE = "aquamonitor2026";   // minimo 8 caracteres
const int   PIN_LED  = 2;                   // LED azul del DevKit
const int   PIN_TURBIDEZ = 34;              // ADC1_CH6 (solo entrada)
const int   PIN_PH       = 35;              // ADC1_CH7 (solo entrada)

WebServer servidor(80);
unsigned long ultimoParpadeo = 0;
unsigned long ultimoReporte  = 0;
bool estadoLed = false;

void paginaInicio() {
  String html =
    "<!DOCTYPE html><html lang='es'><head><meta charset='utf-8'>"
    "<meta name='viewport' content='width=device-width,initial-scale=1'>"
    "<title>AquaMonitor - Prueba de entorno</title>"
    "<style>body{font-family:Arial,sans-serif;margin:24px;color:#1f2a30}"
    "h1{font-size:20px;color:#0f4c5c}td{padding:4px 12px 4px 0}</style></head><body>"
    "<h1>AquaMonitor &middot; Prueba de entorno</h1>"
    "<p>Si ve esta pagina, el ESP32 y su red Wi-Fi funcionan.</p><table>";
  html += "<tr><td>Modelo</td><td>" + String(ESP.getChipModel()) + "</td></tr>";
  html += "<tr><td>Nucleos</td><td>" + String(ESP.getChipCores()) + "</td></tr>";
  html += "<tr><td>Flash</td><td>" + String(ESP.getFlashChipSize() / 1048576) + " MB</td></tr>";
  html += "<tr><td>Memoria libre</td><td>" + String(ESP.getFreeHeap()) + " bytes</td></tr>";
  html += "<tr><td>Clientes conectados</td><td>" + String(WiFi.softAPgetStationNum()) + "</td></tr>";
  html += "<tr><td>Tiempo encendido</td><td>" + String(millis() / 1000) + " s</td></tr>";
  html += "</table><p><a href='/api/estado'>Ver /api/estado (JSON)</a></p></body></html>";
  servidor.send(200, "text/html; charset=utf-8", html);
}

void apiEstado() {
  String json = "{";
  json += "\"dispositivo\":\"AquaMonitor-ESP32\",";
  json += "\"etapa\":\"prueba_entorno\",";
  json += "\"chip\":\"" + String(ESP.getChipModel()) + "\",";
  json += "\"heap_libre\":" + String(ESP.getFreeHeap()) + ",";
  json += "\"uptime_s\":" + String(millis() / 1000) + ",";
  json += "\"clientes_wifi\":" + String(WiFi.softAPgetStationNum());
  json += "}";
  servidor.send(200, "application/json", json);
}

void setup() {
  Serial.begin(115200);
  delay(800);
  pinMode(PIN_LED, OUTPUT);

  // ADC: 12 bits, atenuacion maxima (rango util aprox. 0.15 V a 3.1 V)
  analogReadResolution(12);
  analogSetPinAttenuation(PIN_TURBIDEZ, ADC_11db);
  analogSetPinAttenuation(PIN_PH, ADC_11db);

  Serial.println();
  Serial.println("========================================");
  Serial.println(" AquaMonitor - Prueba de entorno");
  Serial.println("========================================");
  Serial.printf("Modelo de chip : %s rev %d\n", ESP.getChipModel(), ESP.getChipRevision());
  Serial.printf("Nucleos        : %d\n", ESP.getChipCores());
  Serial.printf("Flash          : %u MB\n", ESP.getFlashChipSize() / 1048576);
  Serial.printf("Memoria libre  : %u bytes\n", ESP.getFreeHeap());

  WiFi.mode(WIFI_AP);
  bool ok = WiFi.softAP(AP_SSID, AP_CLAVE);
  if (!ok) {
    Serial.println("ERROR: no se pudo crear la red Wi-Fi. Reinicie la placa.");
  } else {
    Serial.printf("Red Wi-Fi      : %s\n", AP_SSID);
    Serial.printf("Clave          : %s\n", AP_CLAVE);
    Serial.print ("Direccion IP   : http://");
    Serial.println(WiFi.softAPIP());
  }

  servidor.on("/", paginaInicio);
  servidor.on("/api/estado", apiEstado);
  servidor.onNotFound([]() { servidor.send(404, "text/plain", "No encontrado"); });
  servidor.begin();
  Serial.println("Servidor web   : iniciado en el puerto 80");
  Serial.println("----------------------------------------");
}

void loop() {
  servidor.handleClient();

  if (millis() - ultimoParpadeo >= 1000) {
    ultimoParpadeo = millis();
    estadoLed = !estadoLed;
    digitalWrite(PIN_LED, estadoLed);
  }

  // Cada 5 s: estado y lectura de los pines ADC SIN sensores.
  // Sin nada conectado, el pin "flota": valores aleatorios son NORMALES.
  if (millis() - ultimoReporte >= 5000) {
    ultimoReporte = millis();
    Serial.printf("[%lus] clientes=%d  GPIO34=%u mV  GPIO35=%u mV (sin sensores: valores flotantes)\n",
                  millis() / 1000, WiFi.softAPgetStationNum(),
                  analogReadMilliVolts(PIN_TURBIDEZ), analogReadMilliVolts(PIN_PH));
  }
}
