# Sprint F1 — Desenho live + modo no checkpoint

Data: 2026-11-30.  
Playbook: [playbook-etapa-f-sprints.md](playbook-etapa-f-sprints.md).  
Arquitectura: [arquitectura-etapa-f-live.md](arquitectura-etapa-f-live.md).  
Estado: **superseded** — ver [relatorio-sprint-f1-realinhamento-acesso.md](relatorio-sprint-f1-realinhamento-acesso.md) (câmara = acesso, não `capture_mode`).

---

## Resumo

### O que entrou
- Doc de arquitectura (MediaMTX / telemóvel / RTSP) e tabela de riscos
- Migration `027_checkpoint_capture_mode.sql`: `human` | `camera_shadow` | `camera_official`
- API create/patch checkpoint com `capture_mode`
- UI no formulário de checkpoint + etiqueta na lista
- Playbook Etapa F

### O que ficou de fora
- Consumo RTSP / worker `--stream` (F2)
- MediaMTX no compose
- Runtime `camera_official` → observations / Wiclax

---

## Testes (gate)

| # | Teste | OK? |
|---|---|---|
| T1 | Ler arquitectura §1–4 | [ ] |
| T2 | Aceitar riscos do piloto F2 (LAN, sombra, kill switch) | [ ] |
| T3 | Migrar `027` | [x] |
| T4 | Criar/editar checkpoint com **Câmara (sombra)** e ver na lista | [ ] |
| T5 | `camera_official` mostra aviso de reservado | [ ] |
| T6 | Decisão: **go F2** / adiar F2 | [ ] |

Notas:

```
(preencher)
Decisão: go F2 / adiar
```

---

## Próxima etapa

**F2** só com go: worker stream → candidatos; validar `capture_mode` no ingest; kill switch.

Sem go: manter upload C1 + revisão; Etapa G (homolog) possível em paralelo leve.
