# Runbook — L3b (MediaMTX LAN + worker RTSP)

Data: 2026-12-02.  
Playbook: [playbook-mvp-live.md](playbook-mvp-live.md).  
L3 (WHIP no telemóvel): [runbook-mvp-live-l3.md](runbook-mvp-live-l3.md).

## Objectivo

Telemóvel publica WHIP → **MediaMTX** → worker `shadow_live` lê  
`rtsp://…/tg_<access_id>` → candidatos na Visão / Passagens.

## 1. Arranque local (recomendado)

`.\start.bat` (ou `start.ps1`) sobe:

1. PostgreSQL  
2. **MediaMTX** + **supervisor** `shadow_live` (janela à parte)  
3. API + frontend  

Manual:

```powershell
.\scripts\vision-live-up.ps1
# ou só MediaMTX:
.\scripts\mediamtx-l3-up.ps1 -LanIp 192.168.x.x
```

Portas: **8889** WHIP · **8554** RTSP · **8189** UDP/TCP WebRTC.

O telemóvel publica **H264** em `tg_<access>` (WHIP). O worker lê esse RTSP com **FFmpeg** (OpenCV/RTSP falhava com `write queue is full`).
## 2. Módulo na UI

Plataforma → **Configurações** → **Módulos** → ligar **Visão live** (bases automáticas com IP LAN).

## 3. Ordem do ensaio

1. Sombra **ligada**  
2. MediaMTX a correr  
3. Telemóvel: login Câmara IA → **Abrir câmara** (badge ● Stream)  
4. Visão → Live L3b → **Copiar comando live** (RTSP `tg_<access_id>`)  
5. PowerShell: colar comando (token + publish)  
6. Passagens no telemóvel / Visão a actualizar  

## 4. Piloto

```powershell
$env:PYTHONPATH = "C:\CURSOR\cronocheckpoint\experiments\vision-spike\src"

# dry-run (MP4, sem MediaMTX)
D:\tempogo-vision-spike\.venv\Scripts\python.exe `
  C:\CURSOR\cronocheckpoint\experiments\mlops-s1b\scripts\pilot_live_l3b.py --dry-run --max-frames 12

# publish RTSP (exige TEMPOGO_* + telemóvel a publicar)
$env:TEMPOGO_VISION_ACCESS_ID = "<uuid>"
# … restantes TEMPOGO_*
D:\tempogo-vision-spike\.venv\Scripts\python.exe `
  C:\CURSOR\cronocheckpoint\experiments\mlops-s1b\scripts\pilot_live_l3b.py --publish --max-frames 48
```

Evidência: `D:\tempogo-mlops\evidence\s1-real\pilot-l3b\`.

## Kill switch

Parar câmara · Ctrl+C worker · `docker compose -f infra/compose.mediamtx-l3.yaml down` · desligar sombra.

## Seguinte

**L4** — [relatorio-sprint-l4-feedback-vivo.md](relatorio-sprint-l4-feedback-vivo.md) (feedback no preview).  
Depois: treino / G1 homolog / oficial com go.
