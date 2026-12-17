# Treino pela interface ClearML (sem scripts manuais no dia a dia)

## Resposta direta

**Sim** — depois da instalação única do Agent e da publicação de um experimento template + dataset versionado, o operador consegue:

1. Abrir http://127.0.0.1:8083  
2. Ir ao projeto `TempoGo/S1b`  
3. **Clone** do experimento `train_bib_from_dataset`  
4. (Opcional) editar hiperparâmetros `dataset_id` / `dataset_name` / `epochs`  
5. **Enqueue** na fila `default`  
6. Acompanhar logs, scalars, artefatos e manifesto na UI  

O Agent executa o código; o terminal **não** é necessário a cada treino.

## Pré-requisitos (uma vez)

| Item | Estado |
|---|---|
| ClearML Server localhost | S1b |
| Credenciais em `D:\tempogo-mlops\config\clearml.conf` | S1b |
| Agent: `clearml-agent daemon --queue default` | S1b |
| Dataset no ClearML Data (versão) | `publish_cvat_dataset_clearml.py` via Agent/UI |
| Experimento template registado | `train_bib_from_dataset.py` (Task.init uma vez) |

## Origem do dataset

O template chama `Dataset.get(...)` e grava no manifesto:

- `dataset_id`, `dataset_name`, `dataset_project`, `local_copy`, `version`

Assim cada modelo treinado fica ligado à versão dos dados.

## Limitações atuais

- O template ainda usa rede **toy**; após S1 com vídeo real, troca-se o modelo mantendo o mesmo fluxo UI.
- Enquanto o script não estiver no Git remoto, o Agent deve usar **caminho local** do entrypoint (como na S1b) ou o repositório deve incluir `experiments/mlops-s1b`.
- CVAT e ClearML em simultâneo podem esgotar a RAM — operar em sequência.
