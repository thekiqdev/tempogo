# Relatório — Sprint L1 (ranking / cronometragem no campo)

Data: 2026-12-01.  
Bloco: **MVP-Live** (antes de L2 `shadow_live --publish`).

## Objectivo

No ecrã da câmara, mostrar um **quadro de passagens** (bib + hora + conf) ao lado do preview — estilo cronometragem — actualizado com o poll existente.

## Feito

| ID | Tarefa | Estado |
|---|---|---|
| L1.1 | Layout `field-camera-stage` (preview + board) | feito |
| L1.2 | Lista `# · Bib · Hora · Conf` (mais recente primeiro) | feito |
| L1.3 | CSS desktop split / mobile stack | feito |
| L1.4 | Runbook campo | feito |

## Critério de pronto

- [x] Ranking visível sem abrir o ecrã “leituras”  
- [x] Hora = `received_at` formatada  
- [x] Actualiza com o mesmo poll de candidatos (~2,5 s)  

## Fora de escopo (seguinte)

- Overlay/bbox no vídeo (P2)  
- Live contínuo no worker (**L2**)  

## L1.1 — Layout 70/30 (2026-12-01)

| Ajuste | Estado |
|---|---|
| `.field-app.field-camera` até ~1440px (anula 760/430) | feito |
| Grid **7fr / 3fr** (70/30) | feito |
| Colunas Bib/Hora/Conf sem overlap (`nowrap` + grelha fixa) | feito |
| Preview mais alto (`72vh`) | feito |

## L1.2 — Ranking agrupado por bib (2026-12-01)

| ID | Tarefa | Estado |
|---|---|---|
| L1.2.1 | 1 linha por bib (UI; não cria `observations`) | feito |
| L1.2.2 | Colunas `# · Bib · 1ª hora · N · Conf` | feito |
| L1.2.3 | `#` = ordem da 1ª leitura; destaque = bib com última actividade | feito |

## Próximo

**L2** — `shadow_live --publish` no PC ligado ao posto / `access_id`.
