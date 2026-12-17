# Runbook — Sprint 2 Worker sombra

Processo **Python separado** (venv `D:\tempogo-vision-spike\.venv`).  
**Não** corre dentro da imagem Node/Easypanel da API.

## Pré-requisitos (API de teste)

1. Migrations `022`–`024` aplicadas  
2. Super Admin: `/plataforma/modelos` — registar + **aprovar** `bib-detector-frcnn-mobilenet`  
3. Evento de teste + checkpoint  
4. Aba **Visão** do evento: **Ligar sombra** + **Criar token** (mostrado uma vez) + copiar comando PowerShell  
5. Alternativa API: `POST /api/v1/vision/worker-credentials` → guardar `token`  

## Variáveis

| Env | Obrigatório p/ publish |
|---|---|
| `TEMPOGO_API_BASE` | sim (ex. `http://127.0.0.1:3001` — API directa, não o Vite) |
| `TEMPOGO_VISION_TOKEN` | sim (64 hex) |
| `TEMPOGO_EVENT_ID` | sim |
| `TEMPOGO_CHECKPOINT_ID` | sim |

## Comandos

```powershell
$env:PYTHONPATH = "C:\CURSOR\cronocheckpoint\experiments\vision-spike\src"

# 1) Smoke local (sem API)
D:\tempogo-vision-spike\.venv\Scripts\python.exe -m vision_spike.shadow_publish `
  --video "D:\tempogo-mlops\evidence\s1-real\demo\uploads\3m corrida teste.mp4" `
  --max-frames 24 --dry-run

# 2) Publicar na API
$env:TEMPOGO_API_BASE = "http://127.0.0.1:8787"
$env:TEMPOGO_VISION_TOKEN = "<token>"
$env:TEMPOGO_EVENT_ID = "<event-uuid>"
$env:TEMPOGO_CHECKPOINT_ID = "<checkpoint-uuid>"

D:\tempogo-vision-spike\.venv\Scripts\python.exe -m vision_spike.shadow_publish `
  --video "D:\tempogo-mlops\evidence\s1-real\demo\uploads\3m corrida teste.mp4" `
  --max-frames 40

# 3) Reenviar JSONL já gerado (retry idempotente)
D:\tempogo-vision-spike\.venv\Scripts\python.exe -m vision_spike.shadow_publish `
  --video "D:\tempogo-mlops\evidence\s1-real\demo\uploads\3m corrida teste.mp4" `
  --from-jsonl "D:\tempogo-mlops\evidence\shadow\shadow_XXXX\candidates.jsonl"
```

## Rollback

Parar o processo Python do worker. Captura manual e Wiclax **não** são afectados.  
Desligar sombra: `POST .../vision-shadow { "enabled": false }`.

## Saídas locais

`D:\tempogo-mlops\evidence\shadow\shadow_<stamp>\`
- `candidates.jsonl`  
- `summary.json` / `publish_result.json`  
- `demo_overlay.mp4`  
