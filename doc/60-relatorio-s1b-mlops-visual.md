# Relatório S1b — Ambiente visual MLOps (CVAT + ClearML)

Estado: **ambiente visual local operacional (aceite S1b demonstrado com dados sintéticos)**.  
Data: 17/11/2026.  
Proposta: [59-mlops-visual-cvat-clearml.md](59-mlops-visual-cvat-clearml.md).  
Workspace: `D:\tempogo-mlops\` · código experimental: `experiments/mlops-s1b/`.  
Evidências: `D:\tempogo-mlops\evidence\s1b\`.

S1 (vídeo real) permanece **independente e incompleta**: [58-relatorio-s1-vision-spike.md](58-relatorio-s1-vision-spike.md).

## 1. Tecnologias e versões instaladas

| Item | Versão / nota |
|---|---|
| Docker Desktop | 4.97.0 (Engine 29.x, Compose v5.x) |
| WSL | 2 |
| Python host (venv train) | 3.12 + `D:\tempogo-mlops\.venv-train` |
| PyTorch | 2.6.0 (CPU no venv de treino) |
| ClearML SDK | 1.18.0 (Apache-2.0) |
| ClearML Agent | instalado no mesmo venv (requer `setuptools<81` / `pkg_resources`) |
| ClearML Server | `clearml/server:2.0.0` (SSPL — **uso interno localhost**) |
| Elasticsearch | 8.17.0 (`ES_JAVA_OPTS=-Xms512m -Xmx512m`) |
| MongoDB | 6.0.19 |
| Redis (ClearML) | 7.4.2 |
| CVAT Community | `cvat/server:v2.31.0` + `cvat/ui:v2.31.0` (MIT) |
| Traefik (CVAT) | v3.3 — provider Docker desabilitado; rotas estáticas (ver override) |
| Ultralytics | **não utilizado** |
| ONNX | preferencial na inferência futura; experimento toy exportou `.pt` |

## 2. Arquitetura local efetivamente utilizada

```text
Host Windows (i7-13620H, ~24 GB RAM, RTX 3050 6 GB)
├── Docker Desktop (~11,5 GiB ao engine) — imagem ainda em C: (Opção A; C: ~92 GB livres)
│   ├── CVAT Community (porta 8082)  XOR  ClearML Server (8083/8008/8081)
│   │     → execução SEQUENCIAL recomendada (RAM insuficiente para ambos estáveis)
│   └── Volumes / binds em D:\tempogo-mlops\{cvat,clearml\data,...}
├── ClearML Agent host: tempogo-s1b-host → fila `default`
├── Venv treino: D:\tempogo-mlops\.venv-train  (não altera S1 vision-spike)
└── Dados: D:\tempogo-mlops\{datasets,models,manifests,backups,evidence,config}
```

Núcleo TempoGo (`apps/api`, `apps/web`, migrations, Wiclax, cronometragem) **não** modificado.  
Sem integração de modelos à produção.

## 3. URLs locais de acesso

| Serviço | URL | Bind |
|---|---|---|
| CVAT | http://127.0.0.1:8082 | localhost |
| ClearML Web | http://127.0.0.1:8083 | localhost |
| ClearML API | http://127.0.0.1:8008 | localhost |
| ClearML Files | http://127.0.0.1:8081 | localhost |

Credenciais CVAT: `D:\tempogo-mlops\cvat\admin.credentials.txt` (não versionar).  
Credenciais ClearML SDK: `D:\tempogo-mlops\config\clearml.conf` (não versionar).

## 4. Serviços e containers

**ClearML** (`D:\tempogo-mlops\clearml\docker-compose.yml`):  
`clearml-webserver`, `clearml-apiserver`, `clearml-fileserver`, `clearml-elastic`, `clearml-mongo`, `clearml-redis`.

**CVAT** (`D:\tempogo-mlops\cvat\cvat` + override Traefik):  
`traefik`, `cvat_server`, `cvat_ui`, workers, `cvat_db`, redis, clickhouse, grafana, opa, vector.

Operação típica: `docker compose stop` em um stack antes de `up -d` no outro.

## 5. Utilização de CPU, GPU, RAM e disco

| Recurso | Observação na validação |
|---|---|
| RAM host | ~24 GB; com ClearML ou CVAT, livre frequentemente 1–4 GB |
| Docker mem limit | ~11,5 GiB |
| CVAT (só) | dezenas de containers; soma tipicamente vários GB (server/workers ~200–370 MiB cada) |
| ClearML | ES ~1 GiB; demais leves |
| GPU | disponível no host (driver OK); treino S1b toy rodou em **CPU** no venv |
| Disco C: | ~92 GB livres (após limpeza prévia) |
| Disco D: | ~54 GB livres; datasets/modelos/backups em D: |

## 6. Evidências do fluxo visual

### 6.1 CVAT

| Passo | Evidência |
|---|---|
| UI acessível | http://127.0.0.1:8082 — login `tempogo_s1b` |
| Projeto + label `bib` / attr `number` | projeto id=1 `TempoGo S1b Bib Synthetic` |
| Import imagens | task `#2 bib_synth_batch2` — 8 frames sintéticos |
| Anotação caixas | `evidence/s1b/cvat_annotation_editor.png` |
| Lista de tasks | `evidence/s1b/cvat_tasks_list.png` |
| Correção + zeros à esquerda | attr `number=0142` após patch; persistiu no restart |
| Export COCO 1.0 | `D:\tempogo-mlops\datasets\cvat_export\` |
| Validação automática | `validate_cvat_export.txt` / `validate_cvat_export_corrected.txt` → `ok` |
| Guia de anotação | `experiments/mlops-s1b/docs/guia-anotacao-peito.md` |

### 6.2 ClearML

| Passo | Evidência |
|---|---|
| UI / welcome | `clearml_welcome.png` |
| Workspace + credenciais API | `clearml_workspace_credentials.png` |
| Treino local instrumentado | task `fc598e540a864f3199a0b68a5fd44977` (completed) |
| Agent operacional | worker `tempogo-s1b-host` na fila `default` |
| Treino pela fila (UI/API enqueue) | task `ddadecf1b25e4c1d99a3cfcb848c001f` **completed** (`agent_local_task_poll.txt`) |
| Workers UI | `clearml_workers_running.png` / `clearml_workers_util.png` |
| Métricas + artefato + manifesto | `D:\tempogo-mlops\manifests\bib_detector_synthetic_toy.manifest.json` |
| Modelo | `D:\tempogo-mlops\models\bib_detector_synthetic_toy.pt` |

**Nota:** clone a partir do Git remoto falhou (script S1b ainda não está no remoto). Jobs remotos devem usar **caminho local** do script até o commit/push do `experiments/mlops-s1b`.

### 6.3 Reinício e backup

| Item | Evidência |
|---|---|
| CVAT stop/up sem perda | `cvat_restart_persist.json` — size=8, shapes=8, number=`0142` |
| Backup | `D:\tempogo-mlops\backups\backup-20261117-114546` + `scripts/backup_volumes.ps1` |
| Procedimento | `experiments/mlops-s1b/docs/backup-restauracao.md` |

## 7. Limitações encontradas

1. **RAM** — CVAT + ClearML simultâneos instáveis; operação **sequencial** obrigatória neste hardware.
2. **Porta 8080** ocupada — CVAT em 8082, ClearML web em 8083.
3. **Traefik Docker provider** no Desktop falhou — rotas estáticas no override CVAT.
4. **ClearML Agent** + Git remoto: entrypoint do monorepo remoto ainda sem `experiments/mlops-s1b` → usar script local no enqueue.
5. **Torch CUDA** no venv train: build CPU; GPU fica para etapa posterior (wheel CUDA).
6. **SSPL** ClearML Server — apenas privado/interno; não expor.
7. Dataset/treino sintético **não** valida IA com corredores reais (S1 pendente).
8. Experimento toy **não** exporta ONNX (rede mínima `.pt`); ONNX entra no detector real pós-S1.

## 8. Backup e restauração

Ver `experiments/mlops-s1b/docs/backup-restauracao.md`.

Resumo:

```powershell
# Backup binds D:
.\experiments\mlops-s1b\scripts\backup_volumes.ps1

# Parar stacks
.\experiments\mlops-s1b\scripts\stop_all.ps1
```

Restauração: parar compose → restaurar pastas em `D:\tempogo-mlops\` → `docker compose up -d` do stack desejado.

## 9. Próximos passos (Super Admin)

1. Links no Super Admin para CVAT/ClearML (localhost / VPN).
2. Catálogo de modelos + manifesto + aprovação MFA (S6a, doc 59) — **sem** publicar no worker de produção nesta S1b.
3. Commit/push de `experiments/mlops-s1b` para o Agent clonar do remoto.
4. Wheel PyTorch CUDA no `.venv-train` quando houver treino real de detector.
5. Concluir S1 com vídeo real autorizado + métricas antes de qualquer promoção de modelo.

## Checklist de aceite S1b

- [x] CVAT acessível visualmente
- [x] Imagens importadas e anotadas
- [x] Dataset exportado e validado
- [x] ClearML acessível visualmente
- [x] Agent operacional
- [x] Treinamento iniciado pela interface/fila
- [x] Métricas e artefatos registrados
- [x] Modelo exportado (`.pt` do experimento toy)
- [x] Serviços reiniciáveis sem perda de dados
- [x] Documentação de manutenção/backup disponível

**Fora de escopo (cumprido como restrição):** sem alteração de `apps/*`, Wiclax, produção ou treino automático a partir de correções de passagem.
