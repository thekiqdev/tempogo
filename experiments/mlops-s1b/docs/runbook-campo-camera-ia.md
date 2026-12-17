# Runbook — Acesso câmara no telemóvel (mesmo link)

Data: 2026-11-30.

## Fluxo

1. Admin → Checkpoint → **Acessos** → Novo → tipo **Câmara (IA)**  
2. Copiar **código** ou **link** (cartão na lista = mesmo link do humano)  
3. No telemóvel: abrir link / `/checkpoint` + código + nome  
4. Abre ecrã com o **mesmo UX** do operador (header/status); zona central = câmara  
5. Admin liga **sombra** na Visão  
6. **Abrir câmara** → preview (~70%) + **Passagens** (~30%) — L1–L1.2 + **L4** (zona de leitura / HUD a pulsar)  
   - Com módulo **Visão live** activo (Plataforma → Configurações → Módulos): **stream L3** — [runbook-mvp-live-l3.md](runbook-mvp-live-l3.md)  
   - Sem módulo: legado envia trechos (~8 s)  



7. HUD **Último lido** = bib mais recente (persistente; “—” se vazio) — H1  
8. Status do **job**: Na fila / A processar / Processado / Falhou — H2  
9. Separador **leituras** (botão no status) mantém detalhe agregado por bib  

Humano e câmara podem coexistir no **mesmo** posto.

## Kill switch

Desligar sombra no evento → novos chunks falham; lista deixa de crescer.

## Notas

- Leituras = `vision_candidates` (sombra), não Wiclax  
- Worker live L2: [runbook-mvp-live-l2.md](runbook-mvp-live-l2.md) (`shadow_live --publish` no PC)  
- Requer `VISION_PYTHON_EXE` / runtime C1 no servidor para processar chunks  

## Ensaio H3 (regressão)

```powershell
node --env-file=.env --import tsx --test tests/integration/vision-field-h3.test.ts
```

Evidência: `D:\tempogo-mlops\evidence\s1-real\pilot-h3\`.  
Relatório: [relatorio-sprint-h3-e2e-campo.md](relatorio-sprint-h3-e2e-campo.md).
