# Sprint B1 — Agregação na Visão

Data: 2026-11-27.  
Playbook: [playbook-etapa-b-sprints.md](playbook-etapa-b-sprints.md).  
Estado: **seguido para B2** (operador pediu próxima etapa em 2026-11-27). Checklist B1 pode completar-se em paralelo se ainda houver itens em aberto.

---

## Resumo

### O que entrou
- Vista **Agrupado** (default): 1 linha por `checkpoint + track + bib`
- Colunas: N frames, intervalo de tempo, conf mín/méd/máx
- **Certo / Errado / Corrigir** no grupo (aplica a todos os `suggested` do grupo)
- Toggle **Detalhe** (lista frame a frame, comportamento anterior)
- Contagem de grupos vs frames no selector de vista

### O que ficou de fora
- Endpoint de review em lote (UI faz N POSTs — suficiente para B1)
- Dedupe no worker / publish
- Painel de último publish (B2)
- Upload / Gradio (Etapa C)

### Código
- `apps/web/src/vision-shadow-panel.tsx`

---

## Testes (gate para B2)

Marcar após verificar no evento com candidatos do e2e:

| # | Teste | OK? |
|---|---|---|
| T1 | Agrupado mostra **menos** linhas que Detalhe nos mesmos dados | [ ] |
| T2 | Pelo menos um grupo com **N > 1** (mesmo bib repetido) | [ ] |
| T3 | Conf: mín ≤ méd ≤ máx; tempo início ≤ fim | [ ] |
| T4 | **Certo (N)** no grupo → todos passam a Aceite | [ ] |
| T5 | **Errado** no grupo → todos Rejeitado | [ ] |
| T6 | **Corrigir** propaga bib novo ao grupo | [ ] |
| T7 | Vista Detalhe ainda revisa **uma** linha | [ ] |
| T8 | Filtros Sugeridos / Aceites / Rejeitados OK nas duas vistas | [ ] |
| T9 | **Actualizar** refresca a lista | [ ] |
| T10 | Secção token / sombra / comando intacta | [ ] |
| T11 | Nada foi para observations / Wiclax | [ ] |

**Gate B2:** todos T1–T11 `[x]` (ou N/A justificado abaixo).

Notas do operador:

```
(preencher após o ensaio)
```

---

## Próxima etapa

**Sprint B2 — Painel do worker**  
Objectivo: o operador ver feedback de ligação (comando `:3001`, tokens, indicação de candidatos/último estado) sem depender só do terminal.  
Só começar depois do gate T1–T11.

---

## Como validar agora

1. Recarregar a app → evento → aba **Visão**  
2. Confirmar vista **Agrupado** por omissão  
3. Alternar para **Detalhe** e comparar contagens  
4. Num grupo com N>1: Certo / Errado / Corrigir  
5. Preencher a tabela de testes acima e avisar para abrir B2  
