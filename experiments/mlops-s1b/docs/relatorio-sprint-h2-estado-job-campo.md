# Relatório — Sprint H2 (estado do job no telemóvel)

Data: 2026-12-01.  
Bloco: **H** (fecho campo telemóvel).

## Objectivo

O operador vê se o trecho enviado está na fila, a processar, processado ou falhou — com erro curto quando falha.

## Feito

| ID | Tarefa | Estado |
|---|---|---|
| H2.1 | `GET /api/v1/field/vision/jobs/:id` (só próprio acesso câmara) | feito |
| H2.2 | Poll no `FieldCamera` até estado terminal | feito |
| H2.3 | Labels + erro curto na UI | feito |
| H2.4 | Runbook campo | feito |

## Critério de pronto

- [x] UI: `queued` / `running` / `succeeded` / `failed`  
- [x] Falha mostra mensagem curta  
- [x] Job alheio / outro posto → 404  

## Próximo

**H3** — ensaio e2e telemóvel (chunk → job succeeded → candidatos na Visão e no ecrã).
