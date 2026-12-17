# Sprint F2 — Protótipo live sombra

Data: 2026-11-30.  
Playbook: [playbook-etapa-f-sprints.md](playbook-etapa-f-sprints.md).  
Runbook: [runbook-sprint-f2-live-sombra.md](runbook-sprint-f2-live-sombra.md).  
Estado: **código pronto — gate de ensaio**.

---

## Resumo

### O que entrou
- Worker `python -m vision_spike.shadow_live` (stream/RTSP ou MP4) com publish em chunks
- `access_id` nos candidatos; API valida `vision_camera` activo no checkpoint
- `GET …/live-status` (kill_switch + lista de acessos câmara)
- Kill switch: sombra off / sinal / `--stop-file`
- UI Acessos: copia `access_id` para câmaras
- `open_capture` no `video.py` (ficheiro ou URL)

### O que ficou de fora
- MediaMTX no compose  
- Overlay contínuo na Visão  
- Fusão oficial 1º horário  
- F3 piloto formal em prova  

---

## Testes (gate)

| # | Teste | OK? |
|---|---|---|
| T1 | Integração: live-status + access_id | [x] |
| T2 | Criar acesso Câmara (IA) e copiar access_id | [ ] (manual) |
| T3 | `shadow_live --dry-run` com MP4 de regressão | [ ] (manual) |
| T4 | `shadow_live` com sombra on → candidatos na Visão | [ ] (manual) |
| T5 | Desligar sombra → worker para (kill switch) | [ ] (manual; API kill_switch [x]) |
| T6 | access_id humano rejeitado na API | [x] |

---

## Próxima etapa

**F3** — ensaio controlado + relatório go/no-go produção live (só com go explícito).
