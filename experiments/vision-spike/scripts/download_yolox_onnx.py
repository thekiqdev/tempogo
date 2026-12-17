#!/usr/bin/env python3
"""Baixa YOLOX-Nano ONNX (Apache-2.0) para detecção de pessoa.

Fonte preferida: release oficial Megvii-BaseDetection/YOLOX.
Se o artefato ONNX não estiver no release, o script registra instruções
de exportação. Não usa Ultralytics.
"""

from __future__ import annotations

import hashlib
import sys
import urllib.request
from pathlib import Path

# URLs candidatas (verificar disponibilidade e hash ao baixar).
# Atualizar se o projeto YOLOX mover artefatos.
CANDIDATES = [
    # ONNX pré-exportado mantido pela comunidade Siliconology (verificar licença Apache do YOLOX).
    {
        "url": "https://github.com/Megvii-BaseDetection/YOLOX/releases/download/0.1.1rc0/yolox_nano.pth",
        "name": "yolox_nano.pth",
        "note": "peso PyTorch oficial — precisa export ONNX local",
    },
]

OUT_DEFAULT = Path(r"D:\tempogo-vision-spike\models")


def download(url: str, dest: Path) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    print(f"Baixando {url} -> {dest}")
    urllib.request.urlretrieve(url, dest)
    data = dest.read_bytes()
    digest = hashlib.sha256(data).hexdigest()
    print(f"SHA256={digest} size={len(data)}")
    (dest.with_suffix(dest.suffix + ".sha256")).write_text(digest + "\n", encoding="utf-8")


def main() -> int:
    out = Path(sys.argv[1]) if len(sys.argv) > 1 else OUT_DEFAULT
    out.mkdir(parents=True, exist_ok=True)
    onnx = out / "yolox_nano.onnx"
    if onnx.is_file():
        print(f"Já existe: {onnx}")
        return 0

    print(
        "Não há URL ONNX estável pinada neste script para evitar espelho não auditado.\n"
        "Opções:\n"
        "1) Usar pipelines person_hog_* (OpenCV HOG, sem download).\n"
        "2) Exportar YOLOX oficial:\n"
        "   git clone https://github.com/Megvii-BaseDetection/YOLOX\n"
        "   # instalar deps YOLOX em venv separado\n"
        "   python tools/export_onnx.py --output-name yolox_nano.onnx -n yolox-nano -c yolox_nano.pth\n"
        "   copiar yolox_nano.onnx para D:\\tempogo-vision-spike\\models\\\n"
        "3) Colocar manualmente um ONNX YOLOX COCO Apache-2.0 em:\n"
        f"   {onnx}\n"
    )
    readme = out / "README_YOLOX.txt"
    readme.write_text(
        "Coloque yolox_nano.onnx (Apache-2.0 / export YOLOX) neste diretório.\n"
        "Sem este arquivo, os pipelines person_yolox_* são pulados.\n",
        encoding="utf-8",
    )
    # Tenta baixar peso oficial para quem for exportar depois
    try:
        download(CANDIDATES[0]["url"], out / CANDIDATES[0]["name"])
    except Exception as exc:
        print(f"Download do .pth oficial falhou (ok se offline): {exc}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
