# Plano por etapas — pós e2e sombra TempoGo

Data: 2026-11-27.  
Estado: **e2e sombra local validado** (modelo aprovado → token na Visão → `shadow_publish` → candidatos → revisão Certo/Errado).  
Decisão do piloto S5: **continuar sombra** (sem live).  
Plano anterior (S0–S5): [plano-sprints-sombra-tempogo.md](plano-sprints-sombra-tempogo.md).

---

## 0. O que já está fechado (não reabrir sem necessidade)

| Bloco | Entrega |
|---|---|
| S0 | Go operacional (leitura OK; exact-match S1 ainda em Revisar) |
| S1 | API candidatos sombra + flag + Bearer worker |
| S2 | Worker `shadow_publish` (vídeo → JSONL → POST) |
| S3 | Aba Visão — lista + Certo/Errado/Corrigir |
| S4 | Super Admin **Modelos visão** (registar / aprovar) |
| S5 | Piloto vídeo gravado + decisão continuar sombra |
| Extra | UI token na Visão + comando PowerShell; fix Origin; fix RLS lookup token |

**Fora de escopo até novo OK:** live/RTSP, escrita em `observations`, Wiclax, Ultralytics/AGPL.

---

## Mapa das etapas

```
Etapa A  Fundação sombra (S0–S5 + e2e)     ✅ CONCLUÍDA
    ↓
Etapa B  UX de revisão e operação          ✅
    ↓
Etapa C  Ligação sem terminal (demo/upload) ✅ C1
    ↓
Etapa D  Qualidade do modelo               ✅ D1 (D2/D3 adiados)
    ↓
Etapa E  Regras de promoção (ainda sombra) ✅ E1–E2
    ↓
Etapa F  Live / câmara                     ✅ F1–F3 (GO sombra)
    ↓
Etapa G  Homologação e operação            ← actual
```

| Etapa | Objectivo | Sprints | Depende de |
|---|---|---|---|
| **A** | Tubagem sombra no TempoGo | S0–S5 (+ fixes e2e) | — |
| **B** | Revisão humana utilizável | B1–B3 | A — **fechada** ([playbook](playbook-etapa-b-sprints.md)) |
| **C** | Ligação sem terminal | C1–C3 | B — **C1 validado** ([playbook](playbook-etapa-c-sprints.md); C2/C3 opcionais) |
| **D** | Subir qualidade onde a revisão apontar | D1–D3 | C — **D1 fechado; D2/D3 adiados** ([playbook](playbook-etapa-d-sprints.md)) |
| **E** | Critérios para “quase passagem” sem Wiclax | E1–E2 | B + D — **fechada (código)** ([playbook](playbook-etapa-e-sprints.md)) |
| **F** | Live | F1–F3 | E — **fechada** GO sombra / NO-GO oficial ([playbook](playbook-etapa-f-sprints.md)) |
| **G** | Deploy / runbook / homolog | G1–G2 | C + E — **seguinte** |

---

## Etapa A — Fundação sombra ✅

**Meta:** candidatos no domínio TempoGo sem tocar em passagens oficiais.

### Sprints (já feitos)

| Sprint | Nome | Critério de pronto |
|---|---|---|
| S0 | Go operacional | Leitura OK; métrica registada |
| S1 | API sombra | POST candidatos; flag; token máquina |
| S2 | Worker | `shadow_publish` + dry-run / publish |
| S3 | UI revisão | Aba Visão + acções |
| S4 | Catálogo P5 | Aprovar `bib-detector-frcnn-mobilenet` |
| S5 | Piloto | Vídeo regressão + decisão continuar |
| A.fix | e2e local | Origin + RLS token + UI credencial |

---

## Etapa B — UX de revisão e operação

**Meta:** a lista deixa de ser “ruído de frames” e o operador consegue operar o ensaio no painel.

### Sprint B1 — Agregação na Visão

Estado: **código pronto** — gate de testes em [relatorio-sprint-b1-agregacao-visao.md](relatorio-sprint-b1-agregacao-visao.md).  
Playbook: [playbook-etapa-b-sprints.md](playbook-etapa-b-sprints.md).

| ID | Tarefa | Critério de pronto |
|---|---|---|
| B1.1 | Agrupar candidatos por `track_id` + bib (+ checkpoint) | 1 linha agregada por grupo |
| B1.2 | Mostrar N frames, conf min/méd/máx, intervalo `t_ms` | Resumo sem scroll infinito |
| B1.3 | Acções Certo/Errado/Corrigir no **grupo** | Revisão em lote |
| B1.4 | Toggle Detalhe (frame a frame) | Auditoria fina preservada |

**Nota:** o worker continua a enviar 1 evento por frame; a agregação é de apresentação + decisão em lote.

### Sprint B2 — Painel do worker na Visão

Estado: **código pronto** — gate em [relatorio-sprint-b2-painel-worker.md](relatorio-sprint-b2-painel-worker.md).

| ID | Tarefa | Critério de pronto |
|---|---|---|
| B2.1 | Último recebimento + totais (inbox API) | Operador vê se a API recebeu |
| B2.2 | Estado sombra + tokens activos | Sem ir à consola |
| B2.3 | Comando / label com `API_BASE=:3001` | Menos falhas de proxy |

### Sprint B3 — Auditoria leve da revisão

Estado: **código pronto** — gate em [relatorio-sprint-b3-auditoria-revisao.md](relatorio-sprint-b3-auditoria-revisao.md).

| ID | Tarefa | Critério de pronto |
|---|---|---|
| B3.1 | Contagens Aceite / Rejeitado / Corrigido + última revisão | Métricas no painel |
| B3.2 | Export CSV/JSONL | Análise offline |

**Saída da etapa B:** revisão humana sustentável no painel → Etapa C.

---

## Etapa C — Ligação sem terminal

**Meta:** gravar/enviar vídeo para o **mesmo** evento sem colar env no PowerShell.

### Sprint C1 — Upload / “Enviar para este evento” no TempoGo

Estado: **código pronto** — gate em [relatorio-sprint-c1-enviar-video-visao.md](relatorio-sprint-c1-enviar-video-visao.md).  
Playbook: [playbook-etapa-c-sprints.md](playbook-etapa-c-sprints.md).

| ID | Tarefa | Critério de pronto |
|---|---|---|
| C1.1 | UI: caminho / upload + checkpoint + frames | Job inicia |
| C1.2 | Job → `shadow_publish` → candidatos | Visão actualiza |
| C1.3 | Lista jobs + polling | Estado/erro visível |

### Sprint C2 — Gradio ligado ao evento

| ID | Tarefa | Critério de pronto |
|---|---|---|
| C2.1 | Campos API base / token / event / checkpoint no Gradio | Config guardada localmente |
| C2.2 | Botão “Publicar sombra neste evento” | Demo deixa de ser só visual |
| C2.3 | Documentar: Gradio ≠ produção | Runbook actualizado |

### Sprint C3 — Idempotência e reenvio

| ID | Tarefa | Critério de pronto |
|---|---|---|
| C3.1 | Reenviar JSONL existente pela UI | Retry sem re-inferir |
| C3.2 | Evitar duplicar decisão humana em replay | Replay só candidatos |

**Saída da etapa C:** ensaio “painel → vídeo → Visão” sem PowerShell (Gradio opcional).

---

## Etapa D — Qualidade do modelo

**Meta:** atacar erros que a revisão humana já mostrou (falsos bibs, OCR, tracks).

### Sprint D1 — Diagnóstico a partir das revisões

Estado: **fechado** — [relatorio-sprint-d1-diagnostico-revisoes.md](relatorio-sprint-d1-diagnostico-revisoes.md).  
Playbook: [playbook-etapa-d-sprints.md](playbook-etapa-d-sprints.md).

| ID | Tarefa | Critério de pronto |
|---|---|---|
| D1.1 | Taxonomia + etiquetagem amostral | Códigos de erro |
| D1.2 | Script sobre export Visão | Markdown/JSON em `diagnostics\` |
| D1.3 | Relatório top falhas + decisão D2/skip | **Saltar D2/D3** (2026-11-30) |

### Sprint D2 — Dados S1 (se D1 pedir)

Estado: **adiado** — sem padrão OCR/falso bib no ensaio.

| ID | Tarefa | Critério de pronto |
|---|---|---|
| D2.1 | Novas anotações CVAT / frames difíceis | Dataset versionado |
| D2.2 | Retreino + novo manifesto/hash | Entrada no catálogo Super Admin |
| D2.3 | Aprovar nova versão; worker usa só aprovada | P5 intacto |

### Sprint D3 — Re-medida S1

Estado: **adiado** (com D2).

| ID | Tarefa | Critério de pronto |
|---|---|---|
| D3.1 | `eval` cruzamentos com modelo novo | Métrica comparável ao baseline |
| D3.2 | Decisão: manter / promover modelo | Nota no relatório |

**Saída da etapa D:** decisão explícita de **suficiente para sombra alargada** (modelo actual mantido).

---

## Etapa E — Regras de promoção (ainda sombra)

**Meta:** definir *quando* um candidato revisto pode aproximar-se de passagem — **sem** Wiclax automático.  
Playbook: [playbook-etapa-e-sprints.md](playbook-etapa-e-sprints.md).  
Política: [politica-promocao-visao-sombra.md](politica-promocao-visao-sombra.md).

### Sprint E1 — Política de promoção

Estado: **fechado** — [relatorio-sprint-e1-politica-promocao.md](relatorio-sprint-e1-politica-promocao.md).

| ID | Tarefa | Critério de pronto |
|---|---|---|
| E1.1 | Aceite humano obrigatório; 1×(checkpoint, bib) | Regras escritas |
| E1.2 | Estados `suggested` → `accepted`/`rejected` (+ E2) | Sem ambiguidade |
| E1.3 | Ainda ≠ `observations` / Wiclax | Gate de segurança |

### Sprint E2 — “Promover rascunho” (feature flag)

Estado: **código pronto** — gate em [relatorio-sprint-e2-promover-rascunho.md](relatorio-sprint-e2-promover-rascunho.md).

| ID | Tarefa | Critério de pronto |
|---|---|---|
| E2.1 | Acção “criar observação rascunho” só com flag + aceite | Desligável |
| E2.2 | Testes: Wiclax não recebe (`source=manual` only) | Integração |
| E2.3 | Audit trail | `vision.shadow.candidate.promoted` |

**Saída da etapa E:** caminho controlado para o futuro oficial — ainda atrás de flag.

---

## Etapa F — Live / câmara (só com go explícito)

**Meta:** candidato a partir de stream — **não** autorizado pelo piloto S5.

### Sprint F1 — Desenho live

Estado: **realinhado** — câmara = acesso; gate em [relatorio-sprint-f1-realinhamento-acesso.md](relatorio-sprint-f1-realinhamento-acesso.md).  
Arquitectura: [arquitectura-etapa-f-live.md](arquitectura-etapa-f-live.md).  
Playbook: [playbook-etapa-f-sprints.md](playbook-etapa-f-sprints.md).

| ID | Tarefa | Critério de pronto |
|---|---|---|
| F1.1 | Arquitectura (MediaMTX / telemóvel / RTSP) | Doc |
| F1.2 | Riscos + regra 1º horário (alvo) | Doc |
| F1.3 | Câmara como acesso (`access_kind`); sem modo no posto | Migration `028` + UI Acessos |

### Sprint F2 — Protótipo live sombra

Estado: **código pronto** — [relatorio-sprint-f2-live-sombra.md](relatorio-sprint-f2-live-sombra.md) / [runbook](runbook-sprint-f2-live-sombra.md).

| ID | Tarefa | Critério de pronto |
|---|---|---|
| F2.1 | Worker `shadow_live` → candidatos | Visão recebe |
| F2.2 | Kill switch + acesso `vision_camera` | Parar sem afectar captura humana |

### Sprint F3 — Piloto live

Estado: **fechado** — [relatorio-sprint-f3-piloto-live.md](relatorio-sprint-f3-piloto-live.md).

| ID | Tarefa | Critério de pronto |
|---|---|---|
| F3.1 | Ensaio controlado (`pilot_live_f3.py`) | 16 frames / 30 candidatos (dry-run) |
| F3.2 | Decisão produção live | **GO** sombra controlada; **NO-GO** oficial |

**Saída da etapa F:** live sombra utilizável em ensaio; oficial continua bloqueado.

---

## Etapa G — Homologação e operação

**Meta:** repetir o e2e fora do PC de ensaio, com runbook.  
Estado: **seguinte** após F3.

### Sprint G1 — Homolog

| ID | Tarefa | Critério de pronto |
|---|---|---|
| G1.1 | Migrations 022–025 (+ seguintes) no ambiente homolog | Checklist |
| G1.2 | Bootstrap Super Admin + aprovar modelo | Catálogo OK |
| G1.3 | Piloto vídeo num evento homolog | Visão OK |

### Sprint G2 — Operação

| ID | Tarefa | Critério de pronto |
|---|---|---|
| G2.1 | Runbook único (token, sombra, worker, rollback) | Uma página |
| G2.2 | Segredos / rotação de tokens | Política mínima |

---

## Ordem recomendada de execução

1. **B1** (agregação) — maior ganho imediato após a tua revisão  
2. **B2** (painel worker)  
3. **C1** ou **C2** (upload no TempoGo **ou** Gradio — escolher uma frente primeiro)  
4. **D1** em paralelo leve com C  
5. **E** só depois de haver volume de revisões  
6. **F** apenas com novo OK  
7. **G** quando for para partilhar o ensaio com outros / servidor  

---

## Princípios (mantêm-se)

| Regra | Motivo |
|---|---|
| Worker fora da imagem Node | Rollback = parar processo |
| Candidatos ≠ observations | Sombra até promoção explícita |
| Manifesto + hash + aprovação Super Admin | P5 |
| Vídeos gravados = regressão | Pasta de evidence |
| Sem live sem go | Etapa F |

---

## Checklist de arranque da Etapa B

| # | Pergunta | Resposta |
|---|---|---|
| 1 | e2e local com revisão humana OK? | **sim** (2026-11-27) |
| 2 | Próxima construção = agregação Visão (B1)? | a confirmar |
| 3 | Live continua bloqueado? | **sim** até novo OK |
| 4 | Preferência C1 (upload TempoGo) vs C2 (Gradio)? | a decidir na saída de B1 |

---

## Referências

- [plano-sprints-sombra-tempogo.md](plano-sprints-sombra-tempogo.md)  
- [runbook-sprint2-worker-sombra.md](runbook-sprint2-worker-sombra.md)  
- [relatorio-sprint5-piloto-sombra-2026-11-26.md](relatorio-sprint5-piloto-sombra-2026-11-26.md)  
- [contrato-api-vision-shadow-s1.md](contrato-api-vision-shadow-s1.md)  
- [doc/57-auditoria-visao-computacional.md](../../../doc/57-auditoria-visao-computacional.md)  
