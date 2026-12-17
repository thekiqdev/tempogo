# Janela do supervisor Visão live (shadow_live por acesso câmara).
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $root
$Host.UI.RawUI.WindowTitle = "TempoGo Visao live"

if (-not (Test-Path -LiteralPath ".env")) {
  Write-Host "Arquivo .env nao encontrado." -ForegroundColor Red
  exit 1
}

New-Item -ItemType Directory -Force -Path (Join-Path $root ".data") | Out-Null
$log = Join-Path $root ".data\vision-live-supervisor.log"
Write-Host "Supervisor Visao live — espera API e sobe workers RTSP." -ForegroundColor Cyan
Write-Host "Ctrl+C encerra os workers desta janela." -ForegroundColor DarkGray
Write-Host "Log: $log" -ForegroundColor DarkGray
Write-Host ""

$mjs = Join-Path $root "scripts\vision-live-supervisor.mjs"
& node --env-file-if-exists=.env $mjs *>&1 | ForEach-Object {
  $line = "$_"
  Write-Host $line
  Add-Content -LiteralPath $log -Value $line
}
exit $LASTEXITCODE
