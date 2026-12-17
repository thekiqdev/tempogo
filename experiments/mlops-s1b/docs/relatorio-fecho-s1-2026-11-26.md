# Relatório de fecho S1 — cruzamentos (A3/A4)

Data: 2026-11-26.  
Plano: [plano-fecho-s1-sombra-tempogo.md](plano-fecho-s1-sombra-tempogo.md).  
Critérios: [CRITERIOS.md](../../vision-spike/CRITERIOS.md).

## Decisão

**Revisar S1** (não Go S2 / não No-go).

| Limiar Go | Medido | OK? |
|---|---|---|
| Exact-match ≥ 0,80 | **0,675** (54/80) | Não |
| Recall passagem ≥ 0,85 | **0,975** (78/80) | Sim |
| Revisão est. ≤ 0,25 | ~0,31 entre recuperados | Não |

Exact-match ≥ 0,50 e recall ≥ 0,60 → **não** No-go.

## Evidência

| Item | Valor |
|---|---|
| GT | `D:\tempogo-vision-spike\ground_truth\cruzamentos.jsonl` (80, derivado CVAT humano) |
| Eval | `D:\tempogo-mlops\evidence\s1-real\cruzamentos\eval_at_gt_20261126T140549Z\` |
| Modo | Seek nos timestamps GT + FRCNN + Paddle (`bib_digits=4`) |
| Janela | ±1000 ms (associação prefere bib exacto na janela) |

### Métricas

| Métrica | Valor |
|---|---|
| Exact-match | 54 / 80 = **0,675** |
| Recall passagem | **0,975** |
| Identity swap | 13 |
| Missed | 2 |
| Preds com bib | 68 / 84 detecções |
| CER médio | ~0,27 |
| Erro temporal p50 / p95 | ~0 ms / ~500 ms |

### Contexto auxiliar (já medido)

| Pipeline | Exact-match |
|---|---|
| OCR em crop GT (Paddle) | 0,775 |
| Detector+OCR nos frames GT (este relatório) | 0,675 |

A queda 0,775 → 0,675 vem sobretudo de **detecção/OCR em caixa automática** (não só associação).

## Interpretação

- O sistema **encontra** peitos no instante certo (recall alto).  
- Ainda **erra o número** com frequência demais para Go (exact 67,5% < 80%).  
- Erros tipicamente corrigíveis com **mais dados CVAT**, limiar/OCR, ou retreino — alinhado a **Revisar**, não abandonar o caminho.

## Próximos passos (Revisar S1)

1. Mais anotações CVAT / retreinar detector.  
2. Rever casos `identity_swap` e `empty_bib` na pasta `eval_at_gt_*`.  
3. Repetir `eval_s1_at_crossings.py` até limiares Go.  
4. Só então Parte B do plano (sombra TempoGo / P5).

## Nota — eval full-vídeo (concluído)

`eval_20261126T140241Z` (stride 5, 2171 frames, ~48 min): recall **1,0**, exact-match **0,50**, muitas duplicatas (4142 preds com bib).  
Correu com associação antiga (sem preferir bib exacto); a decisão oficial deste fecho continua a ser a medição **@ timestamps GT** (exact **0,675**). Confirma recall alto no vídeo completo.
