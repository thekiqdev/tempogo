# ClearML Server OSS em D:\tempogo-mlops\clearml — portas 8083/8008/8081 em localhost
$ErrorActionPreference = "Stop"
$Work = "D:\tempogo-mlops\clearml"
New-Item -ItemType Directory -Force -Path "$Work\data\elastic_7","$Work\data\mongo_4\db","$Work\data\mongo_4\configdb","$Work\data\redis","$Work\data\fileserver" | Out-Null

$ComposeUrl = "https://github.com/clearml/clearml-server/raw/master/docker-compose.yml"
$Compose = Join-Path $Work "docker-compose.yml"
if (-not (Test-Path $Compose)) {
  Invoke-WebRequest -Uri $ComposeUrl -OutFile $Compose
}

# Override: bind localhost + remapeia web 8080→8083 (8080 ocupada no host)
$Override = Join-Path $Work "docker-compose.override.yml"
@"
services:
  apiserver:
    ports:
      - "127.0.0.1:8008:8008"
  fileserver:
    ports:
      - "127.0.0.1:8081:8081"
  webserver:
    ports:
      - "127.0.0.1:8083:80"
"@ | Set-Content -LiteralPath $Override -Encoding ASCII

# Garante volumes em pastas do D: quando o compose oficial usar paths relativos
Set-Location $Work
docker compose -f docker-compose.yml -f docker-compose.override.yml up -d

Write-Host "ClearML Web: http://127.0.0.1:8083"
Write-Host "API: http://127.0.0.1:8008  Files: http://127.0.0.1:8081"
Write-Host "No primeiro acesso, crie usuário na UI. Configure Agent com esses endpoints."
