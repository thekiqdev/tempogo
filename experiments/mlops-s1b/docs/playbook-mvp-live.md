# Playbook — MVP Live (telemóvel → stream → worker)

Data: 2026-12-01.  
Extensão pós H/L1/L2. Oficial/Wiclax continua **fora**.

## Objectivo do MVP

Telefone no `/checkpoint` (acesso Câmara IA) → **stream contínuo** → IA no PC → Passagens no ecrã.  
**Sem** envio de trechos MediaRecorder.

## Sprints

| Sprint | Meta | Estado |
|---|---|---|
| L1–L1.2 | Ranking Passagens | feito |
| L2 | `shadow_live --publish` + UI | feito |
| **L3** | Telemóvel publica WHIP (sem chunks) | feito |
| **L3b** | MediaMTX + worker no path do acesso | feito (publish LAN = checklist) |
| **L4** | Feedback ao vivo no preview | **feito** |

**MVP live sombra:** fechado em código (ensaio LAN WHIP+RTSP continua checklist do operador).

## L3 — contrato

1. `GET /field/vision/status` devolve `capture_mode` + `live_stream.whip_url`  
2. Com `capture_mode=stream`, o telemóvel **não** chama `/vision/chunk`  
3. Path do stream = `tg_<access_id>` (WHIP + RTSP)  
4. Sem `VISION_LIVE_WHIP_BASE` → `capture_mode=chunks` (legado)  

## Kill switch

Desligar sombra / parar MediaMTX / parar worker — acessos humanos intactos.
