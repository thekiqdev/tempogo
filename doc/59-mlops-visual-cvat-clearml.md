# MLOps visual — CVAT Community + ClearML + Super Admin

Data: 16/11/2026. Estado: **proposta arquitetural** — não implementar nesta entrega.  
Decisão de produto: anotação, treino e manutenção de modelos devem ter **interfaces visuais** na operação rotineira; o terminal fica para instalação, recuperação e engenharia, não para o dia a dia.

Preserva: [auditoria RFC](57-auditoria-visao-computacional.md), [S1 em andamento](58-relatorio-s1-vision-spike.md) e a exigência de **vídeo real autorizado** antes de concluir a S1. Não altera API, web, migrations nem Wiclax agora.

## 1. Veredito

A arquitetura é **viável e alinhada** à decisão de produto, com três condições:

1. **Não recriar** canvas de anotação nem dashboard de experimentos no TempoGo. Usar CVAT Community e ClearML (UI + Agent) para isso.
2. **Não hospedar** CVAT + ClearML Server + treino GPU na mesma VPS Contabo da API TempoGo. A API permanece leve; MLOps roda em máquina(s) de ensaio/treino (ex.: PC com RTX 3050) ou host dedicado.
3. **Super Admin** é o ponto de **controle e publicação** no domínio TempoGo (aprovação, canário, rollback, auditoria, flags). Não substitui a UI do CVAT/ClearML; orquestra o que já existe via links autenticados, API e manifesto.

MLflow, anotador próprio e “painel de treino” reinventado no React **não** entram neste desenho. A S1 continua com o spike isolado e critérios em `experiments/vision-spike/CRITERIOS.md`.

## 2. Viabilidade no ambiente atual

| Fator | Avaliação |
|---|---|
| Hardware de ensaio | RTX 3050 6 GB + 24 GB RAM: adequado para **ClearML Agent** e treinos leves/médios; inadequado para CVAT + ClearML Server + treino + TempoGo API no mesmo disco C: (~5 GB livres). Artefatos e Docker volumes no **D:** ou em host separado. |
| VPS produção (Easypanel) | Continua só com web/API/Postgres. Sem GPU declarada; não é o lugar do Agent nem do stack MLOps completo. |
| Rede / dados | Imagens de pessoas → LGPD: CVAT e ClearML **self-hosted**, dados no perímetro controlado; sem enviar frames a SaaS de anotação/treino sem base legal. |
| Disco / RAM do MLOps | CVAT (Postgres, Redis, etc.) + ClearML Server (API, Web, files, MongoDB, Elasticsearch) consomem RAM e volumes grandes. Planejar **mínimo 16 GB RAM** dedicados ao stack MLOps e dezenas de GB em disco. |
| Operação rotineira | Anotar, corrigir, enfileirar treino, ver métricas e comparar modelos: **UI nativa**. Publicar no produto: **Super Admin**. |
| S1 | Intacta: spike local, sem CVAT/ClearML obrigatórios até go da S1. |

## 3. Licenças (open source)

| Componente | Licença | Uso proposto | Atenção |
|---|---|---|---|
| **CVAT Community** | MIT (núcleo) | Anotação self-hosted | FFmpeg/deps com licenças próprias; Enterprise/SSO/SAM avançado **não** estão no Community. |
| **ClearML SDK / Agent** | Apache-2.0 | Instrumentar treinos; Agent na GPU local | Adequado a SaaS interno de orquestração. |
| **ClearML Server** | **SSPL 1.0** | UI de experimentos, filas, artefatos self-hosted | Self-host para uso **interno** da operação TempoGo é o cenário usual. Oferecer o *próprio* ClearML como serviço multi-tenant a clientes do TempoGo exige **revisão jurídica** (SSPL §13). Recomendação: ClearML só na rede interna de MLOps; clientes não acessam ClearML diretamente. |
| Ultralytics | AGPL (linha atual) | Continua **fora** sem aprovação | Independente do MLOps visual. |
| YOLOX / ONNX Runtime / PaddleOCR / EasyOCR | Apache-2.0 / MIT | Treino e inferência | Mantidos como na auditoria 57. |

Conclusão de licença: stack candidata **aceita para operação interna**, com parecer jurídico explícito sobre SSPL antes de qualquer exposição do ClearML Server a terceiros ou white-label.

## 4. O que é nativo vs o que o TempoGo desenvolve

### Nativo — CVAT Community (não reimplementar)

- Importar imagens e vídeos (upload, cloud storage montado, API/SDK).
- Anotar caixas/polígonos e atributos de texto (número de peito como **string**, zeros à esquerda).
- Revisar, comentar, corrigir anotações; tarefas/jobs/papéis básicos.
- Organizar em projetos/tarefas; exportar COCO/YOLO/CVAT XML etc.
- Auto-anotação com **modelo próprio** via integração (Community: tipicamente CLI/API/Nuclio — não depender de SAM Enterprise).

### Nativo — ClearML open source (não reimplementar)

- Versionar datasets (ClearML Data) e artefatos.
- Registrar experimentos, hiperparâmetros, métricas, logs e curvas.
- Comparar experimentos/modelos na UI.
- Enfileirar tarefas; **ClearML Agent** na máquina GPU executa o treino.
- Model repository / saída de pesos + metadados.
- Pipelines programáticos (opcional, fase posterior).

### Desenvolver no TempoGo (fino, de domínio)

| Função | Por quê no TempoGo |
|---|---|
| Super Admin → hub “Inteligência Artificial” | Lista datasets/modelos **candidatos a produção**, status, links para CVAT/ClearML, não clona a UI deles. |
| Ingestão de evidências de campo → dataset | Frames/clips de candidatos (`evidence_ref`) com escopo org/evento e base legal; cria tarefa CVAT via API. |
| Regras de rótulo | `bib` 1–8 dígitos, texto, validação alinhada a `observations.bib`. |
| Manifesto de publicação | Hash, preprocessamento, métricas S1/piloto, licença, dataset_id, experiment_id ClearML. |
| Aprovação / dupla confirmação / auditoria | Já há MFA e `platform_audit`; estender ações `model.approve`, `model.publish`, `model.rollback`. |
| Rollout canário e flags | Por organização/evento/checkpoint; worker só baixa versão aprovada. |
| Monitoração em produção | Taxa de revisão, identidade trocada, erros por `model_version`; alerta no Super Admin — não exige ClearML Serving Enterprise. |
| Identidade | Contas MLOps internas ≠ operadores de checkpoint; sem reutilizar senha de campo. SSO entre TempoGo e CVAT/ClearML é **opcional/fase posterior** (LDAP no CVAT Community existe; SSO rico é Enterprise). |

### Explicitamente fora (não construir)

- Editor de bounding box próprio.
- Dashboard de loss/épocas próprio.
- Orquestrador de GPU próprio (usar Agent).
- MLflow paralelo ao ClearML.
- Treino online automático a partir de cada correção de peito.
- Reconhecimento facial.

## 5. Arquitetura alvo (pós-S1)

```text
[Campo / Worker] --evidências--> [Storage privado]
                                      |
                                      v
[Super Admin TempoGo] --API CVAT--> [CVAT Community]  (anotar / corrigir)
        |                                  |
        |                         export dataset
        |                                  v
        |                         [ClearML Data + Experiments UI]
        |                                  |
        |                         enqueue treino
        |                                  v
        |                         [ClearML Agent + GPU local]
        |                                  |
        |                         modelo + métricas
        v                                  v
[Manifesto + aprovação + canário] <--- registro ClearML
        |
        v
[Worker de inferência TempoGo]  (ONNX / runtime escolhido na S1)
        |
        X--> observations / Wiclax só após promoção e política
```

Princípios mantidos da auditoria 57: visão produz candidatos; API é autoridade; modo sombra; Wiclax não vê hipótese.

## 6. Fluxo visual completo (operação rotineira)

### 1. Importar imagens e vídeos

- **UI:** CVAT (criar tarefa / anexar mídia) ou Super Admin “Enviar evidências” que chama a API do CVAT.
- **Fonte:** upload manual autorizado; export de evidências de candidatos em sombra; frames do spike S1 após autorização.
- **TempoGo:** validar tipo/tamanho, origem, retenção; não armazenar vídeo grande no Postgres.

### 2. Anotar números de peito

- **UI:** CVAT — caixa no bib + atributo texto `bib` (string).
- **TempoGo:** guia de anotação (documento + link); checklist de zeros à esquerda.

### 3. Corrigir identificações

- **UI:** CVAT review/issues; opcionalmente Super Admin “divergências” (leitura TempoGo vs rótulo) abrindo deep-link da tarefa.
- **Não:** editar anotações dentro do painel de passagens do organizador além da revisão de passagem já existente.

### 4. Organizar e versionar datasets

- **UI:** ClearML Data (versão imutável) após export CVAT; nomear `evento/câmera/data`.
- **TempoGo:** registrar `dataset_version`, hash e link ClearML no catálogo do Super Admin.

### 5. Iniciar treinamentos pré-configurados

- **UI:** ClearML — clonar tarefa-template (detector bib / pipeline escolhido pós-S1), ajustar poucos hiperparâmetros, enfileirar na fila do Agent.
- **TempoGo:** botão “Solicitar treino padrão” que só clona o template via API ClearML (sem terminal). Templates versionados no repositório de treino, não na API Node.

### 6. Acompanhar métricas e comparar modelos

- **UI:** ClearML (curvas, tabela comparativa, artefatos).
- **TempoGo:** espelhar **resumo** (exact-match, recall, CER, link) no Super Admin após o job terminar.

### 7. Validar antes de publicar

- **UI:** ClearML (métricas) + execução do **conjunto de teste imutável** (script de avaliação já usado na S1, disparado pelo Agent).
- **TempoGo:** checklist de aceite (mesmos limiares da S1/piloto); bloqueio se vídeo de teste não estiver declarado.

### 8. Aprovar publicação no Super Admin

- **UI TempoGo:** revisar manifesto (hash, dataset, experiment_id, licença, métricas), MFA se exigido, gravar `platform_audit`.
- Worker de produção **só** aponta para artefato aprovado (storage interno), nunca para pasta solta do pesquisador.

### 9. Reverter e monitorar erros

- **UI TempoGo:** “Reverter para versão N”; flag desliga automação mantendo manual.
- **Monitoração:** contadores por `model_version` (revisão↑, troca de identidade, OCR vazio); link para evidências.
- ClearML permanece histórico de laboratório; a verdade de produção é o registro TempoGo.

## 7. Segurança e privacidade

- CVAT e ClearML em rede interna / VPN; não expor portas na internet pública sem TLS e controle de acesso.
- Segredos RTSP e evidências: mesmos cuidados da auditoria 57; Super Admin não devolve URL com senha.
- Separar papéis: anotador MLOps ≠ super admin ≠ operador de checkpoint.
- Retenção: política de frames/datasets antes de importar prova real (já bloqueante na S1).
- SSPL: ClearML Server só para equipe interna até parecer jurídico.

## 8. Plano incremental (sem implementar agora)

| Fase | Conteúdo | Depende de | Entrega |
|---|---|---|---|
| **S1** (em curso) | Spike vídeo gravado, ROI/OCR/detector, métricas | Vídeo real autorizado | Relatório 58 go/no-go |
| **S1b** (opcional, pós-go S1) | Subir CVAT Community + ClearML Server + Agent no host de GPU (D:/Docker); um dataset mínimo; um treino template | Go S1 + disco/RAM | Runbook de instalação; **ainda sem** telas TempoGo |
| **S2–S5** | Candidatos, worker, revisão, piloto sombra (como na 57) | Go S1 | Inferência no produto em sombra |
| **S6a** | Super Admin: catálogo de modelos + links CVAT/ClearML + manifesto | S1b estável | Publicação assistida sem terminal |
| **S6b** | API: importar evidências → tarefa CVAT; webhook/job ClearML → atualizar catálogo | S6a | Fluxo visual 1–8 enxuto |
| **S7** | Aceitação automática com política | Piloto S5 | Como na 57 |
| **S8** | Escala câmeras / MediaMTX se necessário | Medição | Como na 57 |

Critério: **nenhuma fase MLOps visual bloqueia a S1**. CVAT/ClearML só entram no caminho crítico depois do go do spike com vídeo real.

## 9. Atualização das decisões tecnológicas

| Tecnologia | Decisão atualizada |
|---|---|
| CVAT Community | **Adotar após go da S1** para anotação visual (antes: adiar). |
| ClearML Server + Agent | **Adotar após go da S1** para experimentos/treino visual; Server só interno (SSPL). |
| MLflow | **Descartar** neste desenho (evita stack duplicada). |
| Manifesto + Super Admin | **Manter** como autoridade de publicação no produto. |
| Treino pelo terminal | Permitido só para engenharia/recuperação; **não** é o fluxo rotineiro. |

## 10. Perguntas ainda bloqueantes (além da S1)

1. Parecer jurídico SSPL: ClearML Server apenas interno — confirmado?
2. Host definitivo do MLOps (este PC D:, mini-PC dedicado, ou outro)?
3. Quem são os papéis: quem anota, quem dispara treino, quem aprova no Super Admin (dupla aprovação?)?
4. Evidências de corrida real: autorização e retenção para CVAT?

## 11. Próximo passo sugerido

1. Concluir **S1** com vídeo autorizado e preencher [58](58-relatorio-s1-vision-spike.md).  
2. Se go: aprovar esta proposta 59 e autorizar **somente** o spike de instalação S1b (Docker CVAT + ClearML + Agent), sem código no monólito TempoGo.  
3. Só então desenhar contratos Super Admin ↔ CVAT/ClearML (S6a).
