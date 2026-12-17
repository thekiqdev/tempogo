# Runbook F2 — Live sombra

Data: 2026-11-30.  
Arquitectura: [arquitectura-etapa-f-live.md](arquitectura-etapa-f-live.md).

---

## Pré-requisitos

1. Evento com **sombra ligada** (Visão)  
2. Checkpoint com acesso **Câmara (IA)** (`access_kind=vision_camera`) — copiar o **id** do acesso (API/lista)  
3. Token de worker activo  
4. Modelo aprovado no Super Admin  
5. Fonte: RTSP **ou** MP4 local para ensaio  

---

## Comando (ensaio com ficheiro)

```powershell
$env:PYTHONPATH = "C:\CURSOR\cronocheckpoint\experiments\vision-spike\src"
$env:TEMPOGO_API_BASE = "http://127.0.0.1:3001"
$env:TEMPOGO_VISION_TOKEN = "<token 64 hex>"
$env:TEMPOGO_EVENT_ID = "<event-uuid>"
$env:TEMPOGO_CHECKPOINT_ID = "<checkpoint-uuid>"
$env:TEMPOGO_VISION_ACCESS_ID = "<access-uuid vision_camera>"

D:\tempogo-vision-spike\.venv\Scripts\python.exe -m vision_spike.shadow_live `
  --stream "D:\tempogo-mlops\evidence\s1-real\demo\uploads\3m corrida teste.mp4" `
  --max-frames 24 --chunk-frames 8 --stride 5
```

## Comando (RTSP)

```powershell
D:\tempogo-vision-spike\.venv\Scripts\python.exe -m vision_spike.shadow_live `
  --stream "rtsp://127.0.0.1:8554/cam" `
  --max-frames 120 --chunk-frames 10 --stride 3
```

## Kill switch

| Acção | Efeito |
|---|---|
| Visão → **Desligar sombra** | Worker para no próximo poll / publish (`VISION_SHADOW_DISABLED`) |
| `Ctrl+C` | Para por sinal |
| Criar ficheiro `--stop-file caminho` | Para no próximo ciclo |

Revogar o acesso câmara → próximos POSTs com esse `access_id` falham.

---

## Dry-run (só inferência local)

```powershell
... -m vision_spike.shadow_live --stream "…\video.mp4" --dry-run --max-frames 12
```

Não exige token/access (não publica).
