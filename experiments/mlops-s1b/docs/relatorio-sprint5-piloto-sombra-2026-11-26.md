# Sprint 5 — Piloto sombra (vídeos gravados)

Data: 2026-11-26.  
Plano: [plano-sprints-sombra-tempogo.md](plano-sprints-sombra-tempogo.md).  
Script: `experiments/mlops-s1b/scripts/pilot_shadow_s5.py`.

## Decisão (S5.3)

**Continuar sombra** — circuito local (vídeo → candidatos + lock) validado no vídeo de regressão.  

**Não** promover a observação/Wiclax.  
**Não** “voltar a dados” como bloqueio: exact-match S1 continua 0,675, mas o piloto confirma recall visual e lock úteis para revisão humana.

E2E API+UI (POST + aba Visão + Super Admin aprovar) fica **pendente** de Postgres de teste (`:55432` offline neste run).

## S5.1 — Corrida

| Item | Valor |
|---|---|
| Vídeo | `3m corrida teste.mp4` (regressão) |
| Parâmetros | stride 5, max_frames 40, track+lock |
| Pasta | `D:\tempogo-mlops\evidence\shadow\shadow_20261126T182926Z\` |
| JSON piloto | `D:\tempogo-mlops\evidence\s1-real\pilot-s5\pilot_20261126T182926Z.json` |

## S5.2 — Contagens (janela do piloto)

| Métrica | Valor |
|---|---|
| Frames | 40 |
| Detecções | 75 |
| Candidatos (com bib) | **52** |
| Locked | **50** |
| Held | 7 |
| Bibs únicos | 10 |
| Bibs que existem no GT cruzamentos | **5** (`1506`, `2233`, `3418`, `3708`, `6507`) |
| Bibs fora do GT (nesta janela) | 5 (ex. `1872`, `0872`) |
| Captura manual / Wiclax | **intactos** (só ficheiros locais) |

Top bibs: 3708 (13), 6507 (10), 1872 (6), 1506 (5), 2233 (5), 3418 (5).

### Revisão humana (API)
Não executada neste host (DB off). Checklist quando a API estiver up:

1. Migrations 022–024  
2. `/plataforma/modelos` — registar + aprovar `bib-detector-frcnn-mobilenet`  
3. Flag sombra no evento + worker token  
4. `shadow_publish` **sem** `--dry-run`  
5. Aba **Visão** — aceitar/rejeitar amostra  
6. Confirmar `observations` count = 0  

## Bugs / notas

| Nota | Severidade |
|---|---|
| Postgres teste offline → e2e adiado | ops |
| Janela 40 frames ≠ cobertura total do GT (63 bibs) | esperado |
| `0872` vs possível `1872` — OCR residual | médio (revisão humana) |
| Lock activo (50/52) — oclusões menos “saltam” de número | positivo |

## Próximo após este plano

- Completar e2e quando DB/API de teste estiver disponível  
- Sprint L (live) **não** autorizado por este piloto  
- Melhoria de dados S1 continua opcional em paralelo  

## Comando reprodução

```powershell
$env:PYTHONPATH = "C:\CURSOR\cronocheckpoint\experiments\vision-spike\src"
D:\tempogo-vision-spike\.venv\Scripts\python.exe `
  C:\CURSOR\cronocheckpoint\experiments\mlops-s1b\scripts\pilot_shadow_s5.py `
  --max-frames 40 --stride 5
```
