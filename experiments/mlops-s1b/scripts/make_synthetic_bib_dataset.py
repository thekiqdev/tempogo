#!/usr/bin/env python3
"""Gera dataset sintético de peitos para validar CVAT/ClearML — NÃO valida IA real."""

from __future__ import annotations

import json
import random
from pathlib import Path

import cv2
import numpy as np

OUT = Path(r"D:\tempogo-mlops\datasets\synthetic\bib_boxes")
N = 40
W, H = 640, 360


def main() -> None:
    images = OUT / "images"
    images.mkdir(parents=True, exist_ok=True)
    annotations = []
    categories = [{"id": 1, "name": "bib"}]
    coco_images = []
    ann_id = 1
    rng = random.Random(42)

    for i in range(N):
        bib = f"{rng.randint(0, 9999):04d}"  # string com zeros à esquerda
        frame = np.full((H, W, 3), 35, dtype=np.uint8)
        x = rng.randint(40, W - 160)
        y = rng.randint(40, H - 120)
        bw, bh = 120, 70
        cv2.rectangle(frame, (x, y), (x + bw, y + bh), (20, 90, 200), -1)
        cv2.putText(
            frame,
            bib,
            (x + 12, y + 48),
            cv2.FONT_HERSHEY_SIMPLEX,
            1.2,
            (255, 255, 255),
            3,
            cv2.LINE_AA,
        )
        name = f"syn_{i:04d}.jpg"
        path = images / name
        cv2.imwrite(str(path), frame)
        coco_images.append({"id": i + 1, "file_name": name, "width": W, "height": H})
        annotations.append(
            {
                "id": ann_id,
                "image_id": i + 1,
                "category_id": 1,
                "bbox": [float(x), float(y), float(bw), float(bh)],
                "area": float(bw * bh),
                "iscrowd": 0,
                "attributes": {"number": bib},
            }
        )
        ann_id += 1

    coco = {
        "info": {"description": "synthetic bib boxes — not real runners"},
        "licenses": [],
        "images": coco_images,
        "annotations": annotations,
        "categories": categories,
    }
    (OUT / "annotations.json").write_text(
        json.dumps(coco, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    (OUT / "README.txt").write_text(
        "Dataset sintético para S1b. Não usar como prova de acurácia em corrida real.\n",
        encoding="utf-8",
    )
    print(OUT)
    print("images", N)


if __name__ == "__main__":
    main()
