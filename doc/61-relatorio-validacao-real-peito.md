# Relatório — Validação real de números de peito (pós-S1b)

Estado: **S1 continua pendente — sem vídeo real autorizado**.  
Data: 17/11/2026.  
Critérios S1: [experiments/vision-spike/CRITERIOS.md](../experiments/vision-spike/CRITERIOS.md).  
Relatório S1: [58-relatorio-s1-vision-spike.md](58-relatorio-s1-vision-spike.md).  
MLOps visual: [60-relatorio-s1b-mlops-visual.md](60-relatorio-s1b-mlops-visual.md).

## 1. Veredito executivo

Não estamos prontos para integrar reconhecimento automático aos checkpoints.

Motivo bloqueante: **não existe vídeo real autorizado** em `D:\tempogo-vision-spike\data\videos\` (pasta criada vazia). Sem ground truth de cruzamentos reais, **exact-match / recall / CER medidos não podem ser preenchidos**. Dados sintéticos da S1b e o smoke ROI+Paddle **não** contam como precisão real.

O ambiente visual (CVAT + ClearML + Agent) está operacional e foi estendido para:

- importação/anotação visual de vídeo real (procedimento documentado);
- dataset versionado no ClearML Data;
- treino **iniciável pela UI** (Clone → Enqueue) com origem do dataset no manifesto;
- pipeline de avaliação Paddle vs Easy a partir de export CVAT (pronto; aguarda dados reais);
- PyTorch **CUDA** verificado na RTX 3050 em venv **isolado**.

## 2. Revisão S1 — critérios de aceite

| Critério | Estado |
|---|---|
| Vídeo local autorizado | **ausente** |
| Ground truth JSONL (`bib` string, `crossing_at_ms`) | só exemplo + smoke |
| Pipelines roi_paddle / roi_easy / person_* / fullframe_* no mesmo vídeo | não executáveis sem material |
| Tabela de métricas medidas no doc 58 | vazia (correto) |
| Go / Revisar / No-go | **não aplicável até ensaio real** |
| Núcleo TempoGo / Wiclax intactos | sim |

Smoke sintético anterior (exact-match 1.0 no ROI+Paddle) permanece **apenas validação de código**.

## 3. Treino pela interface ClearML (pergunta específica)

**Sim.** Fluxo demonstrado e documentado em `experiments/mlops-s1b/docs/treino-pela-ui-clearml.md`:

1. Dataset ClearML Data `tempogo-bib-cvat` **v1.0.0** (`dataset_id=9e88d06a39fb43ac8fb72b31fadcb1f3`) — evidência UI: `D:\tempogo-mlops\evidence\s1-real\clearml_datasets_tempogo_bib_cvat.png`.
2. Template `train_bib_from_dataset` consome `Dataset.get`, regista `dataset_id` / versão no manifesto.
3. Clone + Enqueue na fila `default` (equivalente UI): task `9f120e35d81e441ebfd9e15c5d58d554` → **completed** (`ui_enqueue_poll.txt`).
4. Agent em background; operador não precisa de terminal por ciclo.

Limitação: template ainda é rede toy; o valor aqui é o **fluxo visual + origem versionada**, não a acurácia do detector.

## 4. CUDA na RTX 3050

| Item | Resultado |
|---|---|
| Venv novo | `D:\tempogo-mlops\.venv-cuda` |
| Torch | `2.6.0+cu124` |
| `torch.cuda.is_available()` | **True** |
| Device | NVIDIA GeForce RTX 3050 6GB Laptop GPU |
| Matmul GPU | OK (`cuda_smoke.txt`) |
| Spike `.venv` | intacto `2.15.0+cpu` |
| Train `.venv-train` | intacto `2.6.0+cpu` |

Recomendação: usar `.venv-cuda` (ou reinstalar torch cu124 no spike **só após backup**) para OCR/treino GPU; não misturar com o venv S1b CPU sem planeamento.

## 5. Arquitetura recomendada (ao vivo) — provisória até métricas reais

Com base na auditoria 57 + critérios S1 (ainda sem números reais):

1. **Baseline obrigatório:** ROI fixa + OCR (Paddle e Easy no mesmo crop).
2. **Comparar** pessoa→OCR (HOG / YOLOX ONNX Apache) só se melhorar ≥ 5 pp exact-match ou ≥ 30 % relativos em perdidos.
3. **Detector específico de bib:** só se ROI+OCR falharem por localização (peito fora da faixa / multidão). O template ClearML já prevê dataset CVAT de caixas `bib` para esse treino futuro.
4. **Operação:** anotar no CVAT → versionar no ClearML Data → treinar/avaliar na UI → manifesto; **publicação no TempoGo só via Super Admin** (fora desta etapa).
5. **Produção:** continua captura manual; sem aceitação automática; sem Wiclax a partir de hipótese.

## 6. Procedimentos preparados (sem vídeo)

| Documento | Função |
|---|---|
| [coleta-video-real.md](../experiments/mlops-s1b/docs/coleta-video-real.md) | Autorização LGPD, specs, GT, pastas |
| [procedimento-cvat-video-real.md](../experiments/mlops-s1b/docs/procedimento-cvat-video-real.md) | Import/anotação/export visual |
| [treino-pela-ui-clearml.md](../experiments/mlops-s1b/docs/treino-pela-ui-clearml.md) | Clone/Enqueue |
| `scripts/publish_cvat_dataset_clearml.py` | Validar COCO + ClearML Data |
| `training/train_bib_from_dataset.py` | Treino com dataset versionado |
| `scripts/eval_ocr_from_cvat_export.py` | Paddle vs Easy em crops CVAT |

Pastas prontas: `D:\tempogo-vision-spike\data\videos\`, `...\ground_truth\`, `D:\tempogo-mlops\datasets\exports\`, `...\real\`.

## 7. Resultados medidos (precisão real)

| Métrica | Valor |
|---|---|
| Exact-match Paddle (vídeo real) | **não medido** |
| Exact-match Easy (vídeo real) | **não medido** |
| Recall / perdidos / trocas / CER | **não medido** |
| Necessidade de detector de bib | **indeterminada** até ensaio |

Qualquer número sintético omitido de propósito neste relatório.

## 8. Recursos (ensaio atual)

| Recurso | Nota |
|---|---|
| RAM | CVAT XOR ClearML (sequencial) |
| GPU | CUDA OK; VRAM 6 GB |
| Disco D: | workspace spike + mlops |
| Serviços novos | **nenhum** (reuso S1b) |

## 9. Próximo passo único para desbloquear

1. Obter **autorização escrita** + vídeo ≥ 720p com peitos legíveis.  
2. Colocar em `D:\tempogo-vision-spike\data\videos\<evento>\` + `authorization.md`.  
3. Anotar cruzamentos em `ground_truth\cruzamentos.jsonl` (≥ 30).  
4. CVAT: anotar caixas → export → `publish_cvat_dataset_clearml.py`.  
5. Correr spike S1 (Paddle vs Easy, ROI vs person) e `eval_ocr_from_cvat_export.py`.  
6. Preencher doc 58 com métricas medidas e decidir **Go / Revisar / No-go**.

## 10. Restrições cumpridas

- Sem alterar `apps/api`, `apps/web`, migrations, Wiclax.  
- Sem publicar modelos em produção.  
- Sem aceitação automática de passagens.  
- Sem usar sintético como evidência de precisão real.  
- Sem declarar S1 concluída.  
- Sem instalar serviços MLOps adicionais.
