"""Grava frames anotados para auditoria visual (acertos e erros)."""

from __future__ import annotations

from pathlib import Path

import cv2
import numpy as np


def draw_overlay(
    frame: np.ndarray,
    boxes: list[tuple[int, int, int, int, str, tuple[int, int, int]]],
    header: str = "",
) -> np.ndarray:
    """Desenha caixas+labels; devolve frame BGR (não grava)."""
    vis = frame.copy()
    if header:
        cv2.putText(
            vis,
            header[:120],
            (12, 28),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.7,
            (0, 255, 255),
            2,
            cv2.LINE_AA,
        )
    for x0, y0, x1, y1, label, color in boxes:
        cv2.rectangle(vis, (x0, y0), (x1, y1), color, 2)
        cv2.putText(
            vis,
            label[:40],
            (x0, max(20, y0 - 8)),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.55,
            color,
            2,
            cv2.LINE_AA,
        )
    return vis


def draw_and_save(
    frame: np.ndarray,
    out_path: Path,
    boxes: list[tuple[int, int, int, int, str, tuple[int, int, int]]],
    header: str,
) -> str:
    vis = draw_overlay(frame, boxes, header=header)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    cv2.imwrite(str(out_path), vis)
    return str(out_path)
