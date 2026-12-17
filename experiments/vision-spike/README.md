# Vision Spike S1 — isolado do TempoGo

Ambiente experimental para ler número de peito em **vídeo gravado**. Não altera API, web, migrations, observações nem Wiclax.

Critérios de comparação: [CRITERIOS.md](CRITERIOS.md). Licenças: [LICENCAS.md](LICENCAS.md). Plano: [doc/57-auditoria-visao-computacional.md](../../doc/57-auditoria-visao-computacional.md).

## Layout

| Onde | Conteúdo |
|---|---|
| `experiments/vision-spike/` (este diretório) | Código, critérios, testes unitários |
| `D:\tempogo-vision-spike\` | venv, vídeos, modelos, evidências, relatórios |

O disco C: do ambiente de ensaio tinha ~5,5 GB livres; artefatos pesados ficam no D: (~61 GB livres).

## Preparação (uma vez)

```powershell
powershell -ExecutionPolicy Bypass -File experiments\vision-spike\scripts\setup_venv.ps1
D:\tempogo-vision-spike\.venv\Scripts\Activate.ps1
python experiments\vision-spike\scripts\download_easyocr_models.py
python experiments\vision-spike\scripts\download_yolox_onnx.py
```

Coloque o vídeo autorizado em `D:\tempogo-vision-spike\videos\` e a ground truth em `D:\tempogo-vision-spike\ground_truth\cruzamentos.jsonl` (veja o exemplo em `ground_truth/example.jsonl`). Ajuste a ROI em `config.yaml` e habilite os pipelines EasyOCR/`person_yolox_*` quando os pesos estiverem prontos.

**Notas do ambiente de ensaio:** PaddleOCR 3.x foi rejeitado (incompatível); usamos 2.7.3 com stub de `imgaug` para NumPy 2. EasyOCR precisou de download manual por falha SSL. Cache de modelos Paddle pode ir para o perfil do usuário em C: — monitore espaço em disco.

## Execução

```powershell
D:\tempogo-vision-spike\.venv\Scripts\Activate.ps1
$env:PYTHONPATH = "C:\CURSOR\cronocheckpoint\experiments\vision-spike\src"
python -m vision_spike --config D:\tempogo-vision-spike\config.yaml
```

## Demo visual local (Gradio — Etapa 2)

Ensaio com upload/overlay em `http://127.0.0.1:7860` (não é TempoGo):

```powershell
$env:PYTHONPATH = "C:\CURSOR\cronocheckpoint\experiments\vision-spike\src"
D:\tempogo-vision-spike\.venv\Scripts\python.exe -m vision_spike.demo_app
```

Modos: export CVAT `treino_3m` + Paddle; vídeo + ROI; vídeo + HOG pessoa. Saídas em `D:\tempogo-mlops\evidence\s1-real\demo\`.

Saídas em `D:\tempogo-vision-spike\out\reports\` e `out\evidence\`.

## Smoke sintético (não conclui a S1)

```powershell
python experiments\vision-spike\scripts\make_smoke_video.py
# aponte config.yaml para smoke_synthetic.mp4 e smoke.jsonl
python -m vision_spike --config D:\tempogo-vision-spike\config.yaml
```

## Testes unitários (sem vídeo)

```powershell
$env:PYTHONPATH = "C:\CURSOR\cronocheckpoint\experiments\vision-spike\src"
python -m unittest discover -s experiments\vision-spike\tests -v
```

## Conclusão da S1

Só após: vídeo real autorizado, ground truth independente, execução dos pipelines, evidências visuais e preenchimento de `doc/58-relatorio-s1-vision-spike.md` com números **medidos** e recomendação go/no-go/revisar para a S2.
