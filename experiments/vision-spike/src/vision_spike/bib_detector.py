"""Detector peitoral Faster R-CNN (torchvision) — pesos P0 em D:\\tempogo-mlops\\models."""

from __future__ import annotations

from pathlib import Path

import numpy as np
import torch
from torchvision.models.detection import fasterrcnn_mobilenet_v3_large_fpn
from torchvision.models.detection.faster_rcnn import FastRCNNPredictor
from torchvision.transforms.functional import to_tensor

DEFAULT_WEIGHTS = Path(r"D:\tempogo-mlops\models\bib_detector_frcnn_mobilenet.pt")


class BibFrcnnDetector:
    name = "frcnn_mobilenet_bib"

    def __init__(self, weights: Path | None = None, device: str | None = None) -> None:
        self.weights = Path(weights or DEFAULT_WEIGHTS)
        if not self.weights.is_file():
            raise FileNotFoundError(f"Pesos do detector ausentes: {self.weights}")
        if device:
            self.device = torch.device(device)
        else:
            self.device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
        ckpt = torch.load(self.weights, map_location=self.device, weights_only=False)
        model = fasterrcnn_mobilenet_v3_large_fpn(weights=None)
        in_features = model.roi_heads.box_predictor.cls_score.in_features
        model.roi_heads.box_predictor = FastRCNNPredictor(
            in_features, int(ckpt.get("num_classes", 2))
        )
        model.load_state_dict(ckpt["model_state"])
        model.to(self.device)
        model.eval()
        self.model = model

    @torch.no_grad()
    def detect(
        self, frame_bgr: np.ndarray, score_thresh: float = 0.4
    ) -> list[tuple[int, int, int, int, float]]:
        """Devolve lista (x0,y0,x1,y1,score) para classe bib."""
        import cv2

        rgb = cv2.cvtColor(frame_bgr, cv2.COLOR_BGR2RGB)
        tensor = to_tensor(rgb).to(self.device)
        out = self.model([tensor])[0]
        boxes, scores, labels = out["boxes"], out["scores"], out["labels"]
        keep = (scores >= score_thresh) & (labels == 1)
        boxes = boxes[keep].cpu().tolist()
        scores = scores[keep].cpu().tolist()
        results = []
        for box, score in zip(boxes, scores, strict=False):
            x0, y0, x1, y1 = [int(v) for v in box]
            results.append((x0, y0, x1, y1, float(score)))
        # mais confiantes primeiro; limita ruído
        results.sort(key=lambda r: r[4], reverse=True)
        return results[:12]
