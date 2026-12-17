# Relatório — Sprint H3 (e2e campo telemóvel)

Data: 2026-12-01.  
Bloco: **H** (fecho campo telemóvel) — **fechado**.

## Objectivo

Provar o circuito completo: acesso `vision_camera` → chunk → job sombra → candidatos iguais na Visão admin e no ecrã de campo.

## Feito

| ID | Tarefa | Estado |
|---|---|---|
| H3.1 | Teste integração `tests/integration/vision-field-h3.test.ts` | feito |
| H3.2 | Ensaio automatizado (API efémera + Python `shadow_publish`) | feito |
| H3.3 | Evidência JSON em `D:\tempogo-mlops\evidence\s1-real\pilot-h3\` | feito |
| H3.4 | Runbook campo actualizado | feito |

## Resultado do ensaio

| Item | Valor |
|---|---|
| Teste | `H3: campo chunk → job → candidatos` |
| Vídeo | `smoke_treino_3m.mp4` (8 frames) |
| Duração | ~13 s |
| Job | `succeeded` (`a754c6c6…`) |
| Candidatos | **7** (campo = Visão) |
| Último bib | **7125** (amostra: 7125, 3022, 3069, 2366, 1506) |
| Evidência | `D:\tempogo-mlops\evidence\s1-real\pilot-h3\` |

Reproduzir:

```powershell
node --env-file=.env --import tsx --test tests/integration/vision-field-h3.test.ts
```

Opcional: `VISION_H3_MAX_FRAMES=8` (default).

## Critério de pronto

- [x] chunk → job `succeeded`  
- [x] candidatos no endpoint de campo  
- [x] mesmo bib na Visão admin  

## Bloco H — estado

| Sprint | Estado |
|---|---|
| H1 HUD último lido | fechado |
| H2 estado do job | fechado |
| H3 e2e campo | **fechado** |

## Próximo (plano)

**G1** — Homologação (migrations + modelo + piloto noutro ambiente).
