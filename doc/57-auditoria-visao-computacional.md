# Auditoria da RFC-001 — visão computacional nos checkpoints

Data: 16/11/2026. Estado: proposta para aprovação. Nenhuma migration, serviço, dependência ou tela foi alterada para esta auditoria.

Fonte da proposta: RFC-001, reconhecimento de números de peito por câmeras. Este documento confronta essa RFC com o código e com o plano já registrado em [evolução de IA](16-evolucao-ia.md), [arquitetura](07-arquitetura.md) e [roadmap](15-roadmap.md).

## Veredito

Simplificar a arquitetura da RFC. Não substituir o princípio, e não adotar a stack completa no primeiro incremento.

O princípio está correto e já era o do produto: a API atual continua autoridade de passagem, revisão e auditoria; a visão produz observações com evidência; o número de peito não vira identidade biométrica; aceitação automática só existe depois de política medida. Isso coincide com [ADR-001](17-decisoes-arquiteturais.md) e com o pipeline de [16-evolucao-ia.md](16-evolucao-ia.md).

A stack candidata (MediaMTX, WebRTC, detector de pessoa, detector de bib, ByteTrack ou BoT-SORT, PaddleOCR, FastAPI, CVAT, PyTorch, MLflow, S3/MinIO e publicação de modelo pelo Super Admin) é um produto de visão, não o menor caminho até a primeira evidência. O TempoGo hoje é um monólito Node em VPS, sem GPU, sem fila, sem storage de objeto e com a origem de captura travada em `manual`. Ligar essa stack ao banco atual faria uma leitura incerta virar passagem e, em seguida, linha Wiclax.

Recomendação: um spike isolado em vídeo gravado, sem integração de produção. Só depois um worker Python mínimo, candidatos numa tabela nova, e revisão humana no painel que já existe. MediaMTX, WebRTC, CVAT, MLflow, edge e check automático ficam condicionados a medição.

## A. Inventário do existente

### Stack e deploy

- Monorepo npm workspaces: `apps/web`, `apps/api`, `packages/contracts`. Node 22, TypeScript, React/Vite no cliente, Fastify 5 e `pg` no servidor, Zod nos contratos. Sem ORM. Ver `package.json` e `apps/api/package.json`.
- PostgreSQL com schema `app`, SQL versionado em `apps/api/migrations/001` a `021`, RLS forçado por `organization_id`.
- Imagens Docker em `infra/Dockerfile.api` e `infra/Dockerfile.web`: `node:22.19.0-bookworm-slim`, processo `node`, health em `/api/v1/health/ready`. Não há CUDA, FFmpeg de inferência nem volume de mídia.
- Hospedagem prevista: VPS Contabo com Easypanel, domínio único, TLS no proxy. Ver [30-deploy-contabo-easypanel.md](30-deploy-contabo-easypanel.md) e [45-easypanel-configuracao.md](45-easypanel-configuracao.md).
- Não há Redis, broker, WebSocket, S3, MinIO, fila de jobs de domínio nem GPU no repositório. A única “fila” é a outbox de e-mail da plataforma (`account_outbox`, `invitation_outbox`).
- Painel atualiza por consulta HTTP. A arquitetura proposta mantém polling; não existe canal de eventos em tempo real. Ver [07-arquitetura.md](07-arquitetura.md).
- A marca da plataforma guarda PNG/JPEG de até 256 KB como data URL em `app.platform_settings`. Isso não serve para frame, clipe ou modelo. Ver `apps/api/migrations/012_platform_settings.sql` e [52-configuracoes-plataforma.md](52-configuracoes-plataforma.md).

### Domínio que a RFC precisa respeitar

| Pergunta da RFC | Fato no código |
|---|---|
| Onde vive a passagem? | `app.observations`, não uma tabela `passages`. Migration `003_manual_capture.sql`. |
| Origem | `source text NOT NULL DEFAULT 'manual' CHECK (source='manual')`. Outra origem não grava. |
| Número de peito | Texto de 1 a 8 dígitos, `CHECK (bib ~ '^[0-9]{1,8}$')`. Zeros à esquerda são significativos. Ver [04-regras-de-negocio.md](04-regras-de-negocio.md). |
| Unicidade do peito | Não é global. Chips são únicos por organização e evento: `PRIMARY KEY (organization_id, event_id, bib)` em `017_event_laps_chips.sql`. Não existe tabela `participants`. Número sem chip continua capturável. |
| Várias passagens no mesmo ponto | Sim. Voltas de 1 a 999 por evento, numeradas por checkpoint, peito e origem. Intervalo mínimo configurável. Excesso é aviso, não invalidação. `consolidation.ts` e [54-voltas-e-chips.md](54-voltas-e-chips.md). |
| Sentido da passagem | Não há. `checkpoints.kind` é só `start`, `intermediate` ou `finish`. |
| Largada em ondas | Não modelada. Uma modalidade por evento (`UNIQUE (organization_id, event_id)` em `race_categories`) e um `gun_start_at`. |
| Horários | Três instantes já existem: `raw_captured_at`, `estimated_captured_at` (pode ser nulo) e `received_at`. A projeção vigente usa revisão, senão estimado, senão bruto. `management.ts`, `effectiveView`. |
| Idempotência | `UNIQUE (organization_id, event_id, client_event_id)`. Replay do mesmo UUID com outro corpo responde 409. `capture.ts`. |
| Duplicata humana | Mesmo peito e checkpoint numa janela de 10 segundos gera flag `possible_duplicate`; as duas linhas permanecem. O código em `capture.ts` e `consolidation.ts` usa 10 segundos. O texto de [53-operadores-e-consolidacao.md](53-operadores-e-consolidacao.md) ainda fala em cinco; o código prevalece. |
| Agrupamento entre fontes | A visão consolidada parte por `source`. Manual e câmera não se fundem sozinhas. `consolidation.ts`, linhas iniciais do `dense_rank`. |
| Revisão | `observation_revisions` é imutável, com motivo, versão e ator. Disposição `accepted` ou `invalidated`. Pendência vem de flags ou pedidos não reconhecidos. |
| Quem pode capturar | Sessão de checkpoint (`checkpoint_sessions`) obrigatória na FK de `observations`. Credencial de campo não é conta de admin. |
| Prioridade de fontes | Não há regra de prioridade entre manual, chip e câmera. O chip é rótulo do peito na exportação e no Wiclax (`coalesce(chip, bib)`), não uma terceira captura. |
| O que o Wiclax faz | Ponte TCP de saída. Lê observações não invalidadas do checkpoint e envia tag, horário e nome do ponto. `wiclax-bridge.ts`, `passingQuery`. Não ingere vídeo. Qualquer insert em `observations` com disposição aceita entra nessa ponte. |

Estados do evento continuam `draft`, `ready`, `running`, `closed`, `finalized`, `archived`. Captura de campo exige `running` e janela aberta.

### Auth, Super Admin e testes

- Admin da organização: sessão com cookie, papel administrativo, CSRF nas mutações, auditoria em `app.audit_events`.
- Campo: código de oito hex e senha, cookie próprio em `/api/v1/field`, escopo fixo de organização, evento e checkpoint.
- Super Admin: sessão separada, MFA, privilégio de plataforma, auditoria em `app.platform_audit`. Não há módulo de modelos, datasets ou câmeras.
- Testes: unidade, integração da API, ponta a ponta com Playwright, carga, falhas e ensaio de backup. Nenhum teste de imagem ou stream.

## B. Matriz de reaproveitamento

| Capacidade | Decisão | Motivo |
|---|---|---|
| Eventos, checkpoints, janela, estados, RLS | Reusar | Já são a autoridade de escopo. Câmera nova referencia checkpoint existente. |
| `observations` + revisão + auditoria | Reusar só na promoção | É o registro durável de passagem. Não é fila de hipótese. |
| Flag de duplicata e janela de 10 s | Adaptar | Serve depois que houver peito confirmado. Não deduplica track sem número. |
| Voltas por origem | Reusar com cuidado | Câmera vira outra `source`. Volta de câmera não se mistura com a manual até haver vínculo explícito. |
| Chips e exportação TXT/CSV | Reusar na leitura | Quando a passagem promovida tiver peito, o chip associado já aparece. |
| Wiclax | Não usar como ingestão | É saída. No modo sombra, candidatos não podem chegar a `passingQuery`. |
| Credencial e sessão de operador | Não reusar para a máquina | A FK exige sessão, mas a senha de voluntário não autentica worker. Faz falta uma credencial de máquina, como já previa [16-evolucao-ia.md](16-evolucao-ia.md). |
| Painel de passagens e revisão | Adaptar | A fila humana de candidatos entra ao lado da revisão existente, sem painel paralelo de cronometragem. |
| Super Admin, MFA e `platform_audit` | Adiar e depois reusar | O fluxo de aprovar/reverter modelo cabe aqui. Upload executável não cabe. |
| `platform_settings.logo_data_url` | Não usar | Limite e formato são de marca, não de evidência. |
| Docker/Easypanel da API | Não colocar o worker na mesma imagem | A imagem é Node sem GPU e roda como usuário `node`. O worker, quando existir, é outro serviço, com flag para desligar sem derrubar a captura manual. |
| IndexedDB e offline do celular | Não usar para vídeo | O campo já tolera rede ruim para dígitos. Stream de câmera do navegador é outro problema (bateria, tela bloqueada, HTTPS). |
| Polling do painel | Reusar no início | Status de câmera e candidatos podem aparecer na consulta que o admin já faz. WebSocket fica para quando a latência medida exigir. |

## C. Comparação de alternativas

Números de FPS, acurácia e custo mensal não são informados aqui. Não houve benchmark neste repositório.

### 1. Onde roda a inferência

| Opção | Leitura |
|---|---|
| Dentro do processo Fastify | Descartar para o MVP de visão. Bloqueia o event loop, mistura deploy de GPU com a API e aumenta a chance de uma falha de vídeo derrubar login, revisão e Wiclax. |
| Worker Python separado | Adotar como direção, não como primeiro commit. A API só recebe candidatos autenticados. É o desenho de [07-arquitetura.md](07-arquitetura.md): worker à parte, sem escrita direta da IA no núcleo. |
| API de visão pronta (nuvem) | Adiar. Terceiriza GPU e reduz treino local, mas envia imagem de pessoas para fora, com custo por hora e contrato de retenção ainda indefinidos. Só comparar depois do spike local mostrar que o hardware próprio não fecha. |

FastAPI no worker é opcional. No primeiro integração, um processo que lê uma fonte e faz POST autenticado na API basta. Uma segunda API pública duplica autenticação, CSRF e observabilidade sem necessidade comprovada.

### 2. Ingestão de vídeo

| Opção | Leitura |
|---|---|
| Arquivo local no spike | Adotar primeiro. Replay determinístico, sem NAT, sem senha de câmera e sem efeito em resultado real. |
| OpenCV ou FFmpeg lendo um RTSP direto | Testar na primeira câmera real. É o caminho menor: uma URL, reconexão com backoff, timestamps do frame. |
| MediaMTX | Adiar. MIT e útil quando houver vários consumidores do mesmo stream (prévia no browser e worker) ou quando a câmera não for alcançável pelo worker. No primeiro checkpoint ele acrescenta serviço, portas, TLS e autenticação antes de existir um modelo que leia o número. |
| WebRTC / câmera do celular | Adiar. O celular do checkpoint já é o teclado. Publicar vídeo daquele aparelho compete com bateria, rede móvel e a fila offline. A RFC mesma pede para não prometer isso sem ensaio. |

### 3. Detector

| Opção | Leitura |
|---|---|
| Ultralytics YOLO como dependência do serviço | Não adotar por padrão. A linha recente do pacote é AGPL-3.0. Uso em SaaS pode obrigar a abrir o serviço ou a comprar licença enterprise. A auditoria jurídica fica fora deste documento; o risco comercial basta para não embutir o pacote. |
| Detector com licença permissiva, exportado para ONNX | Testar no spike. Candidatos a comparar, com versão pinada: YOLOX (Apache-2.0), RT-DETR em implementação Apache, ou um detector pequeno treinado e exportado sem runtime AGPL. ONNX Runtime é MIT. |
| Pessoa e depois bib | Testar, não assumir. Duas redes custam o dobro de estágio e ainda erram se o peito estiver oculto no cruzamento. O spike deve medir bib direto contra pessoa→bib no mesmo vídeo. |
| OCR numa faixa fixa, sem detector | Baseline obrigatório do spike. Se a câmera for lateral e estável, uma ROI desenhada pelo operador pode superar um detector genérico. Não é a arquitetura final; é o controle para saber se o modelo próprio vale o custo. |

### 4. Tracking

ByteTrack (repositório original em MIT) é suficiente para associar leituras ao longo de uma câmera. BoT-SORT acrescenta aparência e, com isso, o risco de parecer reconhecimento pela imagem da pessoa, que a RFC e o plano de IA proíbem. Track ID não é atleta e não atravessa câmeras. Se o baseline de ROI única não perder o corredor, o tracker pode esperar o segundo experimento. Não começar pelos dois.

### 5. OCR

PaddleOCR é Apache-2.0 e é um candidato forte para dígitos, inclusive com zeros à esquerda se a normalização não converter para número. EasyOCR também é Apache-2.0 e costuma ser mais simples de empacotar. Os dois entram no spike no mesmo recorte. Fine-tuning de OCR só se o erro dominante for o caractere, não a caixa ou o movimento. Não tratar o score do detector vezes o score do OCR como probabilidade.

### 6. Registro de modelo

MLflow é Apache-2.0 e é cedo. O Super Admin ainda não versiona artefato binário. Um manifesto (hash, entrada, pré-processamento, métricas, licença, dataset) ao lado do arquivo ONNX num storage privado cobre o MVP. Promoção é uma linha auditada em `platform_audit`, com a versão anterior guardada. Upload de pickle pelo painel fica descartado: a superfície é execução de código.

CVAT é MIT, mas sobe um conjunto próprio de serviços. Para as primeiras centenas de caixas, um roteiro de anotação e um formato versionado no repositório de dados (fora do banco de produção) bastam. CVAT entra quando mais de uma pessoa estiver rotulando ao mesmo tempo.

### 7. Onde processa

| Cenário | Leitura |
|---|---|
| Centralizado, um vídeo ou uma câmera | Adotar até o piloto. Combina com a VPS atual se a GPU for uma máquina à parte, ou com um PC único no ensaio. |
| Edge por checkpoint | Adiar. Só se justifica com uplink medido insuficiente ou com a exigência de continuar lendo durante queda de rede. Aí o spool local segue a mesma ideia da fila do celular, com UUID próprio. |
| Híbrido | É o desenho de F5, não o de agora. |

### 8. Como o modelo chega ao worker

Aprovar no painel um artefato que o CI já construiu, assinou e depositou. O Super Admin escolhe a versão, vê o hash e libera canário. Não recebe arquivo arbitrário do browser na primeira versão. Treino permanece na máquina local de quem tem o dataset autorizado.

## D. Arquitetura recomendada

```text
Operador e admin (apps/web, como hoje)
        |
        v
API Fastify (auth, RLS, eventos, revisão, Wiclax)
        ^
        | candidatos idempotentes, credencial de máquina
        |
Worker Python (processo separado, desligável)
        |
        +-- spike: arquivo de vídeo
        +-- depois: um RTSP lido por FFmpeg/OpenCV
        |
        +-- evidência em disco ou storage privado, só referência opaca

Modo sombra: candidato NÃO entra em app.observations
Promoção humana: cria observação source futura, passa pela revisão já existente
Wiclax continua lendo só observations não invalidadas
```

Limites:

- O worker não abre conexão de escrita no PostgreSQL de negócio e não atualiza resultado.
- A API recusa candidato fora da organização, do evento e do checkpoint da credencial.
- `track_id` é local à câmera e à sessão de stream. A chave idempotente é um UUID gerado no worker para aquele cruzamento, estável em retry.
- Bib ausente ou abaixo da política vira candidato “não identificado”, nunca um peito inventado. Por isso ele não cabe em `observations.bib`, que é obrigatório e numérico.
- Três relógios do candidato: cruzamento estimado, instante observado no frame e recebimento na API. O fuso do evento já existe em `events.timezone`; a API guarda `timestamptz` em UTC.
- Prévia de vídeo, se existir, sai por token curto e não devolve a URL RTSP com senha.
- Flag por organização, evento e checkpoint desliga o processamento e mantém o teclado.

Contrato mínimo, alinhado ao de [16-evolucao-ia.md](16-evolucao-ia.md) e menor que o JSON ilustrativo da RFC:

- identidade: `candidate_id`, organização derivada da credencial, `event_id`, `checkpoint_id`, `camera_id`;
- tempo: `crossing_at`, `observed_at`, `clock_uncertainty_ms`;
- leitura: `bib_candidates` (texto e score), podendo ser lista vazia;
- procedência: `model_version`, `pipeline_version`, `evidence_ref`;
- estado: `suggested` ou `needs_review`. Confirmação e rejeição são atos do admin, gravados como revisão, não como campo que o worker sobrescreve.

Tabela nova prevista, só depois da aprovação desta auditoria: candidatos de visão, câmeras e credenciais de máquina. Evidência grande fica fora da linha. A promoção copia o peito aceito para `observations` por um caminho de serviço, com `source` ampliado numa migration própria. Até lá, o `CHECK (source='manual')` permanece.

A alternativa ainda mais simples, se o spike falhar ou o hardware não existir: não há worker. O operador continua no teclado e a RFC volta para a fase F3 do roadmap, que já exigia dataset e benchmark antes de escolher tecnologia.

## E. Riscos

| Severidade | Fato ou hipótese | Efeito |
|---|---|---|
| Alta, fato | `source` só aceita `manual` e `observations` exige sessão de operador e bib numérico | Integrar “no endpoint atual” ou é impossível ou quebra o contrato de campo. |
| Alta, fato | Wiclax exporta toda observação não invalidada do checkpoint | Candidato gravado cedo demais vira tempo no sistema externo. |
| Alta, hipótese até haver vídeo | Acurácia de bib em pelotão, chuva e oclusão | Sem conjunto rotulado, qualquer modelo é promessa. Já registrado como R07 em [18-riscos-e-decisoes.md](18-riscos-e-decisoes.md). |
| Alta, fato de licença a confirmar na versão | Pacote Ultralytics sob AGPL | Risco de copyleft no SaaS. Não decidir jurídico aqui; não depender do pacote até a licença da versão pinada ser aceita. |
| Alta, pendência | LGPD: imagem de pessoas, base legal, retenção | [11-seguranca-e-privacidade.md](11-seguranca-e-privacidade.md) diz que vídeo não é coletado no MVP e que a política precisa existir antes da coleta. |
| Média, fato | VPS atual não tem GPU na imagem da API | Centralizar inferência nessa imagem degrada a API. Worker é outra máquina ou outro serviço. |
| Média, fato | Voltas e agrupamento dependem da origem e do horário efetivo | Várias câmeras no mesmo ponto, ou câmera mais manual, podem criar voltas duplicadas se a promoção for automática. |
| Média, hipótese | Relógio da câmera versus relógio do servidor | O produto já separa bruto, estimado e recebido porque rede atrasada não é ordem de prova. Câmera sem sincronismo não é cronômetro oficial. |
| Baixa no curto prazo | MediaMTX, CVAT e MLflow | Custo de operação antes do primeiro número lido. Reversíveis se não forem instalados agora. |

Modo sombra é o controle desses riscos: a captura manual, a revisão e o Wiclax seguem iguais enquanto a visão só acumula candidatos.

## F. Plano por sprints

Estimativa relativa, para uma pessoa que já conhece o repositório, mais apoio pontual de quem filma e rotula. Não é prazo. Cada sprint termina com aprovação explícita. Nenhuma altera resultado oficial.

### S0 — Esta auditoria

Entrega: este documento. Aceite: o responsável escolhe simplificar, adiar ou insistir na stack cheia. Sem código.

### S1 — Spike em vídeo gravado

Fora do processo da API. Um roteiro Python, um vídeo real autorizado, baseline de ROI mais OCR e um detector permissivo no mesmo recorte. Métricas da seção G. Aceite: relatório com erros por tipo (caixa, caractere, oclusão, duplicata) e decisão go/no-go. Rollback: apagar o diretório do experimento. Risco: vídeo sem diversidade leva a um go falso.

**Andamento (16/11/2026):** direção simplificada aprovada. Código experimental em `experiments/vision-spike/`, critérios em `CRITERIOS.md`, artefatos no D:, relatório em [58-relatorio-s1-vision-spike.md](58-relatorio-s1-vision-spike.md). S1 permanece incompleta até vídeo autorizado + medições.

### S2 — Contrato e credencial, ainda sem câmera ao vivo

Migration aditiva: câmera desligável, credencial de máquina, tabela de candidatos. `observations` intacta. Testes de isolamento entre organizações e de idempotência. Aceite: candidato repetido não duplica; operador de campo não lê evidência de outra organização; suíte atual de captura continua verde. Rollback: migration seguinte só desliga a flag, sem apagar histórico se já houver linha.

### S3 — Um worker, uma fonte

Arquivo ou um RTSP direto. POST do contrato da S2. Reconexão com backoff e lacuna registrada, sem fabricar passagem. Aceite: queda da câmera não altera `observations` nem o processo da API. Rollback: parar o container do worker.

### S4 — Revisão no painel atual

Lista de candidatos no checkpoint, correção de peito com motivo, promoção explícita para observação. Wiclax só vê a observação promovida. Aceite: promover duas vezes não cria duas passagens; rejeitar não apaga o candidato; teste de integração cobre o caminho. Rollback: esconder a ação de promover.

### S5 — Piloto sombra

Uma prova, uma câmera, em paralelo ao teclado. Comparar com a referência manual. Aceite: métricas da seção G publicadas por cenário; nenhum candidato não promovido no CSV oficial nem no Wiclax. Rollback: desligar a câmera pela flag.

### S6 — Registro e publicação de modelo (atualizado 16/11/2026)

Manifesto, hash, aprovação no Super Admin, canário num checkpoint de ensaio, versão anterior preservada. Sem pickle e sem treino no worker. Aceite: artefato com hash errado não publica; rollback de modelo não reescreve candidato antigo.

**Atualização de produto:** anotação e treino rotineiros passam a ser **visuais** via CVAT Community + ClearML (Agent na GPU local); o Super Admin permanece a autoridade de publicação no TempoGo. Detalhe e plano incremental em [59-mlops-visual-cvat-clearml.md](59-mlops-visual-cvat-clearml.md). MLflow não é adotado neste desenho. A S1 **não** depende de CVAT/ClearML.

### S7 — Aceitação automática, só se a S5 passar

Política por checkpoint: limiar, formato do peito do evento, janela de duplicata. Abaixo do limiar, continua revisão. Aceite: os limiares foram fixados num conjunto que não serviu para ajustar o modelo; correção humana não é sobrescrita por inferência nova. Rollback: a flag volta tudo para revisão.

### S8 — Escala condicionada

Segunda câmera, prévia, MediaMTX se dois consumidores precisarem do mesmo RTSP, edge se a rede medida exigir. Não faz parte do compromisso da S1.

Arquivos previstos quando a implementação for autorizada, não agora: migration nova em `apps/api/migrations/`, módulo de ingestão ao lado de `capture.ts` sem reutilizar o corpo manual, tela no painel de checkpoint, worker em diretório próprio com imagem Docker separada, testes em `tests/integration/`. O teclado em `apps/web` e a ponte em `wiclax-bridge.ts` não mudam de comportamento até a promoção da S4.

## G. Prova de conceito mínima

Precisa de um vídeo em que alguém independente anote o peito e o instante de cruzamento. Sem isso o spike não decide.

Medir, sem meta inventada:

- exact-match do texto, preservando zeros à esquerda;
- passagem recuperada versus cruzamento anotado;
- duplicata e troca de identidade;
- erro de tempo contra o relógio de referência, se ele existir e tiver precisão conhecida;
- latência e uso de CPU/GPU na máquina do ensaio.

O go exige que o erro dominante seja corrigível (luz, posição, ROI) e que a taxa de revisão caiba na operação do checkpoint. Um no-go honesto é resultado válido: a câmera fica fora e o manual continua. As hipóteses numéricas de [16-evolucao-ia.md](16-evolucao-ia.md) (precisão, recall, p95) continuam hipóteses para discutir antes de um piloto automático; não são aceite desta S1.

## H. O que ainda bloqueia o desenho final

Estas quatro respostas mudam o desenho. As demais perguntas da RFC podem esperar a S1.

1. A primeira fonte será um arquivo e, depois, qual câmera: IP com RTSP alcançável pelo worker, ou outra. Quantas simultâneas no primeiro piloto. Sem isso a S3 não escolhe ingestão.
2. O uso é apoio operacional com revisão, ou tempo que pode seguir para o Wiclax e para classificação. A S7 só existe no segundo caso, e só com tolerância de erro definida.
3. Há vídeo autorizado para o spike, e qual retenção de frames. Sem base legal a S1 não copia imagem para dataset.
4. Onde roda o worker no ensaio (PC local com ou sem GPU, ou máquina separada da VPS) e quem pode aprovar um modelo. Isso define se a S6 é um diretório local ou um storage da plataforma.

## Tecnologias

| Tecnologia | Decisão | Motivo |
|---|---|---|
| API Fastify, PostgreSQL, painel React, revisão, RLS | Adotar (já existe) | Autoridade de domínio. |
| Worker Python separado | Adotar depois da S1 | Isola vídeo da API. |
| FFmpeg ou OpenCV para um arquivo e, depois, um RTSP | Testar | Pipeline mínimo de decode. |
| ROI fixa + OCR como baseline | Testar na S1 | Controle barato antes de treinar detector. |
| Detector ONNX de licença permissiva | Testar na S1 | Evita dependência AGPL até decisão explícita. |
| ByteTrack | Testar se o baseline perder o corredor entre frames | MIT no repositório original; track não é atleta. |
| PaddleOCR e EasyOCR | Testar no mesmo recorte | Apache-2.0; escolher um depois da medição. |
| ONNX Runtime | Adotar no worker quando houver modelo | MIT; formato de inferência, não de treino. |
| Manifesto + hash + auditoria da plataforma | Adotar na S6 | Autoridade de publicação no produto. |
| CVAT Community | Adotar após go da S1 | MIT; anotação visual. Ver doc 59. |
| ClearML Server + Agent | Adotar após go da S1 | UI/treino visual; Server SSPL só uso interno. Ver doc 59. |
| MLflow | Descartar neste desenho | Evita duplicar ClearML. |
| Ultralytics como biblioteca do serviço | Descartar até licença aceita | AGPL na linha atual do pacote. |
| BoT-SORT com aparência | Descartar no primeiro desenho | Aproxima identificação pela imagem da pessoa. |
| MediaMTX | Adiar | MIT, útil com vários consumidores; excesso para um leitor. |
| WebRTC no celular do checkpoint | Adiar | Conflita com a operação offline já entregue. |
| FastAPI público do worker | Adiar | O POST na API atual basta. |
| S3 ou MinIO | Adiar até haver evidência real | Disco/storage privado no ensaio; depois alinhar a ClearML/CVAT. |
| Treino online a partir da correção | Descartar nesta fase | A RFC e o plano de IA já excluem isso. |
| Reconhecimento facial | Descartar | Fora de escopo confirmado. |
| Edge, fila distribuída, Kubernetes | Adiar | Condicionados a volume, como na arquitetura atual. |

## Próximo passo

Concluir a S1 com vídeo real. Em paralelo, a proposta MLOps visual está em [59-mlops-visual-cvat-clearml.md](59-mlops-visual-cvat-clearml.md) — instalação de CVAT/ClearML só após go da S1 e aprovação explícita da fase S1b.
