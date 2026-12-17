# S1b — Verificação de segurança e plano final de migração Docker → D:

Data: 16/11/2026.  
**Nenhuma migração, prune, compactação ou exclusão foi executada.**

Pedido anterior: [IMPACTO-APROVACAO.md](IMPACTO-APROVACAO.md).  
Este documento é o inventário e o plano para aprovação explícita da migração.

---

## 1. Espaço atual

| Disco | Livre | Usado |
|---|---|---|
| **C:** | **~4,45 GB** | ~472 GB |
| **D:** | **~58,9 GB** | ~873 GB |
| VHDX Docker | `C:\Users\kssan\AppData\Local\Docker\wsl\disk\docker_data.vhdx` | **~33,88 GB** |

Resumo `docker system df` (dentro do VHDX):

| Tipo | Total | Ativo | Tamanho | Recuperável (Docker) |
|---|---|---|---|---|
| Images | 27 | 11 | 5,56 GB | 1,48 GB (26%) |
| Containers | 22 | 7 | 13 MB | 4 MB |
| Volumes | 35 | 20 | 1,90 GB | 0,50 GB (26%) |
| Build cache | 938 | 0 | **23,78 GB** | **21,43 GB** |

Importante: “recuperável” no cache **não libera automaticamente o C:**. O arquivo `.vhdx` no Windows só encolhe com compactação/relocação. Por isso prune sozinho **não** resolve a S1b com segurança.

---

## 2. Inventário — containers em execução (proteger)

| Nome | Projeto compose | Imagem | Portas |
|---|---|---|---|
| `seuveiculo-backend` | seuveiculo | seuveiculo-backend | 3010 |
| `seuveiculo-postgres` | seuveiculo | postgres:15 | 5436→5432 |
| `racekit_postgres` | racekit | postgres:15-alpine | 5434→5432 |
| `taskbar-crime-s45-postgres-1` | taskbar-crime-s45 | postgres:17-alpine | 127.0.0.1:55445→5432 |
| `raceflow_postgres` | cronoteam | postgres:15-alpine | **5432** |
| `agenciadev-postgres` | agenciadev | postgres:16-alpine | 5435→5432 |
| `painelcrm_postgres` | painelcrm | postgres:15-alpine | 5433→5432 |

Estes sete estão **saudáveis/ativos**. A migração oficial do Docker Desktop reinicia o engine; eles **param temporariamente** e devem voltar se `restart` estiver configurado — validar após o Apply & Restart.

## 3. Inventário — projetos / containers parados (TempoGo e outros)

| Projeto | Containers (status) | Observação |
|---|---|---|
| **cronocheckpoint** | database + mailpit (exited) | Postgres local TempoGo; volume `cronocheckpoint_postgres-data` (~206 MB) |
| **cronocheckpoint-homolog** | web, api, migrate, database, mailpit (exited) | Homolog; volumes homolog + caddy |
| (sem label) | `cc-pitr-source/restore` (exited) | Ensaios PITR; volumes `cc-pitr-*` |
| clube-taup | postgres + redis (exited) | Parado |
| docker (painelcrm_ia) | postgres + redis (exited) | Parado |
| racekit-redis | exited | Parado |
| taskbar-negup02-disposable | exited | Descartável aparente |

Imagens TempoGo/cronocheckpoint presentes (paradas): `tempogo-api:*`, `tempogo-web:*`, `cronocheckpoint-*-homolog`, `cronocheckpoint-api/web` sprint05, etc. **Não apagar** neste plano.

## 4. Volumes — em uso vs órfãos (Links=0)

### Com link (não tocar sem necessidade)

Inclui, entre outros: `cronocheckpoint_postgres-data`, `cronocheckpoint-homolog_*`, `seuveiculo_*`, `painelcrm_postgres_data`, `racekit_postgres_data`, `taskbar-crime-s45_taskbar_pg`, `agenciadev_agenciadev_pgdata`, `cronoteam_postgres_data`, `cc-pitr-*`, `docker_painelcrm_ia_pg_data`, `clube-taup_*`.

### Órfãos Links=0 (~0,5 GB somados)

`docker_pg_data`, `docker_postgres_data`, `docker_redis_data`, `credcar-finance_*`, `clube-taup-postgres-data` (nome alternativo), vários IDs anônimos, etc.

**Neste plano: não excluir órfãos antes da migração.** Podem ser revisados **depois**, com lista e aprovação separada. Risco de apagar dado de projeto antigo ainda útil.

## 5. Espaço recuperável **sem** apagar dados importantes

| Ação | Libera no C: de imediato? | Risco | Recomendação agora |
|---|---|---|---|
| `docker builder prune` (~21 GB internos) | Em geral **não** (VHDX não encolhe sozinho) | Baixo para dados; rebuilds mais lentos | **Não executar agora**; opcional **após** migração bem-sucedida |
| Apagar imagens dangling / não usadas (~1,5 GB) | Pouco / incerto no VHDX | Médio (pode remover tags ainda úteis) | **Não** |
| Apagar volumes órfãos (~0,5 GB) | Pouco | Alto se volume ainda for de projeto | **Não** |
| Compactar VHDX manualmente | Só após idle + `optimize-vhd` / disco | Médio | **Não** neste passo |
| **Mover disk image para D: (UI oficial)** | **Sim** — C: deixa de carregar o VHDX ~34 GB | Médio (downtime Docker) | **Caminho recomendado** |

Conclusão: não há recuperação segura e significativa no C: **sem** migrar o VHDX ou apagar dados. A migração oficial é a opção alinhada a “manter projetos intactos”.

## 6. Estimativa de espaço — CVAT + ClearML + datasets

| Item | Estimativa | Onde deve ficar |
|---|---|---|
| Imagens CVAT (server~0,7 GB comprimido + UI + postgres/redis/deps) | **~4–8 GB** descompactados no Docker | VHDX em **D:** após migração |
| ClearML Server + Mongo + Elasticsearch + Redis | **~6–12 GB** imagens iniciais | VHDX em **D:** |
| Dados ClearML (ES/Mongo/files) — início S1b | **5–15 GB** | Preferir bind `D:\tempogo-mlops\clearml\data` |
| Dados CVAT (mídia anotação) — sintético | **<1 GB** | Volume Docker / D: |
| Datasets/exports/manifests S1b | já em D: (~sintético mínimo) | `D:\tempogo-mlops\datasets` |
| Headroom / crescimento curto prazo | **+15–20 GB** | D: |
| **Total confortável S1b** | **~35–50 GB** no D: | D: tem ~59 GB livres — **cabe**, com margem justa; monitorar |

ClearML documenta “≥50 GB free” como regra geral de servidor; para S1b experimental local, cabe no D: se o VHDX e os bind mounts forem para D:, evitando C:.

RAM: 7 Postgres já rodando + CVAT + ClearML (ES) é pesado. Plano operacional: **subir CVAT e ClearML sequencialmente** ou parar stacks não essenciais durante o primeiro `compose up` se houver pressão de memória.

## 7. Backups e recuperação (antes da migração)

### O que já existe

- Workspace S1b: `D:\tempogo-mlops\` (datasets sintéticos, scripts).
- Script: `experiments/mlops-s1b/scripts/backup_volumes.ps1` (ainda não rodado como dump pré-migração).
- Documentação Docker oficial: backup do VHDX com Docker **parado**.

### Procedimento de recuperação se a migração falhar

1. Docker Desktop fechado (`Quit`).
2. `wsl --shutdown`.
3. Restaurar `docker_data.vhdx` a partir da cópia de segurança (passo B abaixo) para  
   `%LOCALAPPDATA%\Docker\wsl\disk\docker_data.vhdx` **ou** para o path configurado em Settings.
4. Reabrir Docker Desktop; validar `docker ps -a` e um Postgres conhecido (`cronocheckpoint_postgres-data` / `seuveiculo-postgres`).

### Backup obrigatório **antes** do Apply & Restart (quando aprovado)

| Passo | Ação | Destino |
|---|---|---|
| B1 | Quit Docker Desktop + `wsl --shutdown` | — |
| B2 | Copiar `docker_data.vhdx` (~34 GB) | `D:\Docker\backup-pre-migracao\docker_data.vhdx` |
| B3 | Exportar inventário | já em `D:\tempogo-mlops\evidence\` (`docker-inspect.json`, este plano) |
| B4 | (Opcional) `docker compose` docs dos projetos ativos | só referência; não altera dados |

Espaço para B2: D: precisa de **~34 GB livres além** do destino final. Hoje há ~59 GB → após cópia restam ~25 GB antes de a UI mover/duplicar.  
**Risco:** a UI do Docker Desktop ao “mover” pode precisar de espaço temporário extra (cópia). Com ~59 GB e VHDX de ~34 GB, a margem é **apertada** se mantiver o backup e a cópia de trabalho ao mesmo tempo.

### Mitigação de espaço no D: durante a migração

Ordem recomendada após aprovação:

1. Criar `D:\Docker\` (vazio).
2. **Não** manter backup completo **e** segunda cópia ativa se D: ficar &lt; 40 GB livres no meio do processo.
3. Preferir: (a) backup VHDX em HD externo / outro path, **ou** (b) backup só se D: tiver ≥ 70 GB livres, **ou** (c) migrar via UI **sem** segunda cópia local se aceitar risco (não ideal).
4. Ideal: liberar ~10–15 GB no D: antes (lixo do usuário, não Docker) **ou** backup do VHDX em mídia externa.

Se D: não puder hospedar backup + migração simultâneos, **parar e informar** antes de Apply — não improvisar apagando volumes de projetos.

## 8. Migração pelo mecanismo oficial (avaliação)

### Método aprovado

Docker Desktop → **Settings → Resources → Advanced → Disk image location → Browse** → escolher `D:\Docker` → **Apply & Restart**.

- Documentação/fórum oficiais: a UI **move** o disk image; **não** mover o `.vhdx` manualmente no Explorer.
- Backend atual: **WSL2** (`EngineTypeWindows: wsl2`).
- Resultado esperado: estrutura sob `D:\Docker\...` com o VHDX fora do C:.
- C: deve recuperar da ordem de **~30+ GB** (tamanho do arquivo VHDX) após a mudança bem-sucedida e remoção segura do arquivo antigo (só depois de validar).

### O que **não** fazer

- Não `wsl --export/import` paralelo sem necessidade (mais propenso a erro se a UI já move).
- Não editar `settings-store.json` à mão como caminho principal.
- Não rodar `00_move_docker_disk.ps1` com cópia manual **em paralelo** à UI (risco de duas fontes de verdade).
- Não prune/delete volumes “para caber” antes da migração.

### Impacto nos projetos

| Recurso | Efeito |
|---|---|
| Todos os containers | Downtime durante Apply & Restart |
| Volumes/imagens | Preservados dentro do VHDX movido |
| TempoGo / cronocheckpoint | Intactos se migração OK; validar Postgres após |
| seuveiculo, painelcrm, racekit, etc. | Idem |
| Portas 5432–5436, 3010 | Continuam; ClearML/CVAT usarão 8082/8083/8008/8081 |
| Código em `C:\CURSOR\cronocheckpoint` | Não afetado |
| S1 `D:\tempogo-vision-spike` | Não afetado |

### Validação pós-migração (obrigatória antes de instalar CVAT/ClearML)

1. `docker info` / Docker Desktop healthy.  
2. `docker ps -a` — mesmos 22 containers.  
3. Subir ou verificar um Postgres (`seuveiculo-postgres` ou volume `cronocheckpoint_postgres-data`).  
4. Confirmar VHDX sob `D:\Docker\` e que C: livre subiu materialmente.  
5. Só então `01_install_cvat.ps1` / `02_install_clearml.ps1`.

---

## 9. Plano final (resumo executivo)

```text
[AGORA — só leitura] inventário OK
       │
       ▼
[APROVAÇÃO] migrar Disk image location → D:\Docker\ via UI oficial
       │
       ├─ Pré: garantir espaço D: para operação (ideal backup VHDX externo ou ≥70 GB livres)
       ├─ Quit Docker + wsl --shutdown
       ├─ Backup VHDX (se espaço permitir)
       ├─ UI: Browse → D:\Docker → Apply & Restart
       └─ Validar containers/volumes TempoGo e demais projetos
       │
       ▼
[DEPOIS] instalar CVAT (8082) + ClearML (8083/8008/8081) + Agent
       │
       ▼
[S1b] fluxo visual sintético + relatório 60
```

### Espaço — cenário esperado

| Momento | C: livre (ordem) | D: livre (ordem) |
|---|---|---|
| Agora | ~4,5 GB | ~59 GB |
| Após migração bem-sucedida (VHDX no D:) | **~35–40 GB** | **~25 GB** (59 − 34) se VHDX só muda de disco |
| Após pull CVAT+ClearML no D: | estável | **~10–20 GB** restantes (monitorar) |

### Riscos residuais

1. **Espaço D: apertado** durante backup+cópia — mitigar com backup externo ou pular cópia local duplicada sob aceite explícito.  
2. **Downtime** de 7 Postgres/apps em execução.  
3. **Falha de migração** — recuperar pelo VHDX de backup.  
4. **RAM** ao subir CVAT+ClearML com muitos Postgres — subir stacks S1b em sequência.  
5. ClearML SSPL — continua só localhost / uso interno.

---

## 10. Pedido de aprovação (próximo passo)

Responda explicitamente:

1. **Aprovo a migração oficial** do Disk image location para `D:\Docker\` conforme este plano, **com backup do VHDX no D: se houver espaço** (ou indicar backup externo).  
2. **Aprovo a migração sem backup local do VHDX** (aceito risco; não recomendado).  
3. **Não aprovo** — permanecemos sem instalar CVAT/ClearML.

Após a opção 1 ou 2, a execução será: backup (se 1) → migração UI → validação → instalação S1b.  
Continua **proibido** neste passo: prune, exclusão de volumes, apagar imagens TempoGo, alterar `apps/*`.
