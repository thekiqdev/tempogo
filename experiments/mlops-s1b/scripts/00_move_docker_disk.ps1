# REQUER APROVAÇÃO EXPLÍCITA — move o disk image do Docker Desktop para D:\Docker
# Impacto: todos os projetos Docker desta máquina.
# Uso: powershell -ExecutionPolicy Bypass -File experiments\mlops-s1b\scripts\00_move_docker_disk.ps1 -IApprove

param(
  [switch]$IApprove
)

$ErrorActionPreference = "Stop"
if (-not $IApprove) {
  Write-Host "Recusado: passe -IApprove somente após ler IMPACTO-APROVACAO.md"
  exit 2
}

$TargetDir = "D:\Docker"
$TargetVhdx = Join-Path $TargetDir "docker_data.vhdx"
$SourceVhdx = Join-Path $env:LOCALAPPDATA "Docker\wsl\disk\docker_data.vhdx"

New-Item -ItemType Directory -Force -Path $TargetDir | Out-Null

Write-Host "1) Feche o Docker Desktop pela bandeja (Quit) e pressione Enter..."
Read-Host

# Tenta desligar WSL
wsl --shutdown
Start-Sleep -Seconds 3

if (-not (Test-Path $SourceVhdx)) {
  throw "VHDX origem não encontrado: $SourceVhdx"
}

if (Test-Path $TargetVhdx) {
  throw "Já existe $TargetVhdx — abortando para não sobrescrever."
}

Write-Host "Copiando VHDX para D: (pode demorar)..."
Copy-Item -LiteralPath $SourceVhdx -Destination $TargetVhdx

$settingsCandidates = @(
  (Join-Path $env:APPDATA "Docker\settings-store.json"),
  (Join-Path $env:APPDATA "Docker\settings.json")
)

$updated = $false
foreach ($settings in $settingsCandidates) {
  if (-not (Test-Path $settings)) { continue }
  $raw = Get-Content -LiteralPath $settings -Raw
  $backup = "$settings.bak-s1b-$(Get-Date -Format yyyyMMddHHmmss)"
  Copy-Item -LiteralPath $settings -Destination $backup
  Write-Host "Backup settings: $backup"
  # Docker Desktop 4.x usa settings-store.json com chaves escapadas
  if ($raw -match "DiskPath|dataFolder|DiskLocation") {
    Write-Host "Abra Docker Desktop → Settings → Resources → Advanced → Disk image location → $TargetDir"
    Write-Host "Ajuste manualmente se a edição automática da chave falhar."
  }
  # Tentativa: campo comum em settings-store
  if ($raw -match '"DiskPath"\s*:\s*"[^"]*"') {
    $new = $raw -replace '"DiskPath"\s*:\s*"[^"]*"', ("`"DiskPath`": `"$($TargetDir -replace '\\','\\')`"")
    Set-Content -LiteralPath $settings -Value $new -Encoding UTF8
    $updated = $true
  }
}

Write-Host ""
Write-Host "Cópia concluída: $TargetVhdx"
Write-Host "Abra Docker Desktop → Settings → Resources → Advanced → Disk image location"
Write-Host "  selecione: $TargetDir"
Write-Host "Apply & Restart. Depois confirme com: docker info"
Write-Host "Só então remova o VHDX antigo em C: (opcional, após validar)."
if (-not $updated) {
  Write-Host "AVISO: settings não atualizado automaticamente — use a UI do Docker Desktop."
}
