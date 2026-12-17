#!/usr/bin/env python3
"""
Treino experimental mínimo (sintético) instrumentado para ClearML.
NÃO usa Ultralytics. Treina um detector retangular toy com PyTorch puro
apenas para validar o fluxo UI → Agent → métricas → artefato → manifesto.

Para detector real de bib (pós-S1), substituir o modelo mantendo a mesma
instrumentação ClearML e o manifesto.
"""

from __future__ import annotations

import hashlib
import json
import time
from datetime import datetime, timezone
from pathlib import Path

import torch
import torch.nn as nn
from torch.utils.data import DataLoader, Dataset

try:
    from clearml import OutputModel, Task
except ImportError:  # permite dry-run local sem ClearML
    Task = None
    OutputModel = None

ROOT = Path(r"D:\tempogo-mlops")
MANIFEST_DIR = ROOT / "manifests"
MODEL_DIR = ROOT / "models"
SYN = ROOT / "datasets" / "synthetic" / "bib_boxes"


class TinyBibNet(nn.Module):
    def __init__(self) -> None:
        super().__init__()
        self.net = nn.Sequential(
            nn.Flatten(),
            nn.Linear(3 * 32 * 32, 64),
            nn.ReLU(),
            nn.Linear(64, 5),  # cx,cy,w,h,conf (normalizados) — toy
        )

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        return self.net(x)


class SynDataset(Dataset):
    def __init__(self, n: int = 64) -> None:
        self.n = n

    def __len__(self) -> int:
        return self.n

    def __getitem__(self, idx: int):
        x = torch.rand(3, 32, 32)
        y = torch.tensor([0.5, 0.5, 0.3, 0.2, 1.0], dtype=torch.float32)
        return x, y


def write_manifest(path: Path, *, model_path: Path, metrics: dict, task_id: str | None) -> None:
    raw = model_path.read_bytes()
    manifest = {
        "schema_version": 1,
        "created_at_utc": datetime.now(timezone.utc).isoformat(),
        "name": "bib-detector-synthetic-toy",
        "framework": "pytorch",
        "export_formats": ["pt"],
        "onnx": None,
        "note": "Experimento S1b sintético — não usar em produção nem como métrica de corrida real",
        "license": "internal-tempogo-experiment",
        "dataset": "synthetic/bib_boxes",
        "clearml_task_id": task_id,
        "metrics": metrics,
        "artifact": {
            "path": str(model_path),
            "sha256": hashlib.sha256(raw).hexdigest(),
            "size_bytes": len(raw),
        },
    }
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")


def main() -> None:
    task = None
    task_id = None
    if Task is not None:
        task = Task.init(
            project_name="TempoGo/S1b",
            task_name="train_bib_detector_synthetic",
            tags=["synthetic", "s1b", "not-production"],
        )
        task_id = task.id

    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    model = TinyBibNet().to(device)
    opt = torch.optim.Adam(model.parameters(), lr=1e-3)
    loss_fn = nn.MSELoss()
    loader = DataLoader(SynDataset(64), batch_size=8, shuffle=True)

    t0 = time.perf_counter()
    last_loss = 0.0
    for epoch in range(5):
        total = 0.0
        for xb, yb in loader:
            xb, yb = xb.to(device), yb.to(device)
            opt.zero_grad()
            pred = model(xb)
            loss = loss_fn(pred, yb)
            loss.backward()
            opt.step()
            total += float(loss.item())
        last_loss = total / max(1, len(loader))
        if task is not None:
            task.get_logger().report_scalar("loss", "train", iteration=epoch, value=last_loss)
        print(f"epoch={epoch} loss={last_loss:.6f}")

    MODEL_DIR.mkdir(parents=True, exist_ok=True)
    model_path = MODEL_DIR / "bib_detector_synthetic_toy.pt"
    torch.save({"state_dict": model.state_dict(), "device": str(device)}, model_path)

    metrics = {
        "final_train_loss": last_loss,
        "epochs": 5,
        "device": str(device),
        "elapsed_s": time.perf_counter() - t0,
        "cuda": torch.cuda.is_available(),
    }
    manifest_path = MANIFEST_DIR / "bib_detector_synthetic_toy.manifest.json"
    write_manifest(manifest_path, model_path=model_path, metrics=metrics, task_id=task_id)

    if task is not None and OutputModel is not None:
        out = OutputModel(task=task, framework="PyTorch", name="bib_detector_synthetic_toy")
        out.update_weights(str(model_path))
        task.upload_artifact("manifest", artifact_object=str(manifest_path))
        task.close()

    print(json.dumps({"model": str(model_path), "manifest": str(manifest_path), **metrics}))


if __name__ == "__main__":
    main()
