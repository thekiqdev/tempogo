# Relatório de estado — P3 (tracking + bib_digits)

Data: 2026-11-25.

## Entregue

| Item | Estado |
|---|---|
| `SimpleIouTracker` (IoU + ID + hold do bib) | OK |
| Pipeline `run_video_bib_detector(track=True, bib_digits=4)` | OK |
| Gradio: dígitos + checkbox tracker | OK |
| Testes unitários bib/tracker | OK (9 testes) |

## Overlay

- Verde: número lido neste frame  
- Amarelo (`hold`): número herdado do track quando o OCR falha  
- Label: `#ID número`

## Smoke (vídeo real, 40 frames, stride=5)

Pasta: `D:\tempogo-mlops\evidence\s1-real\demo\run_20261125T190251Z_video-bib-detector`

| Métrica | Valor |
|---|---|
| Detecções | 75 |
| Com número | 52 |
| Hold (memória) | 6 |
| Tracks distintos | 19 |
| Top track (#7) | 16 aparições (ID estável) |
| Ex. peitorais 4d | 3708, 6507, 1872, 1506, 2233… |

## Próximo

**P4** — worker inferência + manifesto (caminho TempoGo sombra), só após go explícito.  
Decisão S1 permanece **Revisar** (P2); P3 melhora estabilidade visual no painel, não fecha o gate sozinho.
