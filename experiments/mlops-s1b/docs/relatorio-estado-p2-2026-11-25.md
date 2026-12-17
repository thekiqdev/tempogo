# Relatório de estado — Demo + Detector + Painel (P0–P2)

Data: 2026-11-25.  
Escopo: ensaio local isolado do core TempoGo.  
Planos: [demo fechada](plano-demo-visual-local.md) · [detector→painel→TempoGo](plano-detector-painel-tempogo.md).

## 1. Objetivo do operador

Painel local: upload de vídeo → ver **caixas no peitoral + número** → validar antes do TempoGo.

## 2. O que foi entregue

| Fase | Entrega | Estado |
|---|---|---|
| S1b MLOps | CVAT + ClearML + dataset COCO real | Feito (ops) |
| OCR em crops GT | Paddle 77,5% / Easy 62,5% (80 anotações) | Medido |
| Demo Gradio 0–2 | Upload/overlay localhost:7860 | Fechada (MVP) |
| **P0** Detector | Faster R-CNN MobileNet (torchvision, sem AGPL) | Feito |
| **P1** Painel | Modo `video-bib-detector` = detector + Paddle | Feito |
| **P2** Gate S1 | Este relatório + atualização doc/58 | Feito |

### Artefactos principais

| Artefacto | Caminho |
|---|---|
| Modelo detector | `D:\tempogo-mlops\models\bib_detector_frcnn_mobilenet.pt` |
| Manifesto | `D:\tempogo-mlops\manifests\bib_detector_frcnn_mobilenet.manifest.json` |
| OCR eval | `D:\tempogo-mlops\evidence\s1-real\ocr_eval_treino_3m.json` |
| Smoke P1 | `D:\tempogo-mlops\evidence\s1-real\demo\run_20261125T181553Z_video-bib-detector\` |
| Demo UI | http://127.0.0.1:7860 (`python -m vision_spike.demo_app`) |

## 3. Métricas medidas (não inventadas)

### 3.1 OCR com peito já localizado (GT CVAT)

Dataset: `treino_3m_corrida` — 54 imagens, 80 anotações com `number` (todas 4 dígitos).

| Motor | Exact-match | CER médio | Notas |
|---|---|---|---|
| PaddleOCR (após `bib_variants` 1 líder) | **0,775** (62/80) | ~0,004 | Preferido |
| EasyOCR | **0,625** (50/80) | ~0,060 | Processo separado |
| Paddle (antes da correção do `1`) | 0,513 | ~0,087 | — |

Erro dominante residual: pred vazio / dígito trocado (não o `1` extra).

### 3.2 Detector peitoral (P0)

- Treino: 12 epochs, CPU, 28 train / 7 val imagens  
- train_loss final ≈ 0,30 · val_loss ≈ 0,59  
- Smoke 12 frames: detecções com score alto (muitas > 0,95)  
- ONNX: adiado (API detection); runtime `.pt` ok

### 3.3 Detector + OCR no painel (P1)

Smoke vídeo curto a partir do export (12 frames):

| Métrica | Valor |
|---|---|
| Frames | 12 |
| Detecções | 24 |
| Com número OCR | **21** (87,5% das detecções) |

Exemplos lidos: 2233, 6507, 1506, 3418, 3708.

**Não** substitui métricas oficiais de **cruzamento** (`cruzamentos.jsonl`) do CRITERIOS.md.

## 4. Lacunas para go S1 “oficial” (CRITERIOS)

| Requisito | Estado |
|---|---|
| Vídeo real + autorização documentada | Parcial (export/task real existe; relatório 58 ainda pedia cruzamentos) |
| `cruzamentos.jsonl` independente | **Ausente** (só `smoke.jsonl`) |
| Exact-match ≥ 0,80 **em cruzamentos** | **Não medido** nesse protocolo |
| Exact-match OCR em crops | 0,775 — abaixo de 0,80 |
| Dataset detector | Pequeno (~35 imgs com caixa) — risco de overfit |

## 5. Decisão (P2)

Marcar: **Revisar S1** (não Go S2 TempoGo; não No-go total).

**Justificativa:** o caminho técnico **detector peitoral + PaddleOCR + painel** está demonstrado e é o certo para o painel pedido. Falta (1) mais dados anotados, (2) GT de cruzamentos + medição no protocolo S1, (3) exact-match OCR ≥ limiar ou melhoria explícita, antes de worker TempoGo.

## 6. Próximo passo recomendado

**P2.1 / continuação S1 — dados e medição (antes de P4 worker):**

1. Mais anotações CVAT (subset) → retreinar detector.  
2. Criar `cruzamentos.jsonl` do vídeo de ensaio.  
3. Medir exact-match / recall no protocolo CRITERIOS.  
4. Se go: **P4** worker inferência sombra (doc 59) — Gradio permanece ensaio.

**Opcional imediato:** mais testes no painel (`video-bib-detector`) com o vídeo completo da corrida (stride/max_frames).

## 7. O que não foi feito (de propósito)

- Integração no monólito TempoGo / Wiclax  
- Ultralytics/AGPL  
- Tracking multi-ID estável (P3)  
- Super Admin (P5)
