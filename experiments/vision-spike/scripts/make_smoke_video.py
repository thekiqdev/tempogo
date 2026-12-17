#!/usr/bin/env python3
"""Gera vídeo sintético só para validar o pipeline — NÃO substitui vídeo real da S1."""

from __future__ import annotations

import json
from pathlib import Path

import cv2
import numpy as np

OUT = Path(r"D:\tempogo-vision-spike")


def main() -> None:
    videos = OUT / "videos"
    gt_dir = OUT / "ground_truth"
    videos.mkdir(parents=True, exist_ok=True)
    gt_dir.mkdir(parents=True, exist_ok=True)
    path = videos / "smoke_synthetic.mp4"
    w, h, fps, n = 640, 360, 10, 80
    writer = cv2.VideoWriter(
        str(path),
        cv2.VideoWriter_fourcc(*"mp4v"),
        fps,
        (w, h),
    )
    # Cruzamento simulado: bib 0142 aparece nos frames 30–45
    for i in range(n):
        frame = np.full((h, w, 3), 40, dtype=np.uint8)
        cv2.rectangle(frame, (0, int(h * 0.55)), (w, h), (60, 60, 60), -1)
        if 30 <= i <= 45:
            x = int(200 + (i - 30) * 8)
            cv2.rectangle(frame, (x, 120), (x + 120, 260), (20, 90, 200), -1)
            cv2.putText(
                frame,
                "0142",
                (x + 15, 200),
                cv2.FONT_HERSHEY_SIMPLEX,
                1.4,
                (255, 255, 255),
                3,
                cv2.LINE_AA,
            )
        writer.write(frame)
    writer.release()
    gt = {
        "crossing_id": "smoke-001",
        "bib": "0142",
        "crossing_at_ms": 3500,
        "notes": "sintético — não conta para conclusão da S1",
    }
    gt_path = gt_dir / "smoke.jsonl"
    gt_path.write_text(json.dumps(gt, ensure_ascii=False) + "\n", encoding="utf-8")
    print(path)
    print(gt_path)


if __name__ == "__main__":
    main()
