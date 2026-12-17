# Critérios objetivos de comparação — Sprint S1

Data: 16/11/2026. Ambiente verificado antes da implementação.

## 1. Recursos do ambiente de ensaio

| Recurso | Valor medido |
|---|---|
| CPU | Intel Core i7-13620H, 10 núcleos / 16 threads |
| RAM | 23,7 GB |
| GPU | NVIDIA GeForce RTX 3050 Laptop, 6 GB VRAM, driver 616.92, CUDA UMD 13.4 |
| Disco C: | ~5,5 GB livres (insuficiente para venv + PyTorch + modelos) |
| Disco D: | ~61 GB livres — artefatos pesados ficam em `D:\tempogo-vision-spike\` |
| FFmpeg | 9.0.2 (gyan.dev full_build) no PATH |
| Python no início | somente 3.14.0; instalado 3.12.10 via winget para compatibilidade com PaddleOCR (faixa verificada 3.8–3.13) |

Restrição operacional: não gravar modelos, caches nem evidências grandes em `C:\CURSOR\cronocheckpoint`. Código e documentação ficam no repositório; venv, pesos, vídeos e saídas vão para o D:.

## 2. Escopo medido nesta sprint

Comparar, no **mesmo vídeo** e com a **mesma ground truth**:

1. **Baseline A — ROI fixa + PaddleOCR**
2. **Baseline B — ROI fixa + EasyOCR**
3. **Detector C — YOLOX ONNX (Apache-2.0) classe pessoa → recorte → OCR** (Paddle e Easy, em condições equivalentes)
4. **Baseline D — OCR em quadro completo** (controle negativo: sem ROI e sem detector)

Não há modelo treinado de bib nesta fase. “Detecção direta do número” significa OCR sobre ROI ou quadro; “pessoa → número” significa detector COCO pessoa + OCR no torso/recorte. A segunda abordagem só é detalhada no relatório se C superar A/B de forma material nas métricas abaixo.

Fora do escopo S1: MediaMTX, CVAT, ClearML, MLflow, Ultralytics/AGPL, facial, backend TempoGo, Wiclax, RTSP ao vivo. CVAT/ClearML entram só após go da S1, conforme [doc/59-mlops-visual-cvat-clearml.md](../../doc/59-mlops-visual-cvat-clearml.md).

## 3. Entradas obrigatórias

- Um vídeo local autorizado (`data/videos/` no workspace D:).
- Ground truth em JSONL, um cruzamento por linha:

```json
{"crossing_id":"gt-001","bib":"0142","crossing_at_ms":18320,"notes":"opcional"}
```

- `bib` sempre como **string**, preservando zeros à esquerda.
- `crossing_at_ms`: milissegundos desde o início do arquivo (relógio do vídeo). Se existir relógio de prova sincronizado, registrar a referência e a incerteza no relatório; sem isso, o erro temporal é só relativo ao arquivo.

Sem vídeo autorizado + ground truth, a S1 **não está concluída**.

## 4. Métricas (somente valores medidos)

Todas as métricas saem de `metrics.json` gerado pela execução. Não inventar percentuais.

| Métrica | Definição |
|---|---|
| Exact-match | Fração de cruzamentos GT cujo bib predito é igual caractere a caractere ao `bib` anotado |
| Exact-match (normalizado) | Mesma métrica após remover espaços; **não** remover zeros à esquerda |
| CER | Taxa de erro de caractere média nos cruzamentos com predição não vazia |
| Recall de passagem | Cruzamentos GT com pelo menos uma predição associada na janela ÷ total GT |
| Precisão de evento | Predições associadas corretas ÷ predições emitidas |
| Perdidos | GT sem predição na janela |
| Duplicatas | Predições extras para o mesmo `crossing_id` após a primeira associação |
| Troca de identidade | Predição associada com bib diferente do GT |
| Erro temporal | \|t_pred − t_gt\| em ms; reportar p50, p95, máx. quando houver associação |
| Latência | Tempo de parede por frame processado e por vídeo completo |
| Recursos | CPU %, RAM pico, VRAM pico (se GPU), frames/s efetivos |

Janela de associação padrão: ±1 000 ms em torno de `crossing_at_ms` (configurável). Ajuste da janela é registrado; não se usa o conjunto de teste para “caçar” o melhor limiar sem declarar.

## 5. Critérios de decisão go / no-go / revisar

Estes limiares são **para decidir o próximo passo**, não metas de produto anunciadas.

| Decisão | Condição |
|---|---|
| **Go para S2** | Exact-match ≥ 0,80 **e** recall de passagem ≥ 0,85 **e** erro dominante classificado (ROI, luz, oclusão, OCR) como corrigível por calibração/dados, **e** taxa de revisão estimada (1 − exact-match entre recuperados) ≤ 0,25 no vídeo ensaiado |
| **Revisar e repetir S1** | Métricas abaixo do go, mas erros concentrados em posição de câmera, ROI mal desenhada ou amostra única demais — novo vídeo/ROI sem mudar a arquitetura |
| **No-go (câmera adiada)** | Exact-match < 0,50 ou recall < 0,60 após ROI razoável, ou erro dominante não corrigível sem treino longo e dataset inexistente |

Um no-go honesto é resultado válido: o TempoGo segue só com captura manual.

Comparação entre engines:

- Preferir o OCR com maior exact-match; em empate, menor latência mediana e menor RAM/VRAM.
- Preferir pessoa→OCR somente se melhorar exact-match em ≥ 5 pontos percentuais absolutos **ou** reduzir perdidos em ≥ 30 % relativos frente ao melhor ROI, no mesmo vídeo.
- Descartar para S2 qualquer dependência que falhe de licença (AGPL) ou que não rode de forma estável neste hardware.

## 6. Evidências obrigatórias por execução

Para cada pipeline (`roi_paddle`, `roi_easy`, `person_paddle`, `person_easy`, `fullframe_*`):

- frames anotados com ROI/caixa e texto lido (acertos e erros);
- CSV/JSONL de predições;
- `metrics.json`;
- log de versões, commits de pesos, hashes e licenças.

Evidências ficam em `D:\tempogo-vision-spike\out\` e **não** entram no git.

## 7. Licenças permitidas nesta sprint

| Componente | Licença esperada | Uso S1 |
|---|---|---|
| OpenCV | Apache-2.0 | sim |
| FFmpeg (binário do sistema) | LGPL/GPL conforme build; uso como processo externo | sim, sem linkagem |
| PaddleOCR / PaddlePaddle | Apache-2.0 | sim |
| EasyOCR | Apache-2.0 | sim |
| YOLOX (código e pesos COCO oficiais) | Apache-2.0 | sim |
| ONNX Runtime | MIT | sim |
| Ultralytics | AGPL-3.0 (linha atual) | **não**, sem aprovação |
| Reconhecimento facial | — | **proibido** |
