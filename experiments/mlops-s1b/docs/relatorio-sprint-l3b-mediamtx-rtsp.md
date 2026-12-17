# Relatório — Sprint L3b (MediaMTX + RTSP worker)

Data: 2026-12-02.  
Playbook: [playbook-mvp-live.md](playbook-mvp-live.md).

## Objectivo

Endurecer o elo **WHIP → MediaMTX → RTSP `tg_<access_id>` → shadow_live --publish**.

## Feito

| ID | Tarefa | Estado |
|---|---|---|
| L3b.1 | `infra/compose.mediamtx-l3.yaml` + config ICE/LAN | feito |
| L3b.2 | `scripts/mediamtx-l3-up.ps1` | feito |
| L3b.3 | `pilot_live_l3b.py` (dry-run / publish RTSP) | feito |
| L3b.4 | Visão: RTSP/WHIP copiáveis + comando L3b | feito |
| L3b.5 | Runbook L3b | feito |

## Ensaio dry-run

| Item | Valor |
|---|---|
| Fonte | `smoke_treino_3m.mp4` |
| Candidatos | **7** |
| Evidência | `D:\tempogo-mlops\evidence\s1-real\pilot-l3b\pilot_l3b_20261202T133753Z.json` |
| Compose | `infra/compose.mediamtx-l3.yaml` validado |

## Critério de pronto

- [x] Compose MediaMTX documentado e script de subida  
- [x] Path canónico `tg_<access_id>` no comando do worker  
- [x] Dry-run do piloto (inferência local)  
- [ ] Publish e2e com telemóvel na LAN (checklist operador)

## Próximo

**L4** — feedback “a processar ao vivo” no preview (overlay/bbox opcional).
