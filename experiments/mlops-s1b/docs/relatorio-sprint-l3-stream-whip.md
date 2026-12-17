# Relatório — Sprint L3 (stream WHIP no telemóvel)

Data: 2026-12-01.  
Playbook: [playbook-mvp-live.md](playbook-mvp-live.md).

## Objectivo

Modo campo **sem trechos**: câmara publica WHIP quando o servidor expõe `VISION_LIVE_WHIP_BASE`.

## Feito

| ID | Tarefa | Estado |
|---|---|---|
| L3.1 | Playbook MVP-live | feito |
| L3.2 | `GET /field/vision/status` → `capture_mode` + `live_stream` | feito |
| L3.3 | Cliente WHIP (`field-whip.ts`) | feito |
| L3.4 | `FieldCamera` stream vs chunks | feito |
| L3.5 | `infra/mediamtx-l3.yml` + runbook | feito |

## Critério de pronto

- [x] Com WHIP configurado, Abrir câmara **não** inicia MediaRecorder  
- [x] Sem WHIP base → legado chunks (não quebra ensaio antigo)  
- [ ] Ensaio físico telemóvel → MediaMTX (operador; LAN)  

## Próximo

**L3b** — MediaMTX na LAN + `shadow_live` no RTSP `tg_<access_id>` validado e2e.
