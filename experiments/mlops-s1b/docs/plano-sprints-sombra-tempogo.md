# Plano por sprints — Sombra TempoGo (marcação de números)

Data: 2026-11-26.  
Estado: **APROVADO — Sprint 5 (piloto) concluído** (2026-11-26). Decisão: **continuar sombra**.  
Go: **operacional** — [relatorio-sprint0-go-operacional-2026-11-26.md](relatorio-sprint0-go-operacional-2026-11-26.md).  
S5: [relatorio-sprint5-piloto-sombra-2026-11-26.md](relatorio-sprint5-piloto-sombra-2026-11-26.md).  
E2E API+UI local: **validado** (2026-11-27) — candidatos + revisão na Visão.  
**Próximo roadmap (etapas B–G):** [plano-etapas-pos-sombra-e2e.md](plano-etapas-pos-sombra-e2e.md).  
Contexto: leitura no painel (detector + OCR + tracker + **lock**) considerada boa pelo operador; S1 métrico ainda em **Revisar** (exact-match 0,675).  

Documentos base:
- [plano-fecho-s1-sombra-tempogo.md](plano-fecho-s1-sombra-tempogo.md)
- [contrato-worker-sombra-p4.md](contrato-worker-sombra-p4.md)
- [relatorio-fecho-s1-2026-11-26.md](relatorio-fecho-s1-2026-11-26.md)
- [doc/57](../../../doc/57-auditoria-visao-computacional.md) · [doc/59](../../../doc/59-mlops-visual-cvat-clearml.md)

---

## 1. Objectivo desta fase

Permitir **testes de marcação de números** no domínio TempoGo, com vídeos **gravados**, em **modo sombra**:

- Visão gera **candidatos** `{bib, t_ms, conf, box, track_id, model_version}`
- Humano **revisa** (certo/errado)
- **Não** substitui captura manual  
- **Não** envia nada ao Wiclax  
- Gradio continua só como ensaio local  

Live / câmara telemóvel / RTSP = **fora** (sprint futuro / S8).

---

## 2. Princípios (não negociáveis sem novo OK)

| Regra | Motivo |
|---|---|
| Worker **fora** da imagem Node do monólito | doc 57 — API sem GPU; rollback = parar worker |
| Worker **não** escreve Postgres de negócio directamente | POST autenticado na API (ou ficheiros até T1) |
| Candidatos ≠ `observations` | Sombra até promoção explícita |
| Manifesto + hash obrigatórios | P5 / publicação |
| Vídeos gravados = regressão contínua | Pasta `evidence\s1-real\regression-videos\` |
| Sem Ultralytics/AGPL sem aprovação | licenças |

---

## 3. Mapa dos sprints

```
Sprint 0  Go operacional / re-medida (curto)
    ↓ aprovação para construir
Sprint 1  Contrato + ingestão de candidatos (API teste)
Sprint 2  Worker sombra no domínio TempoGo
Sprint 3  UI de revisão de marcações
Sprint 4  P5 — Super Admin catálogo / aprovar modelo
Sprint 5  Piloto sombra com vídeos gravados
    ↓ (mais tarde)
Sprint L  Live / RTSP / MediaMTX  — NÃO neste plano
```

| Sprint | Nome | Duração guião* | Depende de |
|---|---|---|---|
| **0** | Gate + baseline | 0,5–1 dia | — |
| **1** | Contrato API candidatos | 2–4 dias | Aprovação deste plano + S0 |
| **2** | Worker sombra | 3–5 dias | S1 |
| **3** | UI revisão | 3–5 dias | S1 (ideal S2) |
| **4** | P5 Super Admin modelos | 3–5 dias | S1–S2 |
| **5** | Piloto | 2–3 dias | S2–S4 |

\*Estimativa de calendário de ensaio, não compromisso de entrega comercial.

---

## 4. Sprint 0 — Gate e baseline

**Meta:** decidir se avançamos com **Go operacional** (leitura OK no painel) e deixar métrica registada.

### Trabalho
| ID | Tarefa | Critério de pronto |
|---|---|---|
| S0.1 | Re-correr `eval_s1_at_crossings.py` (com lock actual) | `metrics_light.json` novo |
| S0.2 | Actualizar decisão: Go limiar / **Go operacional** / Revisar | Nota no `doc/58` ou relatório curto |
| S0.3 | Confirmar lista de vídeos de regressão | README da pasta regression-videos |

### Saída
- Decisão escrita para desbloquear Sprint 1  
- Se exact-match ≥ 0,80 → Go limiar; senão, com OK do operador → **Go operacional** (aceite consciente do gap métrico)

### Não faz
- Código no monólito TempoGo  
- Wiclax  

---

## 5. Sprint 1 — Contrato e ingestão (API de teste)

**Meta:** a API TempoGo (ambiente de teste) aceita candidatos sombra sem os promover a passagem.

### Trabalho
| ID | Tarefa | Critério de pronto | Estado |
|---|---|---|---|
| S1.1 | Formalizar schema `bib_candidate` (versão API) a partir do [contrato P4](contrato-worker-sombra-p4.md) | Doc markdown | [x] |
| S1.2 | Credencial de máquina (worker) — não reusar sessão de voluntário | Auth Bearer documentada | [x] |
| S1.3 | Endpoint: `POST` candidatos (idempotente por `client_event_id`) | Tabela `vision_candidates` | [x] |
| S1.4 | Flag `vision_shadow_enabled` (evento) | Desligar sem derrubar captura manual | [x] |
| S1.5 | Testes de integração: POST válido / token inválido / flag off | `vision-shadow.test.ts` | [x] (correr com DB up) |

Relatório: [relatorio-sprint1-vision-shadow-api-2026-11-26.md](relatorio-sprint1-vision-shadow-api-2026-11-26.md).

### Fora do sprint
- UI de revisão (Sprint 3)  
- Aprovar modelo (Sprint 4)  

### Aceite
Um script/CLI consegue enviar 1+ candidatos de um JSONL P4 e vê-los na BD de teste; `observations` e Wiclax **inalterados**.

---

## 6. Sprint 2 — Worker sombra

**Meta:** processo separado que lê vídeo gravado + manifesto aprovável e publica candidatos via Sprint 1.

### Trabalho
| ID | Tarefa | Critério de pronto | Estado |
|---|---|---|---|
| S2.1 | Empacotar pipeline (`shadow_publish`) | CLI no venv D: | [x] |
| S2.2 | Entrada vídeo + manifesto + env `TEMPOGO_*` | Config documentada | [x] |
| S2.3 | POST lotes + JSONL local | Cliente HTTP | [x] |
| S2.4 | Processo separado do Node | [runbook](runbook-sprint2-worker-sombra.md) | [x] |
| S2.5 | Smoke dry-run | 7 candidatos locais | [x] (POST real quando API up) |

### Aceite
Parar o worker = zero impacto na captura manual; candidatos deixam de chegar, passagens manuais seguem.

### Nota runtime
Continuar `.pt` no ensaio; ONNX pode ficar como item opcional no manifesto (não bloqueia o sprint).

---

## 7. Sprint 3 — UI de revisão de marcações

**Meta:** operador/admin vê candidatos e marca certo/errado — testes de marcação no produto.

### Trabalho
| ID | Tarefa | Critério de pronto | Estado |
|---|---|---|---|
| S3.1 | Lista por evento | Aba Visão | [x] |
| S3.2 | Aceitar / rejeitar / corrigir | API + UI + audit | [x] |
| S3.3 | Evidência mínima | bib, tempo, vídeo, modelo | [x] |
| S3.4 | Estados suggested→accepted/rejected | Migration 023 | [x] |

### Aceite
Fluxo completo: worker → lista → humano decide; **ainda sem** criar `observation` automática (exceto se no futuro S4/promoção — fora deste plano até novo OK).

---

## 8. Sprint 4 — P5 Super Admin (catálogo de modelos)

**Meta:** autoridade de publicação do modelo no TempoGo.

### Trabalho
| ID | Tarefa | Critério de pronto | Estado |
|---|---|---|---|
| S4.1 | Catálogo metadados + links | `/plataforma/modelos` | [x] |
| S4.2 | Aprovar / rejeitar / reverter | `platform_audit` | [x] |
| S4.3 | Worker só aprovado | `VISION_MODEL_NOT_APPROVED` | [x] |
| S4.4 | Sessão Super Admin | Sem pickle | [x] |

### Aceite
Aprovar `bib-detector-frcnn-mobilenet` (ou sucessor); worker em sombra passa a depender dessa aprovação.

### O que P5 **não** é
Não é OCR no browser, não é CVAT, não é treino, não é Wiclax.

---

## 9. Sprint 5 — Piloto sombra (vídeos gravados)

**Meta:** validar o circuito ponta a ponta com a pasta de regressão.

### Trabalho
| ID | Tarefa | Critério de pronto | Estado |
|---|---|---|---|
| S5.1 | Vídeo regressão → candidatos | `shadow_*` + `pilot_s5.json` | [x] dry-run |
| S5.2 | Contagens piloto | Relatório S5 | [x] |
| S5.3 | Decisão escrita | **Continuar sombra** | [x] |

### Aceite
Relatório piloto + lista de bugs; captura manual intacta.  
Revisão humana via API: checklist no relatório (DB offline neste host).

---

## 10. Fora deste plano (Sprint L — futuro)

- Câmara telemóvel ao vivo / WebRTC  
- RTSP + MediaMTX  
- Substituição da captura manual  
- Envio a Wiclax / `passingQuery`  
- Treino dentro do Super Admin  

Só após OK do Sprint 5 e novo documento.

---

## 11. Critérios de “construção autorizada”

Marcar **APROVADO** quando:

1. [x] Operador confirma Go limiar **ou** Go operacional (Sprint 0) → **Go operacional**  
2. [x] Este plano de sprints é aceite (escopo + ordem)  
3. [x] Ambiente de **teste** TempoGo (não produção às cegas) — reforçado no aceite  
4. [x] “Não tocar Wiclax / observations” reiterado  

**Sprint 0:** concluído. Construção do monólito começa no **Sprint 1**.

---

## 12. Ordem de implementação após aprovação

1. Sprint 0 (se ainda não feito)  
2. Sprint 1 (API)  
3. Sprint 2 (worker) em paralelo leve com início do 3 se houver duas frentes  
4. Sprint 3 (UI)  
5. Sprint 4 (P5)  
6. Sprint 5 (piloto)  

Primeiro commit de construção sugerido: **S1.1 + S1.3** (schema + tabela/endpoint sombra), sem UI.

---

## 13. Checklist de aprovação (responder)

| # | Pergunta | Resposta esperada |
|---|---|---|
| 1 | Aceita **Go operacional** se a re-medida ficar &lt; 0,80? | sim / não (só Go limiar) |
| 2 | Primeiro ambiente = **teste** isolado? | sim (obrigatório) |
| 3 | Ordem S1→S2→S3→S4→S5 OK? | sim / ajustar |
| 4 | Autoriza iniciar construção no monólito (migrations + endpoint sombra)? | **aprovo** / esperar |

**Checklist respondida 26/11/2026:** Go operacional aceite; ordem S0→S5 OK; iniciar construção no Sprint 1.
