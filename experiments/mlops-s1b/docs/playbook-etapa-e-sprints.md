# Playbook — Etapa E (regras de promoção)

Data início: 2026-11-30.  
Roadmap: [plano-etapas-pos-sombra-e2e.md](plano-etapas-pos-sombra-e2e.md).  
Política: [politica-promocao-visao-sombra.md](politica-promocao-visao-sombra.md).

Regra: cada sprint fecha com resumo + testes + próxima etapa.

---

## Ordem

| Sprint | Nome | Estado |
|---|---|---|
| **E1** | Política de promoção | **fechado** |
| **E2** | Promover rascunho (feature flag) | **código pronto** (gate de testes) |

---

## Sprint E1 — Política

**Meta:** regras escritas sem ambiguidade; zero código de promoção ainda.

### Escopo

| ID | Tarefa |
|---|---|
| E1.1 | Aceite humano obrigatório; unidade 1×(checkpoint, bib) |
| E1.2 | Estados `suggested` → `accepted` / `rejected` (+ caminho E2) |
| E1.3 | Gate: ainda ≠ `observations` / Wiclax |

### Artefactos

- [politica-promocao-visao-sombra.md](politica-promocao-visao-sombra.md)  
- [relatorio-sprint-e1-politica-promocao.md](relatorio-sprint-e1-politica-promocao.md)  

### Gate para E2

Política lida; Q1–Q5 do doc com resposta correcta; decisão de arrancar E2 (código + flag).

---

## Sprint E2 — Promover rascunho (flag)

**Meta:** acção explícita “criar observação rascunho” só com flag + `accepted`.

### Escopo

| ID | Tarefa | Estado |
|---|---|---|
| E2.1 | Flag + API + UI | feito |
| E2.2 | Wiclax só `manual`; testes integração | feito (código) |
| E2.3 | Audit `vision.shadow.candidate.promoted` | feito |

### Artefactos

- Migration `026_vision_promote_draft.sql`  
- Relatório: [relatorio-sprint-e2-promover-rascunho.md](relatorio-sprint-e2-promover-rascunho.md)  

### Fora de E2

- Envio Wiclax  
- Live / RTSP  
- Auto-promoção  

---

## Depois de E

| Destino | Quando |
|---|---|
| **F1** desenho live + modo checkpoint humano/câmara | Só com **go explícito** |
| **G** homologação | Quando for partilhar ensaio / servidor |
| Reabrir **D2** | Se novos vídeos mostrarem padrão de erro OCR/detector |
