# Sprint 2 — Worker sombra → API

Data: 2026-11-26.  
Runbook: [runbook-sprint2-worker-sombra.md](runbook-sprint2-worker-sombra.md).  
API: [contrato-api-vision-shadow-s1.md](contrato-api-vision-shadow-s1.md).

## Entregue

| ID | Item | Estado |
|---|---|---|
| S2.1 | CLI `python -m vision_spike.shadow_publish` | OK |
| S2.2 | Env `TEMPOGO_*` + manifesto | OK |
| S2.3 | POST lotes + JSONL local | OK |
| S2.4 | Processo separado do Node (runbook) | OK |
| S2.5 | Smoke dry-run | OK — 7 candidatos, `shadow_20261126T180118Z` |

### Módulos
- `vision_spike/tempogo_client.py` — mapeamento + HTTP  
- `vision_spike/shadow_publish.py` — orquestra pipeline + publish  
- `shadow_worker.py` — `client_event_id` estável + `locked` / `video_ref`

## Smoke (dry-run)

Vídeo `smoke_treino_3m.mp4`, max 6 frames → **7 candidatos** em  
`D:\tempogo-mlops\evidence\shadow\shadow_20261126T180118Z\`

Publish real fica pendente de API de teste up + token/evento/checkpoint.

## Próximo

**Sprint 3** — UI de revisão dos candidatos (`suggested` → accepted/rejected).
