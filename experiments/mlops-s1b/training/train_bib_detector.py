#!/usr/bin/env python3
"""
P0 — Treino detector peitoral (torchvision Faster R-CNN MobileNet).

Licença: PyTorch/torchvision (BSD-style). Sem Ultralytics/AGPL.

Uso local (recomendado no ensaio):
  D:\\tempogo-mlops\\.venv-train\\Scripts\\python.exe `
    experiments\\mlops-s1b\\training\\train_bib_detector.py `
    --export-dir D:\\tempogo-mlops\\datasets\\exports\\treino_3m_corrida `
    --epochs 15

ClearML: Task.init + OutputModel; pode Enqueue com entrypoint local.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import time
from datetime import datetime, timezone
from pathlib import Path

import torch
from torch.utils.data import DataLoader
from torchvision.models.detection import (
    FasterRCNN_MobileNet_V3_Large_FPN_Weights,
    fasterrcnn_mobilenet_v3_large_fpn,
)
from torchvision.models.detection.faster_rcnn import FastRCNNPredictor

from coco_bib_detection import CocoBibDetectionDataset, collate_fn, split_ids

ROOT = Path(r"D:\tempogo-mlops")
MODEL_DIR = ROOT / "models"
MANIFEST_DIR = ROOT / "manifests"


def build_model(num_classes: int = 2) -> torch.nn.Module:
    """num_classes = background + bib."""
    weights = FasterRCNN_MobileNet_V3_Large_FPN_Weights.DEFAULT
    model = fasterrcnn_mobilenet_v3_large_fpn(weights=weights)
    in_features = model.roi_heads.box_predictor.cls_score.in_features
    model.roi_heads.box_predictor = FastRCNNPredictor(in_features, num_classes)
    return model


def train_one_epoch(model, loader, optimizer, device) -> float:
    model.train()
    total = 0.0
    n = 0
    for images, targets in loader:
        images = [img.to(device) for img in images]
        targets = [{k: v.to(device) for k, v in t.items()} for t in targets]
        loss_dict = model(images, targets)
        loss = sum(loss_dict.values())
        optimizer.zero_grad()
        loss.backward()
        optimizer.step()
        total += float(loss.item())
        n += 1
    return total / max(1, n)


@torch.no_grad()
def evaluate_loss(model, loader, device) -> float:
    # Faster R-CNN em eval não devolve loss; usamos train() só para loss sem step
    model.train()
    total = 0.0
    n = 0
    for images, targets in loader:
        images = [img.to(device) for img in images]
        targets = [{k: v.to(device) for k, v in t.items()} for t in targets]
        loss_dict = model(images, targets)
        loss = sum(loss_dict.values())
        total += float(loss.item())
        n += 1
    model.eval()
    return total / max(1, n)


def export_onnx(model, path: Path, device: torch.device) -> None:
    model.eval()
    # torchvision detection ONNX é frágil; export opcional best-effort
    try:
        dummy = [torch.rand(3, 320, 320, device=device)]
        torch.onnx.export(
            model,
            dummy,
            str(path),
            input_names=["images"],
            output_names=["boxes", "labels", "scores"],
            dynamo=False,
            opset_version=17,
        )
    except Exception as exc:  # noqa: BLE001
        print(f"ONNX export adiado: {exc}")


def write_manifest(
    path: Path,
    *,
    model_path: Path,
    onnx_path: Path | None,
    metrics: dict,
    dataset_meta: dict,
    task_id: str | None,
) -> None:
    raw = model_path.read_bytes()
    manifest = {
        "schema_version": 1,
        "created_at_utc": datetime.now(timezone.utc).isoformat(),
        "name": "bib-detector-frcnn-mobilenet",
        "framework": "pytorch",
        "architecture": "fasterrcnn_mobilenet_v3_large_fpn",
        "license_note": "torchvision BSD-style — sem Ultralytics/AGPL",
        "export_formats": ["pt"] + (["onnx"] if onnx_path and onnx_path.is_file() else []),
        "onnx": str(onnx_path) if onnx_path and onnx_path.is_file() else None,
        "classes": {"1": "bib"},
        "dataset": dataset_meta,
        "clearml_task_id": task_id,
        "metrics": metrics,
        "artifact": {
            "path": str(model_path),
            "sha256": hashlib.sha256(raw).hexdigest(),
            "size_bytes": len(raw),
        },
        "note": "P0 detector peitoral — ligar à demo Gradio em P1",
    }
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")


def main() -> int:
    p = argparse.ArgumentParser()
    p.add_argument(
        "--export-dir",
        type=Path,
        default=Path(r"D:\tempogo-mlops\datasets\exports\treino_3m_corrida"),
    )
    p.add_argument("--epochs", type=int, default=15)
    p.add_argument("--batch-size", type=int, default=2)
    p.add_argument("--lr", type=float, default=0.005)
    p.add_argument("--seed", type=int, default=42)
    p.add_argument("--no-clearml", action="store_true")
    args = p.parse_args()

    torch.manual_seed(args.seed)
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    export_dir = args.export_dir.resolve()

    task = None
    task_id = None
    if not args.no_clearml:
        try:
            from clearml import OutputModel, Task

            task = Task.init(
                project_name="TempoGo/S1b",
                task_name="train_bib_detector_frcnn",
                tags=["p0-detector", "bib", "torchvision", "not-production"],
            )
            task.connect(
                {
                    "export_dir": str(export_dir),
                    "epochs": args.epochs,
                    "batch_size": args.batch_size,
                    "lr": args.lr,
                }
            )
            task_id = task.id
        except Exception as exc:  # noqa: BLE001
            print(f"ClearML indisponível ({exc}); a continuar só local.")

    train_ids, val_ids = split_ids(export_dir, val_ratio=0.2, seed=args.seed)
    train_ds = CocoBibDetectionDataset(export_dir, image_ids=train_ids)
    val_ds = CocoBibDetectionDataset(export_dir, image_ids=val_ids) if val_ids else None
    print(f"train_images={len(train_ds)} val_images={0 if not val_ds else len(val_ds)} device={device}")

    train_loader = DataLoader(
        train_ds,
        batch_size=args.batch_size,
        shuffle=True,
        collate_fn=collate_fn,
        num_workers=0,
    )
    val_loader = None
    if val_ds and len(val_ds):
        val_loader = DataLoader(
            val_ds, batch_size=1, shuffle=False, collate_fn=collate_fn, num_workers=0
        )

    model = build_model(num_classes=2).to(device)
    params = [x for x in model.parameters() if x.requires_grad]
    optimizer = torch.optim.SGD(params, lr=args.lr, momentum=0.9, weight_decay=1e-4)
    scheduler = torch.optim.lr_scheduler.StepLR(optimizer, step_size=8, gamma=0.1)

    t0 = time.perf_counter()
    last_train = 0.0
    last_val = None
    for epoch in range(1, args.epochs + 1):
        last_train = train_one_epoch(model, train_loader, optimizer, device)
        if val_loader:
            last_val = evaluate_loss(model, val_loader, device)
        scheduler.step()
        msg = f"epoch {epoch}/{args.epochs} train_loss={last_train:.4f}"
        if last_val is not None:
            msg += f" val_loss={last_val:.4f}"
        print(msg)
        if task:
            task.get_logger().report_scalar("loss", "train", iteration=epoch, value=last_train)
            if last_val is not None:
                task.get_logger().report_scalar("loss", "val", iteration=epoch, value=last_val)

    MODEL_DIR.mkdir(parents=True, exist_ok=True)
    model_path = MODEL_DIR / "bib_detector_frcnn_mobilenet.pt"
    torch.save(
        {
            "model_state": model.state_dict(),
            "architecture": "fasterrcnn_mobilenet_v3_large_fpn",
            "num_classes": 2,
            "classes": {"1": "bib"},
            "export_dir": str(export_dir),
        },
        model_path,
    )

    onnx_path = MODEL_DIR / "bib_detector_frcnn_mobilenet.onnx"
    export_onnx(model, onnx_path, device)
    if not onnx_path.is_file():
        onnx_path = None

    metrics = {
        "final_train_loss": last_train,
        "final_val_loss": last_val,
        "epochs": args.epochs,
        "device": str(device),
        "cuda": torch.cuda.is_available(),
        "train_images": len(train_ds),
        "val_images": 0 if not val_ds else len(val_ds),
        "elapsed_s": time.perf_counter() - t0,
    }
    dataset_meta = {
        "local_export_dir": str(export_dir),
        "dataset_name": "tempogo-bib-cvat",
        "dataset_id": "6ad5022cb2e4433b80dd5c1150c0d3a2",
    }
    manifest_path = MANIFEST_DIR / "bib_detector_frcnn_mobilenet.manifest.json"
    write_manifest(
        manifest_path,
        model_path=model_path,
        onnx_path=onnx_path,
        metrics=metrics,
        dataset_meta=dataset_meta,
        task_id=task_id,
    )

    if task:
        from clearml import OutputModel

        out = OutputModel(task=task, framework="PyTorch", name="bib_detector_frcnn_mobilenet")
        out.update_weights(str(model_path))
        task.upload_artifact("manifest", artifact_object=str(manifest_path))
        task.close()

    print(json.dumps({"model": str(model_path), "manifest": str(manifest_path), **metrics}, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
