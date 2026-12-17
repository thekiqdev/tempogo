# Sprint F3 — Piloto live sombra

Data: 2026-11-30.  
Playbook: [playbook-etapa-f-sprints.md](playbook-etapa-f-sprints.md).  
Runbook F2: [runbook-sprint-f2-live-sombra.md](runbook-sprint-f2-live-sombra.md).  
Script: `experiments/mlops-s1b/scripts/pilot_live_f3.py`.  
Estado: **ensaio dry-run feito — decisão escrita**.

---

## Resumo

### O que entrou
- Script piloto F3 (envolve `shadow_live`, grava evidência JSON)
- Checklist go/no-go
- Corrida controlada dry-run no vídeo de regressão

### O que ficou de fora
- Ensaio RTSP físico em prova  
- `--publish` contra API neste host (opcional; operador pode repetir)  
- Câmara oficial / Wiclax  

---

## F3.1 — Ensaio controlado

| Item | Valor |
|---|---|
| Fonte | `3m corrida teste.mp4` (simulando stream) |
| Modo | `shadow_live --dry-run` |
| Parâmetros | stride 5, max_frames 16, chunk 8 |
| Run | `live_20261130T184220Z` |
| Evidência | `D:\tempogo-mlops\evidence\s1-real\pilot-f3\pilot_f3_20261130T184211Z.json` |
| Pasta live | `D:\tempogo-mlops\evidence\shadow\live\live_20261130T184220Z\` |

| Métrica | Valor |
|---|---|
| Frames | 16 |
| Candidatos (com bib) | **30** |
| Publish API | 0 (dry-run) |
| Stop | `max-frames` |
| Modelo | `bib-detector-frcnn-mobilenet` |

---

## Checklist

| # | Teste | OK? |
|---|---|---|
| T1 | Piloto dry-run corre e gera evidência | [x] |
| T2 | Candidatos locais / JSONL | [x] (30) |
| T3 | Kill switch documentado (F2) | [x] |
| T4 | Acessos humanos não afectados pelo desenho | [x] |
| T5 | Decisão go/no-go escrita abaixo | [x] |
| T6 | (Opcional) `--publish` + revisão Visão | [ ] operador |

---

## F3.2 — Decisão

| Pergunta | Decisão |
|---|---|
| Continuar **live sombra** em ensaios controlados (LAN / MP4 / 1 câmara)? | **GO** |
| Activar **câmara oficial** (observations / Wiclax automáticos)? | **NO-GO** |
| Exigir MediaMTX em produção agora? | **NO-GO** (opcional depois) |
| Etapa seguinte recomendada | **G** (homologação / runbook) ou repetir F3 com `--publish` + RTSP real |

### Condições do GO sombra
1. Sombra ligada só no evento de ensaio  
2. Acesso `vision_camera` no posto; humanos em paralelo OK  
3. Kill switch testado (desligar sombra) antes de ensaio longo  
4. Sem promoção E2 / Wiclax no piloto  

### Motivo do NO-GO oficial
Pipeline ainda sombra; fusão 1º horário humano+IA não implementada; sem piloto RTSP em campo.

---

## Comando reprodução

```powershell
$env:PYTHONPATH = "C:\CURSOR\cronocheckpoint\experiments\vision-spike\src"
D:\tempogo-vision-spike\.venv\Scripts\python.exe `
  C:\CURSOR\cronocheckpoint\experiments\mlops-s1b\scripts\pilot_live_f3.py `
  --max-frames 24 --stride 5
```

Com API:

```powershell
# TEMPOGO_API_BASE, TOKEN, EVENT_ID, CHECKPOINT_ID, VISION_ACCESS_ID
... pilot_live_f3.py --publish --max-frames 24
```

---

## Próxima etapa

**Etapa G** — homologação e runbook operacional (migrations, Super Admin, ensaio noutro ambiente).  
Opcional em paralelo: F3 com RTSP real + `--publish` quando houver câmara na LAN.
