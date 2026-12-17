# Relatório — Sprint L2 (live sombra publish)

Data: 2026-12-01.  
Bloco: **MVP-Live**.

## Objectivo

Correr `shadow_live` no PC com **publish** ligado a `access_id` vision_camera → candidatos contínuos na Visão e no quadro Passagens.

## Feito

| ID | Tarefa | Estado |
|---|---|---|
| L2.1 | Script `pilot_live_l2.py` (dry-run / `--publish`) | feito |
| L2.2 | Visão: secção Live L2 (access_id + comando copiável) | feito |
| L2.3 | Acessos: copiar `access_id` em cartões câmara | feito |
| L2.4 | Runbook L2 | feito |

## Ensaio dry-run

| Item | Valor |
|---|---|
| Fonte | `smoke_treino_3m.mp4` |
| Frames | 3 (stride 5, max 12) |
| Candidatos locais | **7** |
| Evidência | `D:\tempogo-mlops\evidence\s1-real\pilot-l2\pilot_l2_20261201T163412Z.json` |

## Critério de pronto

- [x] Dry-run do piloto gera evidência JSON  
- [x] UI permite montar comando com `TEMPOGO_VISION_ACCESS_ID`  
- [ ] Publish manual do operador (Visão → Copiar comando live → PowerShell)

## Próximo

Treino / homolog **G1**, ou L3 (telemóvel só preview + lista enquanto o PC faz live).
