# Playbook — Etapa F (Live / câmara)

Data início: 2026-11-30.  
Roadmap: [plano-etapas-pos-sombra-e2e.md](plano-etapas-pos-sombra-e2e.md).  
Arquitectura: [arquitectura-etapa-f-live.md](arquitectura-etapa-f-live.md).

Regra: cada sprint fecha com resumo + testes + próxima etapa.  
**F2/F3 exigem go explícito** após F1.

---

## Ordem

| Sprint | Nome | Estado |
|---|---|---|
| **F1** | Desenho live + câmara como acesso | **fechado** |
| **F2** | Protótipo live sombra | **fechado** (código) |
| **F3** | Piloto live | **fechado** — GO sombra / NO-GO oficial |

---

## Sprint F1 — Desenho

**Meta:** arquitectura e riscos; **câmara = acesso** no checkpoint (`access_kind`).

### Escopo

| ID | Tarefa |
|---|---|
| F1.1 | Doc MediaMTX / telemóvel / RTSP |
| F1.2 | Riscos + regra 1º horário (alvo) |
| F1.3 | `access_kind` + UI em Acessos; remover UX `capture_mode` |

### Artefactos

- [arquitectura-etapa-f-live.md](arquitectura-etapa-f-live.md)  
- Migrations `027` (deprecated) + `028_checkpoint_access_kind.sql`  
- [relatorio-sprint-f1-realinhamento-acesso.md](relatorio-sprint-f1-realinhamento-acesso.md)  

### Gate para F2

Arquitectura lida; riscos aceites; pelo menos um acesso `vision_camera` de ensaio; **go escrito** para stream.

---

## Sprint F2 — Protótipo

**Meta:** stream → mesmos candidatos sombra; amarrado a acesso câmara; kill switch.

| ID | Tarefa | Estado |
|---|---|---|
| F2.1 | Worker `shadow_live` | feito |
| F2.2 | Kill switch + `access_id` vision_camera | feito |

Artefactos: [runbook-sprint-f2-live-sombra.md](runbook-sprint-f2-live-sombra.md), [relatorio-sprint-f2-live-sombra.md](relatorio-sprint-f2-live-sombra.md).

---

## Sprint F3 — Piloto

**Meta:** ensaio controlado + decisão go/no-go escrita.

| ID | Tarefa | Estado |
|---|---|---|
| F3.1 | Ensaio `pilot_live_f3.py` (dry-run) | feito — 16 frames / 30 candidatos |
| F3.2 | Decisão | **GO** live sombra controlada; **NO-GO** oficial |

Artefacto: [relatorio-sprint-f3-piloto-live.md](relatorio-sprint-f3-piloto-live.md).

### Depois de F

| Destino | Quando |
|---|---|
| **G** homologação | Partilhar ensaio / servidor |
| RTSP real + `--publish` | Quando houver câmara na LAN |
| Fusão 1º horário | Só com go pós-oficial |
