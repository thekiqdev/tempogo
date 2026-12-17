# Playbook — Etapa C (ligação sem terminal)

Data início: 2026-11-30.  
Roadmap: [plano-etapas-pos-sombra-e2e.md](plano-etapas-pos-sombra-e2e.md).  
Regra: cada sprint fecha com resumo + checklist + próxima etapa.

---

## Ordem

| Sprint | Nome | Estado |
|---|---|---|
| **C1** | Upload / caminho → job no TempoGo | em curso |
| **C2** | Gradio → evento | a seguir (opcional) |
| **C3** | Reenvio JSONL pela UI | a seguir |

---

## Sprint C1 — Enviar vídeo na Visão

**Meta:** operador inicia sombra a partir do painel (caminho local ou upload), sem PowerShell.

### Escopo

| ID | Tarefa |
|---|---|
| C1.1 | UI: caminho / ficheiro + checkpoint + máx. frames |
| C1.2 | API cria job → `shadow_publish` em fundo → candidatos na Visão |
| C1.3 | Lista de jobs + polling de estado / erro / log |

### Artefactos

- `apps/api/src/vision-shadow-jobs.ts`  
- rotas jobs em `apps/api/src/vision-shadow.ts`  
- UI em `apps/web/src/vision-shadow-panel.tsx`  
- Relatório: [relatorio-sprint-c1-enviar-video-visao.md](relatorio-sprint-c1-enviar-video-visao.md)  

### Pré-requisitos

- Sombra ligada no evento  
- Modelo aprovado no Super Admin  
- Python/venv acessível (`VISION_PYTHON_EXE` / defaults locais)  

### Lista de testes (gate)

Ver relatório C1 (T1–T10).

### Próxima etapa após C1

**C2** (Gradio) ou **C3** (reenvio JSONL) — ou fecho da Etapa C se C1 bastar para o ensaio.
