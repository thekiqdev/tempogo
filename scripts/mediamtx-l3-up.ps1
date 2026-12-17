# Sobe MediaMTX para L3b (WHIP + RTSP).
# Uso:
#   .\scripts\mediamtx-l3-up.ps1
#   .\scripts\mediamtx-l3-up.ps1 -LanIp 192.168.1.10

param(
  [string]$LanIp = ""
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$compose = Join-Path $root "infra\compose.mediamtx-l3.yaml"
$cfg = Join-Path $root "infra\mediamtx-l3.yml"

if (-not (Test-Path $compose)) { throw "Compose não encontrado: $compose" }
if (-not (Test-Path $cfg)) { throw "Config não encontrada: $cfg" }

if (-not $LanIp) {
  $LanIp = (
    Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
      Where-Object {
        $_.IPAddress -like '192.168.*' -and
        $_.IPAddress -notlike '169.254.*'
      } |
      Select-Object -ExpandProperty IPAddress -First 1
  )
}

if ($LanIp) {
  $text = Get-Content $cfg -Raw
  if ($text -match "webrtcAdditionalHosts:") {
    $text = $text -replace "(?m)^#?\s*webrtcAdditionalHosts:.*$", "webrtcAdditionalHosts: [$LanIp]"
  } elseif ($text -match "webrtcICEHostNAT1To1IPs:") {
    $text = $text -replace "(?m)^#?\s*webrtcICEHostNAT1To1IPs:.*$", "webrtcAdditionalHosts: [$LanIp]"
  } else {
    $text = $text -replace "(webrtcAllowOrigin: `"\*`")", "`$1`r`nwebrtcAdditionalHosts: [$LanIp]"
  }
  Set-Content -Path $cfg -Value $text -NoNewline
  Write-Host "ICE LAN IP = $LanIp (escrito em mediamtx-l3.yml)"
}

docker compose -f $compose up -d
Write-Host ""
Write-Host "MediaMTX L3b activo:"
Write-Host "  WHIP  http://<lan-ip>:8889/tg_<access_id>/whip"
Write-Host "  RTSP  rtsp://127.0.0.1:8554/tg_<access_id>"
Write-Host ""
Write-Host "No .env da API (IP alcançável pelo telemóvel):"
if ($LanIp) {
  Write-Host "  VISION_LIVE_WHIP_BASE=http://${LanIp}:8889"
  Write-Host "  VISION_LIVE_RTSP_BASE=rtsp://${LanIp}:8554"
} else {
  Write-Host "  VISION_LIVE_WHIP_BASE=http://<LAN-IP>:8889"
  Write-Host "  VISION_LIVE_RTSP_BASE=rtsp://127.0.0.1:8554"
  Write-Host "Dica: reexecute com -LanIp 192.168.x.x"
}
