"""Detectores de pessoa com licença permissiva (HOG OpenCV e YOLOX ONNX)."""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

import cv2
import numpy as np


@dataclass(frozen=True)
class PersonBox:
    x0: int
    y0: int
    x1: int
    y1: int
    score: float
    source: str

    def as_tuple(self) -> tuple[int, int, int, int]:
        return self.x0, self.y0, self.x1, self.y1


def torso_crop(
    frame: np.ndarray,
    box: PersonBox,
    top: float = 0.15,
    bottom: float = 0.65,
) -> tuple[np.ndarray, tuple[int, int, int, int]]:
    """Recorte da região do peito dentro do bbox da pessoa."""
    h = box.y1 - box.y0
    w = box.x1 - box.x0
    y0 = box.y0 + int(h * top)
    y1 = box.y0 + int(h * bottom)
    x0 = box.x0 + int(w * 0.15)
    x1 = box.x1 - int(w * 0.15)
    y0 = max(0, y0)
    x0 = max(0, x0)
    y1 = min(frame.shape[0], max(y0 + 1, y1))
    x1 = min(frame.shape[1], max(x0 + 1, x1))
    return frame[y0:y1, x0:x1].copy(), (x0, y0, x1, y1)


class HogPersonDetector:
    """OpenCV HOG + SVM default people detector (Apache-2.0 via OpenCV)."""

    name = "hog"

    def __init__(self) -> None:
        self._hog = cv2.HOGDescriptor()
        self._hog.setSVMDetector(cv2.HOGDescriptor_getDefaultPeopleDetector())

    def detect(self, frame: np.ndarray) -> list[PersonBox]:
        # winStride maior = mais rápido, menos preciso
        rects, weights = self._hog.detectMultiScale(
            frame,
            winStride=(8, 8),
            padding=(8, 8),
            scale=1.05,
        )
        boxes: list[PersonBox] = []
        for (x, y, w, h), score in zip(rects, weights, strict=False):
            boxes.append(
                PersonBox(
                    x0=int(x),
                    y0=int(y),
                    x1=int(x + w),
                    y1=int(y + h),
                    score=float(score[0] if hasattr(score, "__len__") else score),
                    source=self.name,
                )
            )
        return boxes


class YoloxOnnxDetector:
    """YOLOX COCO via ONNX Runtime (MIT). Pesos YOLOX: Apache-2.0."""

    name = "yolox"

    def __init__(
        self,
        onnx_path: Path,
        input_size: int = 416,
        conf_threshold: float = 0.4,
        person_class_id: int = 0,
    ) -> None:
        import onnxruntime as ort

        self.path = Path(onnx_path)
        if not self.path.is_file():
            raise FileNotFoundError(
                f"Modelo YOLOX ONNX ausente: {self.path}. "
                "Execute scripts/download_yolox_onnx.py"
            )
        providers = ["CUDAExecutionProvider", "CPUExecutionProvider"]
        try:
            self.session = ort.InferenceSession(str(self.path), providers=providers)
        except Exception:
            self.session = ort.InferenceSession(
                str(self.path), providers=["CPUExecutionProvider"]
            )
        self.input_size = input_size
        self.conf_threshold = conf_threshold
        self.person_class_id = person_class_id
        self.input_name = self.session.get_inputs()[0].name

    def _preprocess(self, frame: np.ndarray) -> tuple[np.ndarray, float]:
        h, w = frame.shape[:2]
        size = self.input_size
        scale = min(size / h, size / w)
        nh, nw = int(h * scale), int(w * scale)
        resized = cv2.resize(frame, (nw, nh))
        padded = np.full((size, size, 3), 114, dtype=np.uint8)
        padded[:nh, :nw] = resized
        blob = padded[:, :, ::-1].transpose(2, 0, 1).astype(np.float32)
        blob = np.expand_dims(blob, 0)
        return blob, scale

    def detect(self, frame: np.ndarray) -> list[PersonBox]:
        blob, scale = self._preprocess(frame)
        outputs = self.session.run(None, {self.input_name: blob})
        pred = outputs[0]
        if pred.ndim == 3:
            pred = pred[0]
        boxes: list[PersonBox] = []
        # Formato comum YOLOX export: [N, 85] = cx,cy,w,h,obj,cls...
        if pred.shape[-1] >= 6:
            for row in pred:
                if row.shape[0] < 6:
                    continue
                cx, cy, bw, bh = row[:4]
                if row.shape[0] == 6:
                    # alguns exports: x1,y1,x2,y2,score,cls
                    x0, y0, x1, y1, score, cls = row[:6]
                    if int(cls) != self.person_class_id or score < self.conf_threshold:
                        continue
                    boxes.append(
                        PersonBox(
                            x0=int(x0 / scale),
                            y0=int(y0 / scale),
                            x1=int(x1 / scale),
                            y1=int(y1 / scale),
                            score=float(score),
                            source=self.name,
                        )
                    )
                    continue
                obj = row[4]
                cls_scores = row[5:]
                cls_id = int(np.argmax(cls_scores))
                score = float(obj * cls_scores[cls_id])
                if cls_id != self.person_class_id or score < self.conf_threshold:
                    continue
                x0 = (cx - bw / 2) / scale
                y0 = (cy - bh / 2) / scale
                x1 = (cx + bw / 2) / scale
                y1 = (cy + bh / 2) / scale
                boxes.append(
                    PersonBox(
                        x0=int(max(0, x0)),
                        y0=int(max(0, y0)),
                        x1=int(x1),
                        y1=int(y1),
                        score=score,
                        source=self.name,
                    )
                )
        return boxes
