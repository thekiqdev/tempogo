# Sprint B2 — Painel do worker

Data: 2026-11-27.  
Playbook: [playbook-etapa-b-sprints.md](playbook-etapa-b-sprints.md).  
Estado: **seguido para B3** (operador pediu próxima etapa em 2026-11-30).

---

## Resumo

### O que entrou
- Painel **Estado da ligação** (sombra + token → “Pronta” / avisos)
- Contagem de **tokens activos**
- **Candidatos no evento** (total + sugestão / aceite / rejeitado)
- **Último recebimento** (data/hora, vídeo, modelo) via `inbox` na API
- Reforço visual: API worker em `:3001`

### O que ficou de fora
- Histórico de publishes / erros HTTP do worker em tempo real (sem canal do processo Python)
- Upload / Gradio (Etapa C)
- Export de decisões (B3)

### Código
- `apps/api/src/vision-shadow.ts` — campo `inbox` no GET candidates  
- `apps/web/src/vision-shadow-panel.tsx` — resumo na Ligação do worker  

---

## Testes (gate para B3)

| # | Teste | OK? |
|---|---|---|
| T1 | Comando PowerShell com `:3001` | [ ] |
| T2 | Label “API worker” com `:3001` | [ ] |
| T3 | Tokens activos = linhas activas na tabela | [ ] |
| T4 | Estado “Pronta” só com sombra + token | [ ] |
| T5 | Totais de candidatos coerentes | [ ] |
| T6 | Último recebimento preenchido se já houve publish | [ ] |
| T7 | Sem dados → “Ainda nenhum” | [ ] |
| T8 | Actualizar refresca o resumo | [ ] |
| T9 | B1 (Agrupado/Detalhe) ainda funciona | [ ] |

Notas do operador:

```
(preencher após o ensaio)
```

---

## Próxima etapa

**Sprint B3 — Auditoria leve**  
Objectivo: ver no painel o resultado da revisão humana (contagens / export opcional) e fechar a Etapa B antes da Etapa C (upload/Gradio).  
Só começar depois do gate T1–T9.

---

## Como validar agora

1. Recarregar → evento → aba **Visão**  
2. Ver o bloco de estado acima de “Criar token”  
3. Confirmar comando `:3001`  
4. Preencher T1–T9 e avisar para abrir B3  
