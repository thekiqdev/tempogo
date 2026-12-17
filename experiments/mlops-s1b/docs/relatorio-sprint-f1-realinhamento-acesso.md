# F1 correcção — Câmara como acesso (não modo do posto)

Data: 2026-11-30.  
Arquitectura: [arquitectura-etapa-f-live.md](arquitectura-etapa-f-live.md).  
Playbook: [playbook-etapa-f-sprints.md](playbook-etapa-f-sprints.md).

---

## Resumo

### Problema
F1 inicial pôs `capture_mode` no checkpoint (humano **ou** câmara). O produto correcto: **mesmo posto**, vários acessos (humano + IA), fusão futura pelo **1º horário**.

### O que mudou
- Migration `028_checkpoint_access_kind.sql`: `access_kind` em `checkpoint_credentials` (`human` | `vision_camera`)
- `capture_mode` no checkpoint: **deprecated** (coluna fica; API/UI deixam de usar)
- UI **Acessos**: escolher tipo Humano / Câmara (IA)
- Login campo rejeita `vision_camera` (`VISION_CAMERA_ACCESS`)
- Doc F1 reescrito com regra de agregação / 1º horário (alvo pós-go)

### O que ainda não está
- Worker live amarrado ao acesso (F2)
- Fusão oficial humano+IA no código

---

## Testes (gate)

| # | Teste | OK? |
|---|---|---|
| T1 | Migrar `028` | [x] |
| T2 | Formulário de checkpoint **sem** selecção humano/câmara | [ ] |
| T3 | Acessos → Novo → **Câmara (IA)** → aparece na lista com badge | [ ] |
| T4 | Código de acesso câmara **não** entra na tela do operador | [ ] |
| T5 | Mesmo checkpoint com 1 humano + 1 câmara activos | [ ] |
| T6 | Arquitectura §0–2 lida; go F2 ainda explícito | [ ] |

---

## Próxima etapa

**F2** (com go): stream → candidatos no `checkpoint_id` do acesso `vision_camera`.  
Fusão 1º horário = sprint próprio após go oficial.
