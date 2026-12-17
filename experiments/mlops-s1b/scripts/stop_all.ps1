$ErrorActionPreference = "Continue"
if (Test-Path "D:\tempogo-mlops\cvat\cvat") {
  Set-Location "D:\tempogo-mlops\cvat\cvat"
  docker compose down
}
if (Test-Path "D:\tempogo-mlops\clearml\docker-compose.yml") {
  Set-Location "D:\tempogo-mlops\clearml"
  docker compose -f docker-compose.yml -f docker-compose.override.yml down
}
Write-Host "Stacks parados (Agent no host continua se estiver em outro terminal)."
