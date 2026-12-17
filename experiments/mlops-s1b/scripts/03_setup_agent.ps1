# Venv próprio do Agent/treino (não altera D:\tempogo-vision-spike\.venv)
$ErrorActionPreference = "Stop"
$Venv = "D:\tempogo-mlops\.venv-train"
$Req = Join-Path $PSScriptRoot "..\training\requirements-train.txt"

py -3.12 -m venv $Venv
& "$Venv\Scripts\python.exe" -m pip install --upgrade pip
& "$Venv\Scripts\python.exe" -m pip install -r $Req

Write-Host "Configure clearml.conf apontando para http://127.0.0.1:8008 / 8081 / 8083"
Write-Host "Depois: $Venv\Scripts\clearml-agent.exe daemon --queue default --docker"
Write-Host "Ou sem docker de treino: clearml-agent daemon --queue default"
Write-Host "Credenciais: ClearML UI → Settings → Workspace → Create new credentials"
