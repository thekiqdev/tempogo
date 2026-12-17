# Relatório — Sprint L4 (feedback ao vivo no preview)

Data: 2026-12-02.  
Playbook: [playbook-mvp-live.md](playbook-mvp-live.md).

## Objectivo

O operador **vê o processamento a acontecer** no ecrã da câmara: zona de leitura, HUD a pulsar em nova detecção, meta (conf/track), linha fresca no ranking.

## Feito

| ID | Tarefa | Estado |
|---|---|---|
| L4.1 | API campo devolve `box` (para uso futuro / debug) | feito |
| L4.2 | Zona de leitura + “A processar” no preview live | feito |
| L4.3 | HUD pulsa em novo candidato + idade (“agora / há Ns”) | feito |
| L4.4 | Ranking `is-fresh` + poll mais rápido com câmara ligada | feito |

## Nota de desenho

Não desenhamos bbox pixel-a-pixel no preview do telemóvel: as caixas vêm do frame do worker (RTSP) e não mapeiam 1:1 ao `object-fit: cover` do browser. O feedback L4 é **operacional e honesto**.

## Critério de pronto

- [x] Com câmara ligada, UI mostra estado “A processar”  
- [x] Nova leitura anima HUD + linha do ranking  
- [x] Passagens continuam a actualizar  

## MVP Live — estado

| Sprint | Estado |
|---|---|
| L1–L1.2 ranking | feito |
| L2 publish worker | feito |
| L3 WHIP telemóvel | feito |
| L3b MediaMTX/RTSP | feito |
| **L4 feedback** | **feito** |

## Seguinte (fora do MVP live)

Treino / **G1** homolog / **OF1** oficial (go).
