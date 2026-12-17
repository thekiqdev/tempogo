# S1b — Impacto e pedido de aprovação (Docker / disco)

Atualizado: 17/11/2026. **Migração VHDX aplicada (aprovada pelo responsável).**

## Migração concluída (17/11/2026 ~16:43)

| Item | Valor |
|---|---|
| Método | Cópia para `D:\Docker\wsl\disk\` + junction no path original |
| VHDX ativo | `D:\Docker\wsl\disk\docker_data.vhdx` (~117 GB) |
| Junction | `%LOCALAPPDATA%\Docker\wsl\disk` → `D:\Docker\wsl\disk` |
| Disco **C:** livre após | **~120 GB** (libertados ~117 GB) |
| Disco **D:** livre após | **~265 GB** |
| Docker | Engine 29.9.2 OK; containers S1b voltaram |
| Evidência | `D:\tempogo-mlops\evidence\docker-migrate\RESULT.txt` |

## Situação anterior (pré-migração)

| Item | Valor |
|---|---|
| Disco **C:** livre | chegou a ~0,8 GB (VHDX ~117 GB no C:) |
| VHDX Docker | `C:\Users\...\Docker\wsl\disk\docker_data.vhdx` |
| Porta 8080 | Ocupada → CVAT/ClearML em **8082/8083** |
| GPU | RTX 3050 6 GB, driver 616.92 |

## Opção A — recomendada agora (sem mudança global de storage)

**Instalar CVAT + ClearML mantendo o VHDX no C:, com dados da S1b em `D:\tempogo-mlops\` (bind mounts).**

Impacto:

- **Não** move o disco Docker; **não** afeta a localização dos outros projetos.
- Imagens Docker ocupam espaço no VHDX (C:); mídia/datasets/artefatos S1b no D:.
- Exige apenas **iniciar o Docker Desktop** e `compose up` dos stacks isolados.
- Downtime: nenhum para outros projetos, salvo se já estiverem parados com o Docker parado.

## Opção B — migrar VHDX para `D:\Docker\` (global)

Continua válida a longo prazo se o C: voltar a apertar. Afeta **todos** os projetos Docker; exige parar o Desktop, alterar disk image e reiniciar. **Só com aprovação explícita.** Script: `scripts/00_move_docker_disk.ps1`.

## Portas (bind localhost)

| Serviço | Porta host |
|---|---|
| CVAT UI | `127.0.0.1:8082` |
| ClearML Web | `127.0.0.1:8083` |
| ClearML API | `127.0.0.1:8008` |
| ClearML Files | `127.0.0.1:8081` |

## Decisão operacional desta sessão

Na ausência de pedido para migrar o VHDX, a S1b **prossegue com a Opção A** (instalar stacks isolados; dados em D:). Se preferir a Opção B antes do pull, responda **“Aprovo mover o disco Docker para D:\Docker\”** e a instalação pausa até a migração.
