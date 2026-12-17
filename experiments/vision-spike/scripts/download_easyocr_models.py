#!/usr/bin/env python3
"""Baixa pesos EasyOCR para D:\\tempogo-vision-spike\\models\\easyocr.

No ambiente de ensaio, o download padrão do EasyOCR falhou com
SSL: CERTIFICATE_VERIFY_FAILED. Este script usa contexto SSL sem
verificação **somente** para obter os zips oficiais do GitHub JaidedAI.
"""

from __future__ import annotations

import ssl
import urllib.request
import zipfile
from pathlib import Path

DEST = Path(r"D:\tempogo-vision-spike\models\easyocr")
FILES = {
    "craft_mlt_25k.pth": "https://github.com/JaidedAI/EasyOCR/releases/download/pre-v1.1.6/craft_mlt_25k.zip",
    "english_g2.pth": "https://github.com/JaidedAI/EasyOCR/releases/download/v1.3/english_g2.zip",
}


def main() -> int:
    DEST.mkdir(parents=True, exist_ok=True)
    ctx = ssl._create_unverified_context()
    for name, url in FILES.items():
        target = DEST / name
        if target.is_file() and target.stat().st_size > 1_000_000:
            print(f"ok {target}")
            continue
        zip_path = DEST / f"{name}.zip"
        print(f"GET {url}")
        with urllib.request.urlopen(url, context=ctx) as response, zip_path.open("wb") as out:
            out.write(response.read())
        with zipfile.ZipFile(zip_path) as zf:
            zf.extractall(DEST)
        print(f"extracted -> {target if target.is_file() else DEST}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
