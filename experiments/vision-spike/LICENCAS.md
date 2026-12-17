# Licenças — vision-spike S1

Registro para auditoria. Confirmar a licença da **versão pinada** instalada no venv antes de promover qualquer componente à S2.

| Pacote / artefato | Licença declarada pelo projeto | Uso nesta sprint |
|---|---|---|
| `opencv-python-headless` | Apache-2.0 | Decode, ROI, HOG, desenho de evidência |
| `numpy` | BSD | Arrays |
| `Pillow` | HPND | Imagens auxiliares |
| `PyYAML` | MIT | Config |
| `psutil` | BSD | CPU/RAM |
| `onnxruntime` | MIT | Inferência YOLOX |
| `paddlepaddle` / `paddleocr` | Apache-2.0 | OCR |
| `easyocr` (+ PyTorch) | Apache-2.0 (EasyOCR); PyTorch BSD | OCR |
| YOLOX (código Megvii) | Apache-2.0 | Detector pessoa via ONNX |
| Pesos YOLOX COCO oficiais | Apache-2.0 (projeto YOLOX) | Somente se baixados do release/export oficial |
| FFmpeg (binário no PATH) | Build gyan full inclui componentes GPL | Uso como ferramenta externa / decode via OpenCV |
| `ultralytics` | AGPL-3.0 (linha atual) | **Proibido** sem análise e aprovação |
| Modelos faciais / biometria | — | **Proibido** |

Após `pip install`, executar:

```text
py -3.12 -m pip show paddleocr easyocr onnxruntime opencv-python-headless
```

e anexar as versões ao relatório S1.
