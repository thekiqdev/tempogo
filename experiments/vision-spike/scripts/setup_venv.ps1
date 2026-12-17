# Cria o venv no D: e instala dependências pinadas da S1.
$ErrorActionPreference = "Stop"
$Root = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
$Spike = Join-Path $Root "experiments\vision-spike"
$Work = "D:\tempogo-vision-spike"

New-Item -ItemType Directory -Force -Path "$Work\videos","$Work\ground_truth","$Work\models","$Work\out\evidence","$Work\out\reports","$Work\cache" | Out-Null

if (-not (Get-Command py -ErrorAction SilentlyContinue)) {
  throw "py launcher não encontrado. Instale Python 3.12."
}

py -3.12 -m venv "$Work\.venv"
& "$Work\.venv\Scripts\python.exe" -m pip install --upgrade pip
& "$Work\.venv\Scripts\python.exe" -m pip install -r "$Spike\requirements.txt"
# Evitar opencv-python antigo puxado pelo meta do paddleocr
& "$Work\.venv\Scripts\python.exe" -m pip uninstall -y opencv-python opencv-contrib-python 2>$null
& "$Work\.venv\Scripts\python.exe" -m pip install --force-reinstall "opencv-python-headless==4.12.0.88" "numpy==2.2.6"

Copy-Item -Force "$Spike\config.example.yaml" "$Work\config.yaml"
Write-Host "Pronto. Ative: $Work\.venv\Scripts\Activate.ps1"
Write-Host "PYTHONPATH=$Spike\src"
Write-Host "Coloque o vídeo autorizado em $Work\videos e a ground truth em $Work\ground_truth"
