# Sprint 3 — UI de revisão (visão sombra)

Data: 2026-11-26.  
Plano: [plano-sprints-sombra-tempogo.md](plano-sprints-sombra-tempogo.md).

## Entregue

| ID | Item | Artefacto |
|---|---|---|
| S3.1 | Lista bib / tempo / conf / track / modelo | Aba **Visão** no admin do evento |
| S3.2 | Certo / Errado / Corrigir bib | `POST /api/v1/vision/shadow/candidates/:id/review` |
| S3.3 | Evidência mínima | bib, t_ms, video_ref, model_version na tabela |
| S3.4 | Estados suggested → accepted/rejected | Colunas `reviewed_*` (migration 023) |

### Código
- `apps/api/migrations/023_vision_candidate_review.sql`
- `apps/api/src/vision-shadow.ts` — review + filtros
- `apps/web/src/vision-shadow-panel.tsx`
- Tab `visao` em `admin-path.ts` / `main.tsx`

## Comportamento
- **Não** cria `observations`
- **Não** Wiclax
- Worker só faz INSERT — não sobrescreve revisões humanas
- Botões ligar/desligar sombra no mesmo ecrã

## Como ver
Admin do evento → separador **Visão** (`…/visao`).

## Próximo
**Sprint 4** — P5 Super Admin (catálogo / aprovar modelo).
