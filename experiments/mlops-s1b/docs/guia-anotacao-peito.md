# Guia de anotação — número de peito (bib)

Uso no **CVAT Community**. Alinhado às regras TempoGo: peito como texto de 1 a 8 dígitos, zeros à esquerda significativos (`0142` ≠ `142`).

## Label / atributos

| Campo | Valor |
|---|---|
| Label principal | `bib` (caixa / rectangle) |
| Atributo texto | `number` (string) |
| Regex | `^[0-9]{1,8}$` |
| Idioma | dígitos arábicos apenas nesta fase |

Não criar label facial, corpo inteiro como identidade, nem atributos biométricos.

## Como desenhar

1. Caixa **apertada no retângulo do número** (placa/peito), não na pessoa inteira.
2. Se o peito estiver parcialmente ocluso, anotar só a parte legível e marcar atributo opcional `occluded=true` se o projeto tiver o campo.
3. Um peito ilegível: **não inventar** dígitos. Usar tag `unreadable` ou deixar sem `number` conforme política da tarefa.
4. Vários atletas no frame: uma caixa por peito visível.
5. Manter o texto exatamente como impresso, incluindo zeros à esquerda.

## Correção

- Erro de dígito: editar o atributo `number` na UI do CVAT (revisão).
- Caixa deslocada: ajustar vértices; não criar segunda caixa duplicada sem invalidar a anterior.
- Export deve passar em `scripts/validate_coco_bib.py` antes do ClearML Data.

## Fora de escopo da anotação

- Linha de chegada / timing oficial (isso é domínio TempoGo / S1 métricas de cruzamento).
- Identidade do atleta além do número.
- Treino automático a partir da correção no painel de passagens.
