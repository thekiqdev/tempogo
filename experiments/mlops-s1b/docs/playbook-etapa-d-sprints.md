# Playbook — Etapa D (qualidade do modelo)

Data início: 2026-11-30.  
Roadmap: [plano-etapas-pos-sombra-e2e.md](plano-etapas-pos-sombra-e2e.md).  
Taxonomia: [taxonomia-erros-visao-sombra.md](taxonomia-erros-visao-sombra.md).

Regra: cada sprint fecha com resumo + testes + próxima etapa.

---

## Ordem

| Sprint | Nome | Estado |
|---|---|---|
| **D1** | Diagnóstico a partir das revisões | **fechado** (saltar D2/D3) |
| **D2** | Dados / retreino (só se D1 pedir) | **adiado** — sem padrão de erro |
| **D3** | Re-medida S1 + decisão de modelo | **adiado** |

---

## Sprint D1 — Diagnóstico

**Meta:** saber *quais* erros importam (taxonomia + top falhas) antes de gastar treino.

### Escopo

| ID | Tarefa |
|---|---|
| D1.1 | Taxonomia escrita |
| D1.2 | Script `diagnose_vision_reviews.py` sobre export Visão |
| D1.3 | Relatório com achados + prioridade (dados vs código vs UX) |

### Artefactos

- Script: `experiments/mlops-s1b/scripts/diagnose_vision_reviews.py`  
- Relatório: [relatorio-sprint-d1-diagnostico-revisoes.md](relatorio-sprint-d1-diagnostico-revisoes.md)  
- Saídas: `D:\tempogo-mlops\evidence\diagnostics\`  

### Como correr

1. Visão → **Export CSV (todos)** ou (revistos)  
2. Etiquetar rejeitados com coluna `error_code` (opcional mas recomendado)  
3. 

```powershell
D:\tempogo-vision-spike\.venv\Scripts\python.exe `
  C:\CURSOR\cronocheckpoint\experiments\mlops-s1b\scripts\diagnose_vision_reviews.py `
  --input "D:\caminho\export.csv"
```

### Gate para D2

Ver testes no relatório D1. **D2 só se** houver padrão claro (OCR / falsos bibs) que dados novos corrijam.

### Próxima etapa após D1

**Decisão 2026-11-30:** ensaio com bibs correctos → **saltar D2/D3** → [Etapa E](playbook-etapa-e-sprints.md).

- Se top falha = OCR/dados → **D2** (reabrir só com evidência nova)  
- Se top falha = UX/duplicados → B1; ir a **E**  
- Se amostra sem rejeições + operador confirma qualidade → **E** (caminho tomado) 
