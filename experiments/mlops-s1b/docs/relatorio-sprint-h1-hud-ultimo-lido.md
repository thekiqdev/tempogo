# Relatório — Sprint H1 (HUD último lido)

Data: 2026-12-01.  
Bloco: **H** (fecho campo telemóvel), antes de G.

## Objectivo

HUD da câmara de campo mostra o **último bib real** da lista de candidatos, de forma **persistente** (sem flash/mock de 2,5 s).

## Feito

| ID | Tarefa | Estado |
|---|---|---|
| H1.1 | Remover `flashBib` + timeout | feito |
| H1.2 | HUD = `items[0].effective_bib` (ou bib); “—” se vazio | feito |
| H1.3 | Label “Último lido” + estilo vazio | feito |
| H1.4 | Runbook campo actualizado | feito |

## Critério de pronto

- [x] HUD permanente no preview  
- [x] Valor = último candidato do posto (mesma ordem da API)  
- [x] Sem leitura → “—”  

## Próximo

**H2** — estado do job (`queued` / `running` / `succeeded` / `failed`) no telemóvel.
