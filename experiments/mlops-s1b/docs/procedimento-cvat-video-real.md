# Procedimento visual — importar e anotar vídeo real no CVAT

Pré-requisito: CVAT em http://127.0.0.1:8082 (parar ClearML antes, se a RAM estiver justa).  
Labels: ver [guia-anotacao-peito.md](guia-anotacao-peito.md).

## 1. Criar / abrir projeto

1. Login no CVAT.
2. **Projects → +** (ou abrir `TempoGo S1b Bib …` e criar tarefa nova).
3. Label: `bib` (rectangle) + atributo texto `number` (string, regex `^[0-9]{1,8}$`).

## 2. Importar vídeo

1. **Tasks → +**.
2. Nome: `real_<evento>_<data>` (ex.: `real_corridaX_2026-11-20`).
3. Anexar o ficheiro de `D:\tempogo-vision-spike\data\videos\<evento>\raw\`.
4. Qualidade de imagem ≥ 70; aguardar processamento (Requests).
5. Abrir o job → confirmar que o scrubber percorre o vídeo.

## 3. Anotar ground truth espacial

1. Avançar frame a frame (ou com stride) nos cruzamentos conhecidos.
2. Desenhar caixa **apertada no peito**.
3. Preencher `number` exatamente como impresso (ex. `0142`).
4. Corrigir erros na revisão; não inventar dígitos ilegíveis.

Opcional: exportar frames chave para o spike se o vídeo for muito longo (task só com subset).

## 4. Exportar dataset

1. Task → **Actions → Export task dataset**.
2. Formato **COCO 1.0**, com imagens.
3. Guardar em `D:\tempogo-mlops\datasets\exports\<nome>\` (descompactar).
4. Na UI ClearML (após subir o stack): job/Agent **validate_and_publish_dataset** ou script único `publish_cvat_dataset_clearml.py` executado **pelo Agent** — o operador só clica Enqueue.

## 5. Ligação ao spike S1 (cruzamentos)

A anotação CVAT (caixas) e o JSONL de cruzamentos (`crossing_at_ms`) são complementares:

| Artefacto | Serve para |
|---|---|
| COCO do CVAT | treino/avaliação de **localização** do peito; OCR em crop |
| `cruzamentos.jsonl` | métricas S1 de **passagem** (exact-match, recall, tempo) |

Ambos devem referir o **mesmo** vídeo autorizado.
