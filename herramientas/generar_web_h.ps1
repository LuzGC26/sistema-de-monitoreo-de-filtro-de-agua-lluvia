# AquaMonitor - generar_web_h.ps1
# Convierte la aplicacion de la carpeta web\ en firmware\AquaMonitor_ESP32\web_files.h
# (archivos comprimidos con gzip, incrustados en el firmware).
#
# Uso en Windows (PowerShell, sin instalar nada), desde la carpeta AquaMonitor:
#   powershell -ExecutionPolicy Bypass -File herramientas\generar_web_h.ps1
#
# Ejecutelo cada vez que modifique algo dentro de web\ y vuelva a subir el firmware.

$ErrorActionPreference = 'Stop'
$raiz = Split-Path -Parent $PSScriptRoot
if (-not $raiz) { $raiz = (Get-Location).Path }
$web = Join-Path $raiz 'web'
$salida = Join-Path $raiz 'firmware\AquaMonitor_ESP32\web_files.h'
if (-not (Test-Path $web)) { throw "No se encontro la carpeta web en $web" }

$tipos = @{
  '.html' = 'text/html; charset=utf-8'
  '.css'  = 'text/css; charset=utf-8'
  '.js'   = 'application/javascript; charset=utf-8'
  '.json' = 'application/json'
  '.svg'  = 'image/svg+xml'
  '.png'  = 'image/png'
  '.ico'  = 'image/x-icon'
}

# index.html primero; despues el resto en orden alfabetico de ruta.
$archivos = Get-ChildItem -Path $web -Recurse -File | Where-Object { $tipos.ContainsKey($_.Extension.ToLower()) } |
  ForEach-Object {
    $rel = $_.FullName.Substring($web.Length).Replace('\', '/')
    if (-not $rel.StartsWith('/')) { $rel = '/' + $rel }
    [pscustomobject]@{ Ruta = $rel; Archivo = $_ }
  } | Sort-Object @{ Expression = { if ($_.Ruta -eq '/index.html') { 0 } else { 1 } } }, @{ Expression = { $_.Ruta }; Ascending = $true }

$sb = New-Object System.Text.StringBuilder
[void]$sb.AppendLine('// Generado automaticamente por herramientas/generar_web_h. NO EDITAR A MANO.')
[void]$sb.AppendLine('// Fuente: carpeta web/. Para actualizar: edite web/ y vuelva a ejecutar el generador.')
[void]$sb.AppendLine('#pragma once')
[void]$sb.AppendLine('#include <Arduino.h>')
[void]$sb.AppendLine('')
[void]$sb.AppendLine('struct ArchivoWeb { const char* ruta; const char* tipo; const uint8_t* datos; size_t longitud; };')
[void]$sb.AppendLine('')

$i = 0
$tabla = @()
$totalOriginal = 0; $totalGzip = 0
foreach ($a in $archivos) {
  $bytes = [System.IO.File]::ReadAllBytes($a.Archivo.FullName)
  $ms = New-Object System.IO.MemoryStream
  $gz = New-Object System.IO.Compression.GZipStream($ms, [System.IO.Compression.CompressionMode]::Compress)
  $gz.Write($bytes, 0, $bytes.Length)
  $gz.Close()
  $comprimido = $ms.ToArray()
  $totalOriginal += $bytes.Length; $totalGzip += $comprimido.Length

  [void]$sb.AppendLine("// $($a.Ruta): $($bytes.Length) bytes, gzip $($comprimido.Length) bytes")
  [void]$sb.Append("static const uint8_t WEB_$i[] PROGMEM = {")
  for ($k = 0; $k -lt $comprimido.Length; $k++) {
    if ($k % 24 -eq 0) { [void]$sb.Append("`n  ") }
    [void]$sb.Append(('0x{0:x2},' -f $comprimido[$k]))
  }
  [void]$sb.AppendLine("`n};")
  $tipo = $tipos[$a.Archivo.Extension.ToLower()]
  $tabla += "  { `"$($a.Ruta)`", `"$tipo`", WEB_$i, sizeof(WEB_$i) },"
  $i++
}

[void]$sb.AppendLine('')
[void]$sb.AppendLine('static const ArchivoWeb WEB_ARCHIVOS[] = {')
foreach ($t in $tabla) { [void]$sb.AppendLine($t) }
[void]$sb.AppendLine('};')
[void]$sb.AppendLine("static const size_t WEB_NUM_ARCHIVOS = $i;")

$utf8SinBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($salida, $sb.ToString().Replace("`r`n", "`n"), $utf8SinBom)
Write-Host "Generado: $salida"
Write-Host "$i archivo(s): $totalOriginal bytes originales, $totalGzip bytes comprimidos."
