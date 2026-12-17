# Plano — Demo visual local (upload + overlay)

Data: 2026-11-25.  
**Estado: FECHADO (MVP ensaio)** — 2026-11-25.  
Papel: **complemento de ensaio** até haver detector peitoral.  
Não altera TempoGo core, Wiclax, API/web de produção.

> **Prioridade atual:** ver [plano-detector-painel-tempogo.md](plano-detector-painel-tempogo.md).  
> Não investir mais em ROI Gradio como caminho para marcações por peito.

## Objetivo (cumprido como ensaio)

Permitir, no PC de ensaio, **enviar vídeo/imagem** e **ver** overlay num browser local (`http://127.0.0.1:7860`), sem implantar no produto.

## O que a demo entrega vs o que o operador precisa

| Entrega demo | Painel desejado (peito + número no vídeo virgem) |
|---|---|
| ROI / HOG / GT-COCO + PaddleOCR | Detector peitoral + OCR (+ tracking depois) |
| Feito nas Etapas 0–2 | **Fora deste plano** → plano detector |

## Fora de escopo (mantido)

- IP público / SaaS
- Integração TempoGo / Super Admin
- Ultralytics YOLO (AGPL) sem aprovação
- Declarar S1 concluída só com a demo

## Etapas — estado

| Etapa | Conteúdo | Estado |
|---|---|---|
| 0 | Pré-requisitos OCR/export/D: | **Feito** (YOLOX ONNX adiado) |
| 1 | CLI `render_demo_overlay.py` | **Feito** |
| 2 | Gradio `demo_app` @ 7860 | **Feito** |
| 3 | Modo GT na UI (polish) | **Adiado** — não bloqueia detector |
| 4 | Endurecer vídeos longos | **Adiado** — só se necessário no ensaio |
| 5 | Decisão | **Feita** — ver abaixo |

### Arranque (referência)

```powershell
$env:PYTHONPATH = "C:\CURSOR\cronocheckpoint\experiments\vision-spike\src"
D:\tempogo-vision-spike\.venv\Scripts\python.exe -m vision_spike.demo_app
# → http://127.0.0.1:7860
```

Saídas: `D:\tempogo-mlops\evidence\s1-real\demo\`

## Etapa 5 — Decisão (2026-11-25)

Evidência OCR nos crops GT (`treino_3m_corrida`): Paddle **77,5%** exact-match (após correção do `1` líder).  
Demo ROI no vídeo: mostra zona, **não** localiza peitoral por atleta.

| Conclusão | Ação |
|---|---|
| OCR no peito anotado é útil mas &lt; limiar go S1 (0,80 em cruzamentos) | Melhorar OCR/dados em paralelo se preciso |
| Falta localizar peito sozinho no vídeo | **Prioridade:** detector peitoral (licença ok) + ClearML + ligar na demo |
| Não avançar TempoGo só com ROI Gradio | Confirmado |

## Definição de pronto (demo) — atingida para MVP

1. [x] `http://127.0.0.1:7860` sobe com um comando  
2. [x] Upload / processar → overlay + download (com correção de paths Gradio)  
3. [x] Modo GT via CLI / opção gt-coco (cores acerto/erro)  
4. [x] README + este plano  
5. [x] Zero alterações ao core TempoGo  

## Próxima ação

Implementar [plano-detector-painel-tempogo.md](plano-detector-painel-tempogo.md) — **não** Etapa 3/4 deste documento.
