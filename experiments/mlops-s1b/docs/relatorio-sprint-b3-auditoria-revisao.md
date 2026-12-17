# Sprint B3 — Auditoria leve da revisão

Data: 2026-11-30.  
Playbook: [playbook-etapa-b-sprints.md](playbook-etapa-b-sprints.md).  
Estado: **seguido para Etapa C / C1** (operador pediu próxima etapa em 2026-11-30).

---

## Resumo

### O que entrou
- Secção **Auditoria da revisão** na aba Visão
- Contagens: Sugeridos / Aceites / **Corrigidos** / Rejeitados
- Última revisão (data/hora)
- Export **CSV** e **JSONL** (revistos ou todos)
- API: campo `review` no GET candidates + rota `.../candidates/export`

### O que ficou de fora
- Upload / Gradio (Etapa C)
- Promoção a `observations` / Wiclax (Etapa E)
- Live (Etapa F)

### Código
- `apps/api/src/vision-shadow.ts`
- `apps/web/src/vision-shadow-panel.tsx`

---

## Testes (gate para fechar Etapa B → C)

| # | Teste | OK? |
|---|---|---|
| T1 | Secção Auditoria visível com 4 contagens + última revisão | [ ] |
| T2 | Após **Certo**, Aceites sobe (Corrigidos não) | [ ] |
| T3 | Após **Corrigir**, Corrigidos sobe | [ ] |
| T4 | Após **Errado**, Rejeitados sobe | [ ] |
| T5 | Export CSV (revistos) descarrega ficheiro com linhas | [ ] |
| T6 | Export JSONL (revistos) descarrega ficheiro | [ ] |
| T7 | Export CSV (todos) inclui sugeridos se existirem | [ ] |
| T8 | Actualizar refresca contagens | [ ] |
| T9 | B1 (Agrupado) e B2 (painel worker) ainda OK | [ ] |
| T10 | Export / revisão **não** criam observations nem Wiclax | [ ] |

Notas do operador:

```
(preencher após o ensaio)
```

---

## Próxima etapa

**Etapa C — Ligação sem terminal**  
Decisão a tomar no fecho do gate:

- **C1** — Upload / “Enviar para este evento” no TempoGo  
- **C2** — Gradio com publish para o evento  

Recomendação: **C1** primeiro (tudo no painel); C2 em paralelo se quiseres manter o demo.

Só começar C depois de T1–T10.

---

## Como validar agora

1. Recarregar → evento → aba **Visão**  
2. Ver bloco **Auditoria da revisão**  
3. Fazer 1 Certo, 1 Errado, 1 Corrigir e ver contagens  
4. Exportar CSV/JSONL  
5. Preencher T1–T10 e indicar preferência C1 vs C2  
