# Instala/sobe CVAT Community v2.31.0 — UI http://127.0.0.1:8082
$ErrorActionPreference = "Stop"
$Repo = "D:\tempogo-mlops\cvat\cvat"
$Tag = "v2.31.0"

if (-not (Test-Path "$Repo\.git")) {
  New-Item -ItemType Directory -Force -Path (Split-Path $Repo) | Out-Null
  git clone --depth 1 --branch $Tag https://github.com/cvat-ai/cvat.git $Repo
}

$EnvFile = Join-Path $Repo ".env"
@"
CVAT_HOST=localhost
CVAT_VERSION=$Tag
"@ | Set-Content -LiteralPath $EnvFile -Encoding ASCII

# Garante porta 8082 em localhost (edita compose local no D:, fora do monorepo TempoGo)
$Compose = Join-Path $Repo "docker-compose.yml"
$raw = Get-Content -LiteralPath $Compose -Raw
if ($raw -match '8080:8080') {
  $raw = $raw -replace '(?s)ports:\r?\n\s+- 8080:8080\r?\n\s+- 8090:8090', "ports:`n      - `"127.0.0.1:8082:8080`""
  Set-Content -LiteralPath $Compose -Value $raw -Encoding utf8
}

Set-Location $Repo
docker compose pull
docker compose up -d
Write-Host "UI: http://127.0.0.1:8082 (Host: localhost)"
Write-Host "Superuser: docker compose -f $Repo\docker-compose.yml exec -it cvat_server bash -ic `"python manage.py createsuperuser`""
