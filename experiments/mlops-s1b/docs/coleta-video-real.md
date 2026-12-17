# Requisitos de coleta — vídeo real autorizado (S1)

Sem este material a S1 **não conclui**. Dados sintéticos da S1b **não** contam como precisão real.

## 1. Autorização e LGPD

Antes de copiar qualquer arquivo para o PC de ensaio:

| Campo | Obrigatório |
|---|---|
| Organizador / titular do evento | sim |
| Autorização escrita para uso em ensaio de IA (não produção) | sim |
| Finalidade: reconhecimento de **número de peito** (não identidade facial) | sim |
| Prazo de retenção e data de apagar | sim |
| Quem pode acessar (lista nominal) | sim |
| Proibição de publicação / redes sociais | sim |

Registar em `D:\tempogo-vision-spike\data\videos\<evento>\authorization.md` (fora do git).

## 2. Especificação técnica do vídeo

| Preferência | Valor |
|---|---|
| Formato | MP4 (H.264) ou MOV |
| Resolução | ≥ 1280×720; ideal 1920×1080 |
| FPS | ≥ 25 (anotar o valor real) |
| Duração útil | ≥ 2–5 min com vários cruzamentos |
| Ponto de vista | lateral ao checkpoint, peito legível |
| Iluminação | luz estável; evitar contraluz forte no peito |
| Estabilização | câmera fixa (tripé); sem zoom contínuo |
| Áudio | irrelevante; pode omitir |

Evitar: faces em close como alvo; zoom digital extremo; peitos ilegíveis na maioria dos frames.

## 3. Ground truth de cruzamentos

Arquivo: `D:\tempogo-vision-spike\ground_truth\cruzamentos.jsonl`

```json
{"crossing_id":"gt-001","bib":"0142","crossing_at_ms":18320,"notes":"opcional"}
```

- `bib` sempre **string** (zeros à esquerda).
- `crossing_at_ms` relativo ao **início do arquivo**.
- Anotar de forma independente da leitura da IA (não “corrigir” o GT pelo OCR).

Mínimo recomendado para decisão go/no-go: **≥ 30 cruzamentos** com peito visível; ideal ≥ 50.

## 4. Onde colocar os ficheiros

```text
D:\tempogo-vision-spike\
  data\videos\<evento>\
    authorization.md
    raw\<arquivo>.mp4
  ground_truth\cruzamentos.jsonl
  config.yaml          # aponta video + GT + ROI
```

Não colocar vídeos de pessoas no repositório git nem no banco de produção.

## 5. Depois da cópia

1. Abrir CVAT → importar vídeo (procedimento visual).
2. Anotar caixas `bib` + `number` nos frames chave (ground truth espacial).
3. Exportar COCO → validar → ClearML Data (versão).
4. Correr spike S1 (`roi_paddle` / `roi_easy` / person_*) no **mesmo** vídeo + GT de cruzamentos.
5. Preencher `doc/58-relatorio-s1-vision-spike.md` só com métricas medidas.
