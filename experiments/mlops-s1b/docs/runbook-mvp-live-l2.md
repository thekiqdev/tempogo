# Runbook — L2 Live sombra (publish)

Data: 2026-12-01.  
Piloto: `experiments/mlops-s1b/scripts/pilot_live_l2.py`.

## Pré-requisitos

1. Sombra **ligada** na Visão  
2. Acesso **Câmara (IA)** no posto (copiar `access_id` no cartão ou na Visão → Live L2)  
3. Token de worker (criar na Visão)  
4. Modelo aprovado  
5. Fonte: MP4 de ensaio ou RTSP  

## Via UI (recomendado)

1. Visão → criar token → escolher checkpoint  
2. Secção **Live sombra (L2)** → escolher acesso câmara + path/RTSP  
3. **Copiar comando live (L2)** → colar no PowerShell  

## Via piloto

```powershell
$env:PYTHONPATH = "C:\CURSOR\cronocheckpoint\experiments\vision-spike\src"

# dry-run (sem API)
D:\tempogo-vision-spike\.venv\Scripts\python.exe `
  C:\CURSOR\cronocheckpoint\experiments\mlops-s1b\scripts\pilot_live_l2.py `
  --max-frames 16

# publish
$env:TEMPOGO_API_BASE = "http://127.0.0.1:3001"
$env:TEMPOGO_VISION_TOKEN = "<token>"
$env:TEMPOGO_EVENT_ID = "<event-uuid>"
$env:TEMPOGO_CHECKPOINT_ID = "<checkpoint-uuid>"
$env:TEMPOGO_VISION_ACCESS_ID = "<access-uuid>"
D:\tempogo-vision-spike\.venv\Scripts\python.exe `
  C:\CURSOR\cronocheckpoint\experiments\mlops-s1b\scripts\pilot_live_l2.py `
  --publish --max-frames 24
```

Evidência: `D:\tempogo-mlops\evidence\s1-real\pilot-l2\`.

## Validar no campo

1. Worker a correr com `--publish`  
2. Visão: candidatos a entrar  
3. Telemóvel (mesmo posto): quadro **Passagens** (L1.2) actualiza  
4. Kill switch: desligar sombra → worker para no próximo ciclo  

## Fora de escopo

- Overlay bbox no telemóvel  
- Tempo oficial / Wiclax / fusão 1º horário  
