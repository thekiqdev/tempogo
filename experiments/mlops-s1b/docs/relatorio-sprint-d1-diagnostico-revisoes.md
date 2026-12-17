# Sprint D1 — Diagnóstico a partir das revisões

Data: 2026-11-30.  
Playbook: [playbook-etapa-d-sprints.md](playbook-etapa-d-sprints.md).  
Taxonomia: [taxonomia-erros-visao-sombra.md](taxonomia-erros-visao-sombra.md).  
Estado: **fechado — saltar D2/D3; seguir Etapa E**.

---

## Resumo

### O que entrou
- Taxonomia de erros (`CORRECT`, `OCR_DIGIT`, `FALSE_BIB`, …)
- Script `diagnose_vision_reviews.py` (CSV/JSONL → markdown + JSON)
- Playbook Etapa D
- Corrida inicial sobre dump local do Postgres de ensaio

### O que ficou de fora
- Retreino / novos dados (D2) — **adiado de propósito**
- Re-medida S1 formal (D3)
- UI de etiquetas na Visão (opcional futuro)

---

## Achados do snapshot local (2026-11-30)

Fonte: `app.vision_candidates` → `D:\tempogo-mlops\evidence\diagnostics\vision_export_d1_db.csv`  
Saída: `reviews_diag_20261130T154922Z.md`

| Métrica | Valor |
|---|---|
| Linhas | 296 |
| Aceites | 148 |
| Sugeridos | 148 |
| Rejeitados | **0** |
| Corrigidos (`reviewed_bib`) | **0** |
| Bibs distintos | 7 |
| Tracks | 8 |
| Conf média | ~0,997 |

Top bibs (aceites = sugeridos em espelho): `3708` (62+62), `6507`, `1506`, `2233`, `3418`, `6534`, `1614`.

### Interpretação
1. Sem rejeitados/corrigidos no snapshot inicial; ensaio posterior confirmou **números enviados correctamente**.  
2. Espelho 148/148 → duplicados de publish / vista Agrupado — UX, não falha de modelo.  
3. Confiança alta; sem padrão OCR/falso bib → **D2 não justificado**.

### Prioridade
| Prioridade | Acção |
|---|---|
| Feito | Manter modelo aprovado actual |
| Feito | **Saltar D2/D3** |
| Seguinte | **Etapa E** — regras de promoção |

---

## Testes (gate)

| # | Teste | OK? |
|---|---|---|
| T1 | Taxonomia lida e compreendida | [x] |
| T2 | Export / dump analisado | [x] |
| T3 | Script corre e gera `.md` + `.json` em `diagnostics\` | [x] |
| T4 | Relatório reflecte contagens coerentes | [x] |
| T5 | Decisão explícita “vídeo / ensaio sem erros observáveis que justifiquem retreino” | [x] |
| T6 | Decisão escrita: **saltar D2** | [x] |

Notas do operador:

```
Ensaio Visão: bibs correctos no upload/revisão.
Decisão: saltar D2 / saltar D3 → Etapa E
```

---

## Próxima etapa

**Etapa E** — [playbook-etapa-e-sprints.md](playbook-etapa-e-sprints.md) / [relatorio-sprint-e1-politica-promocao.md](relatorio-sprint-e1-politica-promocao.md).

Reabrir D2 só se um vídeo novo mostrar padrão etiquetado (OCR / falsos bibs).
