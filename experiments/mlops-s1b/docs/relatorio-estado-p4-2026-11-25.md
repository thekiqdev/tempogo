# Relatório de estado — P4 (worker sombra)

Data: 2026-11-25.

## Entregue

| Item | Estado |
|---|---|
| Contrato eventos `bib_candidate` | [contrato-worker-sombra-p4.md](contrato-worker-sombra-p4.md) |
| CLI `python -m vision_spike.shadow_worker` | OK |
| Smoke sombra | `D:\tempogo-mlops\evidence\shadow\shadow_20261125T192416Z\` |
| Teste unitário contrato | OK |

## Smoke

| Campo | Valor |
|---|---|
| Vídeo | `smoke_treino_3m.mp4` |
| Candidatos JSONL | 7 |
| model_version | `bib-detector-frcnn-mobilenet` |
| mode | `shadow` |

## Limites (de propósito)

- **Não** integrado no monólito TempoGo / Wiclax / Postgres  
- **Não** HTTP de produção  
- ONNX continua adiado (runtime `.pt`)  
- Gate S1 oficial continua **Revisar** (P2) — P4 é ensaio do contrato, não go de produto

## Próximo

**P5** Super Admin (catálogo) só com go explícito; ou reforçar dados S1 (`cruzamentos.jsonl` / mais CVAT).
