# Playbook — Etapa B (UX revisão e operação)

Data início: 2026-11-27.  
Roadmap: [plano-etapas-pos-sombra-e2e.md](plano-etapas-pos-sombra-e2e.md).  
Regra de trabalho: **cada sprint** fecha com (1) resumo, (2) checklist de testes passada, (3) descrição da próxima etapa — **antes** de avançar.

---

## Como fechar um sprint

1. Implementar o escopo do sprint  
2. Preencher o **relatório** do sprint (`relatorio-sprint-B*.md`)  
3. Correr a **lista de testes** e marcar `[x]` só o que foi verificado  
4. Só então iniciar o sprint seguinte  

Modelo de fecho (obrigatório no relatório):

```markdown
## Resumo
- O que entrou
- O que ficou de fora

## Testes
- checklist preenchida

## Próxima etapa
- Sprint seguinte + 1 frase do porquê
```

---

## Ordem dos sprints (Etapa B)

| Sprint | Nome | Estado |
|---|---|---|
| **B1** | Agregação na Visão | seguido |
| **B2** | Painel do worker | seguido |
| **B3** | Auditoria leve | em curso |

---

## Sprint B1 — Agregação na Visão

**Meta:** 1 linha por grupo (`checkpoint` + `track` + `bib`) com revisão em lote; detalhe frame-a-frame opcional.

### Escopo

| ID | Tarefa |
|---|---|
| B1.1 | Vista **Agrupado** (default) |
| B1.2 | Colunas: bib, N frames, conf min/méd/máx, intervalo tempo, track, checkpoint, estado |
| B1.3 | Certo / Errado / Corrigir no **grupo** (aplica a todos os `suggested` do grupo) |
| B1.4 | Toggle **Detalhe** (lista antiga frame a frame) |
| B1.5 | Relatório + checklist |

### Fora de escopo (B1)

- Novo endpoint de review em lote (UI faz N POSTs)  
- Mudança no worker / dedupe no publish  
- Upload / Gradio (Etapa C)  
- Live  

### Artefactos

- UI: `apps/web/src/vision-shadow-panel.tsx`  
- Relatório: [relatorio-sprint-b1-agregacao-visao.md](relatorio-sprint-b1-agregacao-visao.md)  

### Lista de testes (gate para B2)

| # | Teste | Como | OK? |
|---|---|---|---|
| T1 | Vista Agrupado mostra menos linhas que Detalhe com os mesmos dados | Mesmo evento, alternar toggle | [ ] |
| T2 | Grupo com mesmo bib/track tem N > 1 quando há frames repetidos | Evento do e2e sombra | [ ] |
| T3 | Conf e intervalo de tempo fazem sentido (min ≤ méd ≤ máx; t início ≤ fim) | Inspecionar 2–3 grupos | [ ] |
| T4 | **Certo** num grupo marca todos os sugeridos do grupo como Aceite | Agrupado → Certo → filtro Aceites | [ ] |
| T5 | **Errado** num grupo marca todos como Rejeitado | Idem | [ ] |
| T6 | **Corrigir** propaga o novo bib a todos do grupo | Corrigir → Aceites com bib novo | [ ] |
| T7 | Vista Detalhe ainda permite Certo/Errado numa linha só | Toggle Detalhe | [ ] |
| T8 | Filtro Sugeridos / Aceites / Rejeitados continua a funcionar | Trocar filtro nas duas vistas | [ ] |
| T9 | Actualizar refresca grupos | Actualizar após review | [ ] |
| T10 | Sombra / token / comando PowerShell intactos | Secção Ligação do worker | [ ] |
| T11 | Nenhum candidato vira `observation` / Wiclax | Só revisão sombra | [ ] |

**Gate:** T1–T11 marcados (ou N/A justificado). Só então **B2**.

### Próxima etapa após B1

**Sprint B2 — Painel do worker:** último publish, erros, reforço `API_BASE=:3001`, para o operador não depender só do terminal.

---

## Sprint B2 — Painel do worker

**Meta:** feedback de ligação sem abrir o PowerShell.

### Escopo

| ID | Tarefa |
|---|---|
| B2.1 | Resumo inbox: total + último recebimento (hora / vídeo / modelo) |
| B2.2 | Estado da ligação (sombra + token) + contagem de tokens activos |
| B2.3 | Comando / label com `API_BASE` em `:3001` |

### Artefactos

- API: `inbox` em GET candidates — `apps/api/src/vision-shadow.ts`  
- UI: secção Ligação do worker — `apps/web/src/vision-shadow-panel.tsx`  
- Relatório: [relatorio-sprint-b2-painel-worker.md](relatorio-sprint-b2-painel-worker.md)  

### Lista de testes (gate para B3)

| # | Teste | Como | OK? |
|---|---|---|---|
| T1 | Comando PowerShell contém `TEMPOGO_API_BASE` com `:3001` | Copiar / ler bloco | [ ] |
| T2 | Label mostra `API worker: http://127.0.0.1:3001` | Secção Ligação | [ ] |
| T3 | Tokens activos reflectem a tabela (criar/revogar) | Criar ou revogar e Actualizar | [ ] |
| T4 | Estado “Pronta” só com sombra ligada **e** token activo | Ligar/desligar sombra | [ ] |
| T5 | Candidatos no evento mostra total e sug/ok/rej | Evento com dados do e2e | [ ] |
| T6 | Último recebimento mostra data/hora (e vídeo se houver) | Evento com candidatos | [ ] |
| T7 | Sem candidatos → “Ainda nenhum” | Evento novo ou filtrar mentalmente | [ ] |
| T8 | Actualizar refresca o resumo inbox | Actualizar após publish | [ ] |
| T9 | Vista Agrupado / Detalhe (B1) continua OK | Smoke rápido | [ ] |

**Gate:** T1–T9 `[x]` → **B3**.

### Próxima etapa após B2

**Sprint B3 — Auditoria leve:** contagens de revisão no painel e export opcional das decisões.

---

## Sprint B3 — Auditoria leve

**Meta:** ver no painel Aceite / Rejeitado / Corrigido e exportar decisões.

### Escopo

| ID | Tarefa |
|---|---|
| B3.1 | Contagens Sugeridos / Aceites / Corrigidos / Rejeitados + última revisão |
| B3.2 | Export CSV e JSONL (revistos ou todos) |

### Artefactos

- Relatório: [relatorio-sprint-b3-auditoria-revisao.md](relatorio-sprint-b3-auditoria-revisao.md)  

### Lista de testes (gate para Etapa C)

Ver T1–T10 no relatório B3.

**Gate:** T1–T10 `[x]` + escolha **C1** ou **C2**.

### Próxima etapa após B3

**Etapa C** — ligação sem PowerShell (C1 upload TempoGo ou C2 Gradio).

---

## Saída da Etapa B

Revisão humana sustentável → liberar **Etapa C** (ligação sem terminal).
