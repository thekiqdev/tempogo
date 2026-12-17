# Sprint 1 — API candidatos sombra

Data: 2026-11-26.  
Plano: [plano-sprints-sombra-tempogo.md](plano-sprints-sombra-tempogo.md).  
Contrato: [contrato-api-vision-shadow-s1.md](contrato-api-vision-shadow-s1.md).

## Entregue

| ID | Item | Artefacto |
|---|---|---|
| S1.1 | Schema / contrato | `contrato-api-vision-shadow-s1.md` |
| S1.2 | Credencial máquina | `POST/GET /api/v1/vision/worker-credentials` (+ revoke) |
| S1.3 | Ingestão idempotente | `POST /api/v1/vision/shadow/events/:eventId/candidates` → `app.vision_candidates` |
| S1.4 | Flag | `events.vision_shadow_enabled` + `POST /api/v1/events/:id/vision-shadow` |
| S1.5 | Testes | `tests/integration/vision-shadow.test.ts` |

### Código
- Migration `apps/api/migrations/022_vision_shadow.sql`
- Módulo `apps/api/src/vision-shadow.ts` (registado em `app.ts`)

## Garantias
- **Não** escreve `app.observations`
- **Não** Wiclax
- Flag off → `409 VISION_SHADOW_DISABLED`
- Idempotência por `(organization_id, event_id, client_event_id)`

## Testes
`npm run typecheck -w @tempogo/api` — OK.  
Integração: requer Postgres em `TEST_DATABASE_URL` (porta 55432). Neste host o DB estava **offline** (`ECONNREFUSED`); correr quando o stack de teste estiver up:

```powershell
npm run build -w @tempogo/contracts
node --env-file=.env --import tsx --test tests/integration/vision-shadow.test.ts
```

## Próximo
**Sprint 2** — worker sombra a POSTAR candidatos (pipeline bib-detector → API).
