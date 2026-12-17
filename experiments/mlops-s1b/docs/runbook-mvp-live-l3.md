# Runbook — L3 (telemóvel WHIP, sem trechos)

Data: 2026-12-01.  
Playbook: [playbook-mvp-live.md](playbook-mvp-live.md).

## Objectivo

Abrir câmara no telemóvel → **stream WHIP** → MediaMTX → worker `shadow_live` no RTSP.  
**Não** envia `/field/vision/chunk`.

## 1. MediaMTX

```powershell
# com binário mediamtx no PATH:
mediamtx C:\CURSOR\cronocheckpoint\infra\mediamtx-l3.yml
```

Portas: WHIP `:8889` · RTSP `:8554`.

## 2. Activar módulo (UI)

Plataforma → **Configurações** → aba **Módulos** → ligar **Visão live**.

WHIP/RTSP/prefixo são preenchidos automaticamente (IP LAN do servidor). Sem o módulo activo, o campo fica em **chunks** (legado).

## 3. Telemóvel

1. Sombra ligada  
2. Login acesso Câmara (IA)  
3. **Abrir câmara** → badge **● Stream**  
4. Status mostra path `tg_<access_id>`  

No PC da LAN, o telemóvel deve alcançar o host do MediaMTX (use IP da máquina, não só 127.0.0.1, no `.env` visto pelo telemóvel — ex. `http://192.168.x.x:8889`).

## 4. Worker (L3b mínimo)

```powershell
$env:TEMPOGO_VISION_ACCESS_ID = "<mesmo access_id>"
# … restantes TEMPOGO_*
D:\tempogo-vision-spike\.venv\Scripts\python.exe -m vision_spike.shadow_live `
  --stream "rtsp://127.0.0.1:8554/tg_<access_id>" `
  --max-frames 0 --chunk-frames 8 --stride 5
```

## Kill switch

Parar câmara no telemóvel · Ctrl+C no worker · desligar sombra · parar MediaMTX.

## Seguinte

**L3b** — [runbook-mvp-live-l3b.md](runbook-mvp-live-l3b.md) (MediaMTX + worker RTSP).  
**L4** — overlay / feedback visual no preview.
