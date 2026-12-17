# Sobe MediaMTX (L3b) + supervisor shadow_live para acessos vision_camera.
# Chamado por start.ps1. Uso manual:
#   .\scripts\vision-live-up.ps1
#   .\scripts\vision-live-up.ps1 -SkipSupervisor

param(
  [switch]$SkipSupervisor
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $root

function Get-LanIp {
  $preferred = $env:WICLAX_ADVERTISE_IP
  if ($preferred -match '^\d{1,3}(\.\d{1,3}){3}$') { return $preferred }
  $addrs = @(
    Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
      Where-Object {
        $_.IPAddress -notlike '127.*' -and
        $_.IPAddress -notlike '169.254.*'
      } |
      Select-Object -ExpandProperty IPAddress
  )
  $pick = $addrs | Where-Object { $_ -like '192.168.*' } | Select-Object -First 1
  if (-not $pick) { $pick = $addrs | Where-Object { $_ -like '10.*' } | Select-Object -First 1 }
  if (-not $pick) { $pick = $addrs | Select-Object -First 1 }
  return $pick
}

Write-Host "MediaMTX (Visao live)..." -ForegroundColor Cyan
$lan = Get-LanIp
if ($lan) {
  Write-Host "  LAN IP = $lan" -ForegroundColor DarkGray
  & "$root\scripts\mediamtx-l3-up.ps1" -LanIp $lan
} else {
  & "$root\scripts\mediamtx-l3-up.ps1"
}
if ($LASTEXITCODE -ne 0) {
  Write-Host "Falha ao subir MediaMTX. Confira o Docker Desktop." -ForegroundColor Red
  exit $LASTEXITCODE
}

if ($SkipSupervisor) {
  Write-Host "Supervisor omitido (-SkipSupervisor)." -ForegroundColor DarkGray
  exit 0
}

$python = $env:VISION_PYTHON_EXE
if (-not $python) { $python = "D:\tempogo-vision-spike\.venv\Scripts\python.exe" }
if (-not (Test-Path -LiteralPath $python)) {
  Write-Host "Python da visao nao encontrado: $python" -ForegroundColor Yellow
  Write-Host "Defina VISION_PYTHON_EXE no .env. Supervisor nao foi iniciado." -ForegroundColor Yellow
  exit 0
}

# Deduplicar shadow_live: venv no Windows = launcher + python filho (NÃO são duplicados).
# Duplicado real = duas árvores (ParentProcessId distintos) para o mesmo access-id.
$shadowProcs = @(
  Get-CimInstance Win32_Process -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -and $_.CommandLine -like '*vision_spike.shadow_live*' }
)
$byAccess = @{}
foreach ($p in $shadowProcs) {
  if ($p.CommandLine -match '--access-id\s+(\S+)') {
    $aid = $Matches[1]
    if (-not $byAccess.ContainsKey($aid)) { $byAccess[$aid] = @() }
    $byAccess[$aid] += $p
  }
}
foreach ($aid in $byAccess.Keys) {
  $group = @($byAccess[$aid])
  if ($group.Count -le 1) { continue }
  $pids = @{}
  foreach ($p in $group) { $pids[$p.ProcessId] = $p }
  # Raízes = processos cujo pai NÃO está no grupo (launcher / arranque externo).
  $roots = @($group | Where-Object { -not $pids.ContainsKey($_.ParentProcessId) })
  if ($roots.Count -le 1) { continue }
  $keepRoot = $roots |
    Where-Object { $_.ExecutablePath -and ($_.ExecutablePath -like '*\.venv\*') } |
    Select-Object -First 1
  if (-not $keepRoot) { $keepRoot = $roots | Select-Object -First 1 }
  foreach ($root in $roots) {
    if ($root.ProcessId -eq $keepRoot.ProcessId) { continue }
    try {
      & taskkill /PID $root.ProcessId /T /F 2>$null | Out-Null
      Write-Host "  duplicado shadow_live morto pid=$($root.ProcessId) access=$aid" -ForegroundColor DarkYellow
    } catch { }
  }
}

$existing = Get-CimInstance Win32_Process -ErrorAction SilentlyContinue |
  Where-Object { $_.CommandLine -and $_.CommandLine -like '*vision-live-supervisor.mjs*' }
if ($existing) {
  Write-Host "Supervisor Visao live ja esta a correr." -ForegroundColor DarkGray
  exit 0
}

New-Item -ItemType Directory -Force -Path (Join-Path $root ".data") | Out-Null
$log = Join-Path $root ".data\vision-live-supervisor.log"
$err = Join-Path $root ".data\vision-live-supervisor.err"
$mjs = Join-Path $root "scripts\vision-live-supervisor.mjs"

Write-Host "A iniciar supervisor Visao live (workers RTSP)..." -ForegroundColor Cyan
Start-Process -FilePath "node" -ArgumentList @(
  "--env-file-if-exists=.env",
  $mjs
) -WorkingDirectory $root -RedirectStandardOutput $log -RedirectStandardError $err -WindowStyle Hidden | Out-Null

Write-Host "Supervisor em background. Log: $log" -ForegroundColor Green
Write-Host "Passagens = MediaMTX + camera a publicar + sombra ligada." -ForegroundColor Green
