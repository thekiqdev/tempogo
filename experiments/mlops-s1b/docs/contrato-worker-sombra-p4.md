# Contrato — Worker de inferência sombra (P4)

Data: 2026-11-25.  
Escopo: **ensaio isolado** — não toca monólito TempoGo, Wiclax nem API de produção.

## Princípios

1. Visão produz **candidatos**; a API TempoGo (futura) é a autoridade.  
2. Modo **sombra**: saída só em ficheiros locais; Wiclax não vê hipóteses.  
3. Gradio permanece UI de ensaio; o worker é CLI / processo batch.  
4. Runtime actual: PyTorch `.pt` (ONNX adiado — manifesto já prevê `export_formats`).

## Entrada

| Campo | Tipo | Obrigatório | Notas |
|---|---|---|---|
| `video` | path | sim | MP4/MOV local |
| `manifest` | path | sim | JSON em `D:\tempogo-mlops\manifests\` |
| `stride` | int | não | default 3 |
| `max_frames` | int\|null | não | `null` = vídeo inteiro |
| `bib_digits` | int\|null | não | default 4 |
| `score_thresh` | float | não | detector, default 0.4 |
| `min_confidence` | float | não | OCR, default 0.3 |
| `out_dir` | path | não | default sob `D:\tempogo-mlops\evidence\shadow\` |

## Saída — evento candidato (`bib_candidate`)

Uma linha JSON por detecção com número (JSONL).

```json
{
  "schema_version": 1,
  "event_type": "bib_candidate",
  "mode": "shadow",
  "bib": "1506",
  "t_ms": 4120.0,
  "conf": 0.91,
  "box": [120, 340, 210, 420],
  "track_id": 7,
  "frame": 42,
  "det_score": 0.95,
  "held": false,
  "model_version": "bib-detector-frcnn-mobilenet",
  "manifest_path": "D:\\tempogo-mlops\\manifests\\bib_detector_frcnn_mobilenet.manifest.json",
  "artifact_sha256": "3f5c84df…",
  "video": "D:\\…\\corrida.mp4",
  "run_id": "shadow_20261125T191500Z"
}
```

| Campo | Significado |
|---|---|
| `bib` | Texto do peitoral (zeros à esquerda preservados) |
| `t_ms` | Tempo no vídeo fonte (ms) |
| `conf` | Confiança OCR (ou última conhecida se `held`) |
| `box` | `[x0,y0,x1,y1]` pixels no frame |
| `track_id` | ID IoU estável (P3) |
| `held` | `true` se número veio da memória do track |
| `model_version` | `name` do manifesto |

## Saída — resumo da corrida

`summary.json` no `out_dir`:

```json
{
  "schema_version": 1,
  "mode": "shadow",
  "run_id": "…",
  "n_frames": 40,
  "n_candidates": 52,
  "n_held": 6,
  "model_version": "…",
  "events_path": "…/candidates.jsonl",
  "overlay_mp4": "…/demo_overlay.mp4"
}
```

## O que isto **não** faz (ainda)

- HTTP server / fila de jobs no produto  
- Escrita em Postgres / observations TempoGo  
- Promoção para Wiclax  
- ONNX runtime (fica no manifesto como evolução)

## CLI

```powershell
$env:PYTHONPATH = "C:\CURSOR\cronocheckpoint\experiments\vision-spike\src"
D:\tempogo-vision-spike\.venv\Scripts\python.exe -m vision_spike.shadow_worker `
  --video "D:\tempogo-mlops\evidence\s1-real\demo\uploads\3m corrida teste.mp4" `
  --manifest "D:\tempogo-mlops\manifests\bib_detector_frcnn_mobilenet.manifest.json" `
  --max-frames 40
```
