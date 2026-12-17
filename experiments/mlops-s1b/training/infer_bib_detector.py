#!/usr/bin/env python3
"""
P0 — Smoke de inferência do detector peitoral (sem GT como input).

  D:\\tempogo-mlops\\.venv-train\\Scripts\\python.exe `
    experiments\\mlops-s1b\\training\\infer_bib_detector.py `
    --images-dir D:\\tempogo-mlops\\datasets\\exports\\treino_3m_corrida\\images\\default `
    --out-dir D:\\tempogo-mlops\\evidence\\s1-real\\detector_smoke
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

import torch
from PIL import Image, ImageDraw, ImageFont
from torchvision.models.detection import fasterrcnn_mobilenet_v3_large_fpn
from torchvision.models.detection.faster_rcnn import FastRCNNPredictor
from torchvision.transforms.functional import to_tensor

ROOT = Path(r"D:\tempogo-mlops")
DEFAULT_WEIGHTS = ROOT / "models" / "bib_detector_frcnn_mobilenet.pt"


def load_model(weights: Path, device: torch.device):
    ckpt = torch.load(weights, map_location=device, weights_only=False)
    model = fasterrcnn_mobilenet_v3_large_fpn(weights=None)
    in_features = model.roi_heads.box_predictor.cls_score.in_features
    model.roi_heads.box_predictor = FastRCNNPredictor(in_features, int(ckpt.get("num_classes", 2)))
    model.load_state_dict(ckpt["model_state"])
    model.to(device)
    model.eval()
    return model


@torch.no_grad()
def predict(model, image: Image.Image, device, score_thresh: float):
    tensor = to_tensor(image).to(device)
    out = model([tensor])[0]
    boxes, scores, labels = out["boxes"], out["scores"], out["labels"]
    keep = (scores >= score_thresh) & (labels == 1)
    return boxes[keep].cpu(), scores[keep].cpu()


def main() -> int:
    p = argparse.ArgumentParser()
    p.add_argument("--weights", type=Path, default=DEFAULT_WEIGHTS)
    p.add_argument(
        "--images-dir",
        type=Path,
        default=Path(r"D:\tempogo-mlops\datasets\exports\treino_3m_corrida\images\default"),
    )
    p.add_argument(
        "--out-dir",
        type=Path,
        default=Path(r"D:\tempogo-mlops\evidence\s1-real\detector_smoke"),
    )
    p.add_argument("--score-thresh", type=float, default=0.4)
    p.add_argument("--max-images", type=int, default=12)
    args = p.parse_args()

    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    model = load_model(args.weights, device)
    args.out_dir.mkdir(parents=True, exist_ok=True)

    paths = sorted(args.images_dir.glob("*.PNG")) + sorted(args.images_dir.glob("*.jpg"))
    paths = paths[: args.max_images]
    rows = []
    for path in paths:
        img = Image.open(path).convert("RGB")
        boxes, scores = predict(model, img, device, args.score_thresh)
        draw = ImageDraw.Draw(img)
        for box, score in zip(boxes.tolist(), scores.tolist(), strict=False):
            x0, y0, x1, y1 = box
            draw.rectangle([x0, y0, x1, y1], outline=(0, 220, 0), width=3)
            draw.text((x0, max(0, y0 - 14)), f"bib {score:.2f}", fill=(0, 220, 0))
        out_path = args.out_dir / f"det_{path.stem}.jpg"
        img.save(out_path, quality=90)
        rows.append({"image": path.name, "n_boxes": int(boxes.shape[0]), "scores": scores.tolist()})

    summary = {
        "weights": str(args.weights),
        "n_images": len(paths),
        "score_thresh": args.score_thresh,
        "results": rows,
    }
    (args.out_dir / "smoke_summary.json").write_text(
        json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print(json.dumps({k: v for k, v in summary.items() if k != "results"}, indent=2))
    print(f"frames: {args.out_dir}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
