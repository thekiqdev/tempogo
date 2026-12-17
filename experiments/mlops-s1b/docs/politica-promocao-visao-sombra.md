# Política de promoção — Visão sombra (Etapa E)

Data: 2026-11-30.  
Sprint: **E1**.  
Roadmap: [plano-etapas-pos-sombra-e2e.md](plano-etapas-pos-sombra-e2e.md).  
Playbook: [playbook-etapa-e-sprints.md](playbook-etapa-e-sprints.md).

**Âmbito:** regras *quando* um candidato de visão pode aproximar-se de uma passagem.  
**Fora de âmbito nesta política:** live/câmara (Etapa F), Wiclax automático, retreino (D2).

---

## 1. Princípios (não negociáveis)

| # | Regra |
|---|---|
| P1 | Candidato sombra **≠** `observations` até promoção **explícita** e **flag ligada** (E2). |
| P2 | Aceite humano é **obrigatório** para qualquer caminho de promoção. Auto-aceite por confiança → **proibido**. |
| P3 | Wiclax / bridge **nunca** recebe candidato só por estar `accepted`. |
| P4 | Modelo usado no publish tem de estar **aprovado** no catálogo Super Admin (P5). |
| P5 | Promoção é **audível** (quem, quando, de que candidato, bib efectivo). |

---

## 2. Estados do candidato

Estados actuais em `app.vision_candidates.status`:

```
suggested  →  accepted   (acção Certo ou Corrigir)
           →  rejected   (acção Errado)
```

| Estado | Significado operacional | Pode promover (E2)? |
|---|---|---|
| `suggested` | Publicado pelo worker; **não** revisto | **Não** |
| `accepted` | Humano confirmou; bib efectivo = `COALESCE(reviewed_bib, bib)` | **Só** com flag E2 + acção explícita |
| `rejected` | Humano marcou como errado | **Não** |

Notas:

- `reviewed_bib` preenchido = aceite **corrigido** (ainda `status=accepted`).  
- Não existe estado `promoted` na BD hoje — E2 pode acrescentar coluna/ligação (`promoted_observation_id`) **sem** alterar o significado de `accepted`.  
- Reabrir rejeitado ou “desfazer aceite” → fora de E1; se necessário, sprint UX futuro.

### Diagrama lógico (alvo E)

```
worker POST
    ↓
suggested
    ↓ revisão humana (Visão)
accepted | rejected
    ↓ (só accepted + flag E2 + clique “Promover rascunho”)
rascunho observation (source futuro, ex. vision_shadow)
    ↓ (fora de E — homologação / go)
observation oficial → Wiclax (NÃO nesta etapa)
```

---

## 3. Unidade de revisão vs unidade de promoção

| Conceito | Definição | Regra |
|---|---|---|
| **Hit / frame** | Uma linha em `vision_candidates` | O que o worker grava |
| **Grupo de revisão** | `checkpoint_id` + `track_id` + bib efectivo | Vista Agrupado (B1) |
| **Unidade de promoção** | **1 por** `(event, checkpoint, bib efectivo)` por janela lógica | Evitar N observations do mesmo atleta no mesmo posto |

Regras E1:

1. Revisar preferencialmente em **Agrupado** (um “Certo” no grupo cobre o sentido operacional).  
2. Para **promover** (E2): escolher **um** representante do grupo — tipicamente o hit com maior `conf`, ou o de `t_ms` mediano / primeiro locked — documentado na UI.  
3. Se já existir promoção para o mesmo `(checkpoint, bib)` na mesma sessão/janela → **bloquear** ou marcar `possible_duplicate` (alinhar a `observation_flags`).  
4. Tracks diferentes com o **mesmo** bib no mesmo checkpoint → tratar como possível duplicado; promoção exige confirmação extra (nota obrigatória).

---

## 4. Critérios mínimos para elegível a promoção (E2)

Todos obrigatórios:

| # | Critério |
|---|---|
| C1 | `status = accepted` |
| C2 | Evento com `vision_shadow_enabled = true` (sombra activa) |
| C3 | Feature flag de promoção **ligada** (nome sugerido: `vision_promote_draft_enabled`) |
| C4 | Operador com papel que permita promover (mesmo nível que rever, ou admin evento — a fixar em E2) |
| C5 | Bib efectivo válido (`^[0-9]{1,8}$`) |
| C6 | Checkpoint activo do evento |
| C7 | Sem promoção prévia bem-sucedida para o mesmo grupo (ver §3) |

**Não** são critérios de promoção automática: `conf` alto, `locked`, volume de frames.

---

## 5. Gate de segurança: ainda ≠ observations

Hoje `app.observations.source` só admite `'manual'`. Implicações:

| Afirmação | Estado |
|---|---|
| Aceitar na Visão cria observation? | **Não** (comportamento actual e obrigatório em E1) |
| Export / audit de revisões = passagem? | **Não** |
| E2 “Promover rascunho” | Só com flag; cria observation **rascunho** (provável novo `source`, ex. `vision_draft`) **sem** envio Wiclax |
| Wiclax / live bridge | Continuam a ignorar candidatos e drafts até go explícito pós-E/F/G |

Teste de regressão mental: *se a flag estiver off, zero writes em `observations` vindos da Visão.*

---

## 6. Etapa F — câmara como acesso no checkpoint

Modelo realinhado (F1): o posto continua um checkpoint; a câmara é `access_kind=vision_camera` em `checkpoint_credentials`, ao lado de acessos humanos.

| Acesso | Uso |
|---|---|
| **human** | Manual / chip — fluxo actual |
| **vision_camera** | Stream → candidatos; revisão; promoção só via E |

Fusão humano+IA pelo **1º horário** = regra-alvo de produto (não implementada ainda).  
Ver [arquitectura-etapa-f-live.md](arquitectura-etapa-f-live.md).

---

## 7. Decisões fechadas em E1

| Tema | Decisão |
|---|---|
| Aceite humano obrigatório? | **Sim** |
| 1 promoção por track/grupo? | **1 por (checkpoint, bib)**; grupo B1 é a UX de revisão |
| `accepted` = observation? | **Não** |
| Auto-promoção por conf? | **Não** |
| Próximo código | **E2** atrás de feature flag |

---

## 8. Checklist de leitura (gate E1)

| # | Pergunta | Resposta esperada |
|---|---|---|
| Q1 | Aceitar na Visão grava em `observations`? | Não |
| Q2 | Posso promover `suggested`? | Não |
| Q3 | Wiclax lê candidatos sombra? | Não |
| Q4 | Quantas promotions por bib+checkpoint? | No máximo uma (salvo override documentado) |
| Q5 | Live/câmara está autorizado por E1? | Não — Etapa F |
