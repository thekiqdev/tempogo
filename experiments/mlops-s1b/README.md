# S1b — Ambiente visual MLOps (CVAT + ClearML)

Isolado do núcleo TempoGo (`apps/api`, `apps/web`, migrations, Wiclax).  
Relatório: [doc/60-relatorio-s1b-mlops-visual.md](../../doc/60-relatorio-s1b-mlops-visual.md).

Workspace: `D:\tempogo-mlops\` · Spike S1 (inalterado): `D:\tempogo-vision-spike\`

## URLs

| Serviço | URL |
|---|---|
| CVAT | http://127.0.0.1:8082 |
| ClearML Web | http://127.0.0.1:8083 |
| ClearML API | http://127.0.0.1:8008 |
| ClearML Files | http://127.0.0.1:8081 |

**RAM:** subir CVAT **ou** ClearML — não os dois ao mesmo tempo neste host.

## Operação rápida

```powershell
# CVAT
Set-Location D:\tempogo-mlops\cvat\cvat
docker compose -f docker-compose.yml -f docker-compose.override.yml up -d

# ClearML (parar CVAT antes)
.\experiments\mlops-s1b\scripts\stop_all.ps1
Set-Location D:\tempogo-mlops\clearml
docker compose up -d

# Agent (venv)
$env:CLEARML_CONFIG_FILE = 'D:\tempogo-mlops\config\clearml.conf'
D:\tempogo-mlops\.venv-train\Scripts\clearml-agent.exe daemon --queue default

# Enfileirar treino sintético com script local
D:\tempogo-mlops\.venv-train\Scripts\python.exe experiments\mlops-s1b\scripts\enqueue_local_train.py
```

## Documentos

- **[Plano ATIVO — Detector → Painel → TempoGo](docs/plano-detector-painel-tempogo.md)** (prioridade)
- [Relatório estado P2 (25/11/2026)](docs/relatorio-estado-p2-2026-11-25.md)
- [Demo visual local — FECHADA (MVP)](docs/plano-demo-visual-local.md)
- [Guia de anotação](docs/guia-anotacao-peito.md)
- [Coleta de vídeo real](docs/coleta-video-real.md)
- [Procedimento CVAT vídeo real](docs/procedimento-cvat-video-real.md)
- [Treino pela UI ClearML](docs/treino-pela-ui-clearml.md)
- [Backup e restauração](docs/backup-restauracao.md)
- [Licenças](docs/licencas.md)
- [Fluxo CVAT → ClearML](docs/fluxo-cvat-clearml.md)
- Relatório validação real: [doc/61-relatorio-validacao-real-peito.md](../../doc/61-relatorio-validacao-real-peito.md)
