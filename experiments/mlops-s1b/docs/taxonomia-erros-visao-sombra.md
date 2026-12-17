# Taxonomia de erros — visão sombra (Etapa D)

Usar na classificação manual de **Rejeitados** e **Corrigidos** (export CSV/JSONL da aba Visão).

| Código | Nome | Descrição | Acção típica |
|---|---|---|---|
| `CORRECT` | Aceite correcto | Humano confirmou o bib | Nenhuma |
| `OCR_DIGIT` | Erro de dígito / OCR | Bib quase certo (ex. `0872`↔`1872`) | Mais crops / OCR / pós-processamento |
| `FALSE_BIB` | Bib inventado | Número que não existe no vídeo/GT | Detector / limiar / dados |
| `WRONG_ATHLETE` | Atleta / track errado | Caixa noutro peito ou troca de track | Tracker / associação |
| `OCCLUSION` | Oclusão / ângulo | Peito tapado, de lado, longe | Dados difíceis / não forçar leitura |
| `BLUR_MOTION` | Blur / motion | Imagem ilegível | Ignorar frame / hold |
| `DUP_NOISE` | Ruído de repetição | Mesmo bib×N frames (não é “erro de modelo”) | UX agregação (já B1) / dedupe futuro |
| `OTHER` | Outro | Não encaixa | Notar em texto livre |

## Como etiquetar (amostra D1)

1. Export **CSV (revistos)** na Visão  
2. Para cada linha `rejected` ou com `reviewed_bib` preenchido, acrescentar coluna `error_code`  
3. Correr `diagnose_vision_reviews.py`  
4. Preencher top falhas no [relatorio-sprint-d1](relatorio-sprint-d1-diagnostico-revisoes.md)  

Mínimo sugerido: **20** rejeitados/corrigidos etiquetados (ou todos, se forem menos).
