# Sprint 4 — P5 Super Admin (catálogo de modelos)

Data: 2026-11-26.  
Plano: [plano-sprints-sombra-tempogo.md](plano-sprints-sombra-tempogo.md).

## Entregue

| ID | Item | Artefacto |
|---|---|---|
| S4.1 | Catálogo nome/hash/métricas/licença/links | UI `/plataforma/modelos` |
| S4.2 | Aprovar / rejeitar / reverter | API + `platform_audit` |
| S4.3 | Worker só versão aprovada | `assertVisionModelApproved` no POST candidatos |
| S4.4 | Sessão Super Admin existente | Sem upload de pickle |

### Código
- `apps/api/migrations/024_vision_models_catalog.sql`
- `apps/api/src/platform-vision-models.ts`
- `apps/web/src/platform-vision-models.tsx`
- Nav **Modelos visão** no Super Admin

## Fluxo
1. Super Admin **regista** metadados (name = `model_version`, sha256 do `.pt`)  
2. **Aprovar** → único `status=approved`  
3. Worker POST com outro `model_version` → `409 VISION_MODEL_NOT_APPROVED`

## Como usar no ensaio
1. Abrir `/plataforma/modelos`  
2. Registar `bib-detector-frcnn-mobilenet` com sha256 do manifesto em `D:\tempogo-mlops\manifests\…`  
3. Aprovar  
4. Só então `shadow_publish` contra a API  

## Próximo
**Sprint 5** — piloto sombra com vídeos de regressão.
