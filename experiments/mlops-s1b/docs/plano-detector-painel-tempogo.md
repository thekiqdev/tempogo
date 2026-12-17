# Plano — Detector peitoral → Painel visual → TempoGo

Data: 2026-11-25.  
**Estado: ATIVO — prioridade atual.**  
Alinha: [CRITERIOS S1](../../vision-spike/CRITERIOS.md), [doc/58](../../../doc/58-relatorio-s1-vision-spike.md), [doc/59](../../../doc/59-mlops-visual-cvat-clearml.md).  
Demo ensaio fechada: [plano-demo-visual-local.md](plano-demo-visual-local.md).

## Necessidade do operador (painel)

1. Upload / seleção de **vídeo sem anotar na hora**  
2. Play com **caixas no peitoral** + **número lido** (e, depois, seguimento estável)  
3. Validar qualidade **antes** de publicar no TempoGo  

A Gradio atual permanece a **UI de ensaio**; o que muda é o **motor** (ROI → detector peitoral + OCR).

## Princípios

- **Não** tocar core TempoGo / Wiclax / API produção até go explícito + contrato worker.  
- **Não** Ultralytics/AGPL sem aprovação ([licencas.md](licencas.md)).  
- CVAT = anotar; ClearML = treinar/versionar; Gradio = ver; TempoGo = consumir modelo publicado (S2+).  
- O treino **toy** ClearML **não** alimenta o painel; será substituído por detector real.

## Prioridades (ordem)

| Prio | Bloco | Objetivo |
|---|---|---|
| **P0** | Detector peitoral + treino ClearML no dataset real | Caixas de peito sem GT humano no vídeo |
| **P1** | Ligar detector + PaddleOCR na demo Gradio | Painel mostra peito + número no vídeo virgem |
| **P2** | Métricas S1 / evidências (relatório 58) | Go / revisar / no-go honestos |
| **P3** | Tracking + bib_digits=4 | Menos flicker / ID estável — **feito** |
| **P4** | Worker sombra + contrato eventos | CLI isolada — **feito (ensaio)** |
| **P5** | Super Admin catálogo (S6a) | Publicação no domínio TempoGo |

**Adiado:** polish Etapa 3–4 da demo ROI (não bloqueia P0–P1).

---

## P0 — Detector peitoral (implementação)

### Entradas
- Dataset COCO já publicado: `tempogo-bib-cvat` / id `6ad5022cb2e4433b80dd5c1150c0d3a2`  
- Mais anotações CVAT se o conjunto for pequeno (54 frames / 80 caixas — **mínimo**; expandir se mAP fraco)

### Trabalho
1. Escolher stack **permissiva** (ex.: detecção PyTorch/ONNX estilo YOLOX / RT-DETR open, **sem** Ultralytics).  
2. Script de treino ClearML (substitui `train_bib_from_dataset.py` toy): Dataset.get → treino → `.pt` / **ONNX** → `manifest.json` em `D:\tempogo-mlops\manifests\`.  
3. Agent: enqueue pela UI; entrypoint **local** ou repo com `experiments/mlops-s1b` (evitar falha “script não no Git”).  
4. Smoke: inferência num frame do export com caixas sobrepostas.

### Critério de saída P0
- [x] Modelo `.pt` estável no PC de ensaio (`bib_detector_frcnn_mobilenet.pt`) — ONNX adiado (API detection)  
- [x] Inferência CLI desenha caixas `bib` sem GT como input (`infer_bib_detector.py`)  
- [x] Manifesto com `dataset_id`, hash, métricas de treino  
- [ ] Qualidade visual aceitável no painel (iterar dados/epochs se preciso) → **P1**

---

## P1 — Painel Gradio com motor novo

### Trabalho
1. Novo modo na demo: `video-bib-detector` (default desejado).  
2. Pipeline: frame → detector → crops peito → PaddleOCR + `bib_variants` → overlay.  
3. Manter modos `gt-coco` (auditoria OCR) e opcionalmente ROI (debug).  
4. Play no browser do MP4/H.264 com caixas + número.

### Critério de saída P1
- [x] Modo `video-bib-detector` na Gradio + `run_video_bib_detector`  
- [x] Smoke: 12 frames → 24 detecções, 21 com número OCR  
- Upload vídeo → Processar → **play** com peitos + números  

```powershell
$env:PYTHONPATH = "C:\CURSOR\cronocheckpoint\experiments\vision-spike\src"
D:\tempogo-vision-spike\.venv\Scripts\python.exe -m vision_spike.demo_app
# modo default: video-bib-detector (peito+número)
```

---

## P2 — Fechar evidência S1 (gate)

### Trabalho
1. Atualizar `doc/58` com OCR medido (77,5% crops) + resultados detector no vídeo.  
2. Se existir `cruzamentos.jsonl`: exact-match / recall de passagem (CRITERIOS).  
3. Decisão: **go S2** / **revisar** / **no-go**.

### Critério de saída P2
- [x] Relatório 58 atualizado com números medidos  
- [x] Relatório de estado P2: [relatorio-estado-p2-2026-11-25.md](relatorio-estado-p2-2026-11-25.md)  
- [x] Decisão: **Revisar S1** (não Go S2 ainda)

---

## P3 — Tracking + bib_digits (ensaio)

### Trabalho
1. Tracker IoU simples: ID estável + hold do último número (`vision_spike/tracker.py`).  
2. `bib_digits=4` no OCR (padrão exacto + variantes `11506`→`1506`).  
3. Gradio: sliders/checkbox; overlay `#ID número` (verde OCR / amarelo hold).

### Critério de saída P3
- [x] `run_video_bib_detector(..., track=True, bib_digits=4)`  
- [x] Controlo na Gradio + testes unitários tracker/bib  
- [x] Smoke no vídeo real (ver evidência em `D:\tempogo-mlops\evidence\s1-real\demo\run_*_video-bib-detector`)

---

## P4 — Worker sombra (ensaio isolado)

Conforme doc 59, **sem** monólito TempoGo / Wiclax:

- CLI `vision_spike.shadow_worker` — vídeo + manifesto → `candidates.jsonl`  
- Contrato: [contrato-worker-sombra-p4.md](contrato-worker-sombra-p4.md)  
- Runtime `.pt` (ONNX continua adiado)  
- Gradio **não** vai para produção

### Critério de saída P4
- [x] Contrato documentado  
- [x] Worker CLI + smoke sombra em `D:\tempogo-mlops\evidence\shadow\`  

---

## P5 — Super Admin (depois)

- Catálogo de modelos + manifesto + aprovação  
- Links CVAT/ClearML; TempoGo não recria canvas de anotação  

---

## Ordem de implantação imediata

```
P0 (treino detector) → P1 (Gradio motor novo) → P2 (relatório/gate)
         ↓ go
      P4 worker → P5 Super Admin
```

## Riscos

| Risco | Mitigação |
|---|---|
| Dataset pequeno | Mais tasks CVAT subset; data aug; não declarar S1 go cedo |
| AGPL | Lista branca de libs; aprovação escrita se Ultralytics |
| Expectativa “já é TempoGo” | Painel = ensaio até P4 |
| Agent Git sem scripts | Entry local / publicar código no repo usado pelo Agent |
| RAM | CVAT xor ClearML xor treino+demo |

## Definição de “fechou corretamente” para TempoGo

1. Painel local mostra peito+número em vídeo sem anotação manual (P1).  
2. Métricas S1 registadas e go/no-go explícito (P2).  
3. Modelo versionado (manifesto) e worker sombra (P4).  
4. Publicação via Super Admin (P5) — só então “no TempoGo” de verdade.

## Próxima ação de implementação (agora)

**S1 medido (Revisar).** Evolução em sprints → sombra TempoGo / P5:  
[plano-sprints-sombra-tempogo.md](plano-sprints-sombra-tempogo.md) (**AGUARDA APROVAÇÃO**).

Fecho S1: [plano-fecho-s1-sombra-tempogo.md](plano-fecho-s1-sombra-tempogo.md) · [relatorio-fecho-s1-2026-11-26.md](relatorio-fecho-s1-2026-11-26.md).
