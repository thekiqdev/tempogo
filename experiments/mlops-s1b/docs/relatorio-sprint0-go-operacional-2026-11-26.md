# Sprint 0 — Gate / Go operacional

Data: 2026-11-26.  
Plano: [plano-sprints-sombra-tempogo.md](plano-sprints-sombra-tempogo.md).

## S0.1 — Re-medida

| Item | Valor |
|---|---|
| Script | `eval_s1_at_crossings.py` |
| Evidência | `D:\tempogo-mlops\evidence\s1-real\cruzamentos\eval_at_gt_20261126T175104Z\` |
| Exact-match | **0,675** (54/80) |
| Recall | **0,975** |
| Missed | 2 |
| Identity swap | 13 |

Nota: o protocolo @ timestamps GT é frame a frame; o **lock** temporal beneficia sobretudo o vídeo contínuo no painel, não esta medição pontual. Números iguais ao fecho S1 anterior.

## S0.2 — Decisão

| Tipo | Estado |
|---|---|
| Go limiar (exact ≥ 0,80 e recall ≥ 0,85) | **Não** (exact 0,675) |
| **Go operacional** | **Sim** — operador considera a leitura no painel (detector+OCR+tracker+lock) boa o suficiente para iniciar sombra TempoGo em **teste** |
| No-go | Não |

**Desbloqueia Sprint 1** (contrato API candidatos), sem Wiclax e sem substituir captura manual.

## S0.3 — Regressão de vídeos

| Origem | Notas |
|---|---|
| `D:\tempogo-mlops\evidence\s1-real\demo\uploads\3m corrida teste.mp4` | Principal (~3 min, 1080p60) |
| Pasta | `D:\tempogo-mlops\evidence\s1-real\regression-videos\README.md` |

## Próximo

**Sprint 1** — contrato + ingestão de candidatos na API de teste.
