# Relatório S1 — Spike de visão (vídeo gravado)

Estado: **Go operacional** (26/11/2026) — exact-match limiar ainda 0,675 (&lt; 0,80); operador autoriza sombra TempoGo em **teste**.  
Data de abertura: 16/11/2026.  
Atualização **26/11/2026 (Sprint 0):** [relatorio-sprint0-go-operacional-2026-11-26.md](../experiments/mlops-s1b/docs/relatorio-sprint0-go-operacional-2026-11-26.md) · sprints [plano-sprints-sombra-tempogo.md](../experiments/mlops-s1b/docs/plano-sprints-sombra-tempogo.md).  
Atualização **26/11/2026 (fecho métrico):** [relatorio-fecho-s1-2026-11-26.md](../experiments/mlops-s1b/docs/relatorio-fecho-s1-2026-11-26.md).  
Atualização **25/11/2026**: OCR crops, detector P0, Gradio P1 — [relatorio-estado-p2-2026-11-25.md](../experiments/mlops-s1b/docs/relatorio-estado-p2-2026-11-25.md).  
Critérios: [experiments/vision-spike/CRITERIOS.md](../experiments/vision-spike/CRITERIOS.md).  
Ambiente: [57-auditoria-visao-computacional.md](57-auditoria-visao-computacional.md).  
MLOps: [59-mlops-visual-cvat-clearml.md](59-mlops-visual-cvat-clearml.md).

## 0. Andamento do ambiente (não é aceite pleno da S1)

| Item | Status |
|---|---|
| Critérios objetivos | `experiments/vision-spike/CRITERIOS.md` |
| Código isolado | `experiments/vision-spike/` + `experiments/mlops-s1b/` (API/web/migrations intocados) |
| Venv spike | `D:\tempogo-vision-spike\.venv` |
| Venv treino | `D:\tempogo-mlops\.venv-train` |
| OCR crops GT (Paddle) | **0,775** exact-match (62/80) após correção `1` líder |
| Detector peitoral | Faster R-CNN MobileNet `.pt` (sem Ultralytics) |
| Painel local | Gradio `video-bib-detector` @ http://127.0.0.1:7860 |
| YOLOX ONNX | ainda ausente; não bloqueia o caminho FRCNN |
| `cruzamentos.jsonl` | **80** linhas (CVAT→tempos); métricas em `evidence\s1-real\cruzamentos\` |

## 1. Recursos do ensaio

| Item | Valor |
|---|---|
| CPU | Intel Core i7-13620H (10C/16T) |
| RAM | ~24 GB |
| GPU | RTX 3050 Laptop 6 GB (treino detector deste ciclo em **CPU**) |
| Artefactos | `D:\tempogo-vision-spike\`, `D:\tempogo-mlops\` |
| Python spike | 3.12 + PaddleOCR 2.7.3 / EasyOCR 1.7.2 |
| Python treino | torch 2.6 / torchvision 0.21 |

## 2. Material de teste

| Campo | Valor |
|---|---|
| Export CVAT | `D:\tempogo-mlops\datasets\exports\treino_3m_corrida` (task ~3m corrida) |
| Imagens / anotações | 54 frames · 80 caixas `bib`+`number` |
| ClearML dataset | `tempogo-bib-cvat` id `6ad5022cb2e4433b80dd5c1150c0d3a2` |
| Ground truth cruzamentos | `D:\tempogo-vision-spike\ground_truth\cruzamentos.jsonl` (80) |
| Autorização | Operação em ensaio local; retenção em D: perímetro controlado |

## 3. Versões instaladas (ensaio)

| Pacote | Versão | Licença |
|---|---|---|
| opencv-python-headless | 4.12.0.88 | Apache-2.0 |
| paddleocr / paddlepaddle | 2.7.3 / 3.0.0 | Apache-2.0 |
| easyocr | 1.7.2 | Apache-2.0 |
| torch / torchvision (treino) | 2.6 / 0.21 | BSD-style |
| Gradio | 5.x | Apache-2.0 |

Ultralytics/AGPL: **não** utilizado.

## 4. Resultados medidos

### 4.1 OCR em crops com caixa GT (protocolo auxiliar)

Fonte: `D:\tempogo-mlops\evidence\s1-real\ocr_eval_treino_3m.json`

| Pipeline auxiliar | Exact-match | CER médio | n |
|---|---|---|---|
| crop_gt + paddle (+ bib_variants) | **0,775** | ~0,004 | 80 |
| crop_gt + easy | **0,625** | ~0,060 | 80 |

### 4.2 Detector + OCR (painel P1) — smoke

Fonte: `...\demo\run_20261125T181553Z_video-bib-detector\demo_summary.json`

| Item | Valor |
|---|---|
| Frames | 12 |
| Detecções | 24 |
| Com número | 21 |

### 4.3 Bib-detector × cruzamentos (2026-11-26)

Fonte: `D:\tempogo-mlops\evidence\s1-real\cruzamentos\eval_at_gt_20261126T140549Z\metrics_light.json`

| Pipeline | Exact-match | Recall | Missed | Identity swap |
|---|---|---|---|---|
| bib-detector @ timestamps GT | **0,675** | **0,975** | 2 | 13 |

Decisão: **Revisar** (exact-match 0,675 < 0,80 Go). ROI/person clássicos vs cruzamentos: não reexecutados neste ciclo (caminho activo = FRCNN+Paddle).

Nenhum percentual de cruzamento foi estimado.

## 5. Erros por tipo (qualitativo)

- OCR: `1` líder espúrio — **mitigado** com `bib_variants`
- OCR residual: pred vazio; troca de dígito (ex. 2715→2719)
- Detector: dataset pequeno; possível miss em peitos longe/oclusos
- ROI Gradio legado: zona fixa ≠ peito — **não** usar como caminho produto

## 6. Comparação de engines

- PaddleOCR > EasyOCR nos crops GT (+15 pp exact-match) → **OCR preferido: Paddle**
- Localização: FRCNN peitoral próprio > ROI fixa para o painel desejado
- YOLOX ONNX: não comparado (pesos ONNX ausentes)

## 7. Decisão

Marcar **uma**:

- [ ] **Go para S2** — limiares de CRITERIOS.md atendidos no vídeo ensaiado; erro dominante corrigível
- [x] **Revisar S1** — mais dados / `cruzamentos.jsonl` / remedir sem mudar a arquitetura alvo (detector+OCR)
- [ ] **No-go** — adiar câmera; manter só captura manual

Justificativa: exact-match OCR em crops **0,775 &lt; 0,80**; métricas de passagem **não medidas**; arquitetura do painel **validada em smoke** (peito+número). Revisar dados e protocolo antes do worker TempoGo.

## 8. Recomendação técnica para S2 (quando houver go)

- OCR preferido: **PaddleOCR** (+ pós-processamento bib)
- Detector: **Faster R-CNN / equivalente permissivo** (expandir dataset); export ONNX quando estável
- Candidato mínimo: `{bib, t_ms, conf_det, conf_ocr, box, model_version}`
- Riscos S2: dataset pequeno; tracking; LGPD/retenção; não expor ClearML a clientes (SSPL)

## 9. O que não foi feito (conforme restrições)

- Sem alteração de backend, frontend, migrations ou Wiclax
- Sem Ultralytics/AGPL
- Sem reconhecimento facial
- Sem check automático em produção
- CVAT/ClearML usados só em laboratório (S1b), não como produto cliente
