# Sprint E2 — Promover rascunho

Data: 2026-11-30.  
Playbook: [playbook-etapa-e-sprints.md](playbook-etapa-e-sprints.md).  
Política: [politica-promocao-visao-sombra.md](politica-promocao-visao-sombra.md).  
Estado: **código pronto — gate de testes**.

---

## Resumo

### O que entrou
- Flag `events.vision_promote_draft_enabled` (default **off**)
- Migration `026_vision_promote_draft.sql`: `observations.source=vision_draft`, session/device null; `promoted_observation_id` no candidato
- API `POST …/vision-promote-draft` + `POST …/candidates/:id/promote-draft`
- Bridge Wiclax: só `source='manual'`
- UI Visão: ligar promoção + botão **Promover rascunho** (aceites; 1 representante por grupo)
- Testes integração E2 no `vision-shadow.test.ts`
- Audit `vision.shadow.candidate.promoted`

### O que ficou de fora
- Envio Wiclax / observation oficial
- Auto-promoção
- Modo câmara no checkpoint (F1)
- UI de listar rascunhos `vision_draft` na gestão de passagens

---

## Testes (gate)

| # | Teste | OK? |
|---|---|---|
| T1 | Migrar `026` na BD local | [x] |
| T2 | Flag off → promote → 409 `VISION_PROMOTE_DRAFT_DISABLED` | [x] (integração) |
| T3 | Aceitar → ligar flag → promover → `source=vision_draft` | [x] (integração) |
| T4 | Re-promover mesmo candidato → 409 `ALREADY_PROMOTED` | [x] (integração) |
| T5 | Segundo aceite mesmo bib+checkpoint → 409 `PROMOTE_DUPLICATE` | [ ] (manual / futuro) |
| T6 | Confirmar bridge / query Wiclax sem linhas `vision_draft` | [x] (filtro + assert integração) |
| T7 | `tests/integration/vision-shadow.test.ts` verde | [x] 7/7 |

Notas:

```
2026-11-30: migrate 026 OK; vision-shadow.test.ts pass (incl. E2).
Validar UI local: Ligar promoção → filtro Aceites → Promover rascunho.
```

---

## Próxima etapa

Etapa E **fechável** após T1–T7. Depois:

- **F1** (só com go): desenho live + modo humano/câmara no checkpoint  
- ou **G** homologação / runbook  
- Reabrir D2 se novos erros de modelo aparecerem  
