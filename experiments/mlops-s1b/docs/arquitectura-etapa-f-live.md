# Arquitectura — Etapa F (Live / câmara)

Data: 2026-11-30 (realinhado).  
Sprint: **F1** (desenho + correcção de modelo).  
Roadmap: [plano-etapas-pos-sombra-e2e.md](plano-etapas-pos-sombra-e2e.md).  
Política promoção: [politica-promocao-visao-sombra.md](politica-promocao-visao-sombra.md).

**Go:** F2/F3 só com aceite explícito após este desenho.

---

## 0. Correcção de modelo (obrigatória)

**Errado (F1 inicial):** `capture_mode` no checkpoint (posto = humano *ou* câmara).  
**Correcto:** o checkpoint é só o **posto** (largada/intermediário/chegada).  
A câmara é um **acesso** dentro do posto — como um telemóvel de operador.

No mesmo checkpoint podem coexistir:

- 1+ acessos **humanos** (`access_kind=human`) → `observations` manuais  
- 1+ acessos **câmara/IA** (`access_kind=vision_camera`) → candidatos sombra (e, no futuro, fusão)

`checkpoints.capture_mode` ficou **deprecated** (migration 027); a API/UI deixam de o usar. Ver migration `028_checkpoint_access_kind.sql`.

---

## 1. Objectivo

Stream contínuo ligado a um **acesso câmara** do checkpoint → mesmos `vision_candidates` que a Visão já revê.

Ainda **não** é passagem oficial automática nem Wiclax.

---

## 2. Acessos no checkpoint

| `access_kind` | UI | Comportamento |
|---|---|---|
| `human` | Aparelho / operador | Login campo → `observations` `source=manual` (hoje) |
| `vision_camera` | Câmara (IA / sombra) | **Mesmo link/código** → página de câmara no telemóvel; chunks → job sombra |

Regras:

1. `kind` do posto e lista de acessos são ortogonais.  
2. Vários humanos + várias câmaras no **mesmo** posto são válidos.  
3. Kill switch: revogar acesso câmara **ou** desligar sombra no evento **ou** parar worker — sem derrubar acessos humanos.  
4. Login `/field` **aceita** ambos os tipos; `access_kind` escolhe a UI (manual vs câmara).

### Agrupamento / 1º horário (regra-alvo de produto)

Quando humano e IA mandam o **mesmo bib** no **mesmo checkpoint**:

1. Guardar todas as evidências (observation manual e/ou candidato / draft).  
2. Para o **tempo oficial do posto** (fase oficial futura): usar o **primeiro** instante de envio/captura entre fontes aceites (`min(raw_captured_at)` / política alinhada ao relógio de prova).  
3. Até lá: Visão continua sombra; E2 `vision_draft` ≠ Wiclax; duplicados manuais continuam com `possible_duplicate`.  
4. Implementação da fusão oficial = sprint dedicado pós-go (não F2 sombra).

---

## 3. Arquitectura proposta (F2)

```
Checkpoint (posto)
 ├── acesso human (código campo)
 └── acesso vision_camera (id + label)
              │
┌─────────────┴───┐     RTSP/WebRTC      ┌──────────────────┐
│ Câmara /        │ ───────────────────► │ MediaMTX (opc.)  │
│ telemóvel       │                      └────────┬─────────┘
└─────────────────┘                               │
                                         ┌────────▼─────────┐
                                         │ Worker visão     │
                                         │ --stream +       │
                                         │ access_id / cp   │
                                         └────────┬─────────┘
                                                  │ POST Bearer
                                         ┌────────▼─────────┐
                                         │ vision_candidates│
                                         │ (mesmo checkpoint│
                                         │  que o humano)   │
                                         └────────┬─────────┘
                                                  │
                                         ┌────────▼─────────┐
                                         │ Visão + E2       │
                                         └──────────────────┘
```

### Componentes

| Peça | Papel |
|---|---|
| Acesso `vision_camera` | Identidade da fonte no posto |
| MediaMTX / URL | Relaying (opcional no piloto) |
| Worker | Stream → FRCNN+OCR → POST candidatos |
| API | Ingest valida checkpoint activo; F2 pode exigir acesso câmara activo |
| Visão | Revisão; promoção E2 com flag |

URL de stream: F2 (env/local ou coluna futura no credential) — não bloqueia F1.

---

## 4. Riscos e mitigações

| Risco | Mitigação |
|---|---|
| NAT / firewall | LAN + MediaMTX; ensaio local primeiro |
| GPU / latência | Limitar FPS; 1 stream/worker no piloto |
| Relógio vs 1º horário | Guardar wall + stream time; fusão oficial só com política de relógio |
| Humano + IA no mesmo bib | Regra §2; não auto-Wiclax |
| Login campo com credencial câmara | Bloqueado na API |
| Oficial prematuro | Sombra até go; bridge só `manual` |

**Piloto F2:** LAN, 1 acesso câmara, sombra, kill switch testado.

---

## 5. Sequência

| Sprint | Entrega |
|---|---|
| **F1** | Doc realinhado + `access_kind` + UI nos acessos; `capture_mode` fora da UX |
| **F2** | Worker stream → candidatos; amarrar a acesso `vision_camera` |
| **F3** | Piloto + go/no-go |
| **Pós-go** | Fusão oficial “1º horário” humano+IA (se aprovado) |

---

## 6. Critérios F1 (após realinhamento)

| ID | Critério |
|---|---|
| F1.1 | Doc cobre MediaMTX / telemóvel / RTSP |
| F1.2 | Riscos + regra de 1º horário documentados |
| F1.3 | Câmara = acesso (`access_kind`); UI em Acessos do checkpoint |

---

## 7. Fora de F1

- RTSP real  
- Fusão oficial 1º horário em código  
- `camera_official` / Wiclax automático  
