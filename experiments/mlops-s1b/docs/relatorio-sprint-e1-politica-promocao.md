# Sprint E1 — Política de promoção

Data: 2026-11-30.  
Playbook: [playbook-etapa-e-sprints.md](playbook-etapa-e-sprints.md).  
Política: [politica-promocao-visao-sombra.md](politica-promocao-visao-sombra.md).  
Estado: **fechado — avançou E2**.

---

## Resumo

### O que entrou
- Política escrita: aceite humano obrigatório; estados; 1 promoção por `(checkpoint, bib)`
- Gate explícito: `accepted` ≠ `observations` ≠ Wiclax
- Antecipação F (modo humano/câmara no checkpoint) **só como nota** — sem schema
- Playbook Etapa E (E1 + E2 previsto)

### O que ficou de fora
- Código / UI “Promover rascunho” (E2)
- Alterações a `observations.source`
- Live / câmara (F)

### Contexto de entrada
- D1 fechado com **saltar D2/D3**: ensaio local com bibs correctos; sem padrão de erro a justificar retreino ([relatorio-sprint-d1](relatorio-sprint-d1-diagnostico-revisoes.md)).

---

## Decisões E1 (resumo)

| Tema | Decisão |
|---|---|
| Aceite humano | Obrigatório para promover |
| Auto por confiança | Proibido |
| Unidade de promoção | 1× `(event, checkpoint, bib efectivo)` |
| `accepted` cria observation? | Não |
| Próximo sprint | E2 com feature flag |

---

## Testes (gate)

| # | Teste | OK? |
|---|---|---|
| T1 | Política lida (secções 1–5) | [ ] |
| T2 | Q1–Q5 da política respondidas correctamente | [ ] |
| T3 | Confirmado: nenhum código E2 neste sprint | [ ] |
| T4 | Decisão: **avançar E2** / adiar E2 / voltar a D | [ ] |

Notas:

```
(preencher)
Decisão: avançar E2 / adiar / outro
```

---

## Próxima etapa

**E2 — Promover rascunho** (flag + acção + audit + testes “Wiclax não recebe”).

Se preferires só documentar e não implementar promoção ainda: marcar T4 = adiar E2 e manter sombra só com revisão até go para F ou G.
