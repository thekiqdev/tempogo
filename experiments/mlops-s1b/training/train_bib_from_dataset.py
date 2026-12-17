#!/usr/bin/env python3
"""
Treino template ClearML que consome um ClearML Dataset versionado.

Operação visual:
  1. Agent a correr na fila default.
  2. Na UI: Projects → TempoGo/S1b → experimento template
     "train_bib_from_dataset" → Clone → (opcional) editar
     dataset_id / dataset_name → Enqueue → default.
  3. Não é necessário abrir o terminal para cada treino.

O código é toy (não Ultralytics). Após S1 com vídeo real, substituir
a rede mantendo Dataset.get + manifesto + OutputModel.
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

from clearml import Dataset as ClearMLDataset
from clearml import OutputModel, Task

ROOT = Path(r"D:\tempogo-mlops")
MANIFEST_DIR = ROOT / "manifests"
MODEL_DIR = ROOT / "models"


class TinyBibNet(nn.Module):
    def __init__(self) -> None:
        super().__init__()
        self.net = nn.Sequential(
            nn.Flatten(),
            nn.Linear(3 * 32 * 32, 64),
            nn.ReLU(),
            nn.Linear(64, 5),
        )

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        return self.net(x)


class ToyDataset(Dataset):
    """Placeholder até haver crops reais do dataset CVAT versionado."""

    def __init__(self, n: int = 64) -> None:
        self.n = n

    def __len__(self) -> int:
        return self.n

    def __getitem__(self, idx: int):
        x = torch.rand(3, 32, 32)
        y = torch.tensor([0.5, 0.5, 0.3, 0.2, 1.0], dtype=torch.float32)
        return x, y


def write_manifest(
    path: Path,
    *,
    model_path: Path,
    metrics: dict,
    task_id: str | None,
    dataset_meta: dict,
) -> None:
    raw = model_path.read_bytes()
    manifest = {
        "schema_version": 1,
        "created_at_utc": datetime.now(timezone.utc).isoformat(),
        "name": "bib-detector-from-clearml-dataset",
        "framework": "pytorch",
        "export_formats": ["pt"],
        "onnx": None,
        "note": "Template UI ClearML — não usar métricas sintéticas como precisão real",
        "dataset": dataset_meta,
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
    task = Task.init(
        project_name="TempoGo/S1b",
        task_name="train_bib_from_dataset",
        tags=["ui-enqueue", "dataset-versioned", "not-production"],
    )
    params = {
        "dataset_project": "TempoGo/S1b",
        "dataset_name": "tempogo-bib-cvat",
        "dataset_id": "",
        "epochs": 5,
        "batch_size": 8,
        "lr": 1e-3,
    }
    params = task.connect(params)

    dataset_meta: dict = {
        "dataset_id": params.get("dataset_id") or None,
        "dataset_name": params.get("dataset_name"),
        "dataset_project": params.get("dataset_project"),
        "local_copy": None,
    }
    try:
        if params.get("dataset_id"):
            ds = ClearMLDataset.get(dataset_id=params["dataset_id"])
        else:
            ds = ClearMLDataset.get(
                dataset_project=params["dataset_project"],
                dataset_name=params["dataset_name"],
                only_completed=True,
            )
        local = ds.get_local_copy()
        dataset_meta["dataset_id"] = ds.id
        dataset_meta["local_copy"] = local
        dataset_meta["version"] = getattr(ds, "version", None)
        task.get_logger().report_text(f"Dataset local: {local} id={ds.id}")
    except Exception as exc:  # noqa: BLE001
        task.get_logger().report_text(
            f"AVISO: dataset ClearML indisponível ({exc}). "
            "Treino toy segue só para validar a fila; publique o dataset antes do uso real."
        )

    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    model = TinyBibNet().to(device)
    opt = torch.optim.Adam(model.parameters(), lr=float(params["lr"]))
    loss_fn = nn.MSELoss()
    loader = DataLoader(
        ToyDataset(64), batch_size=int(params["batch_size"]), shuffle=True
    )

    t0 = time.perf_counter()
    last_loss = 0.0
    for epoch in range(int(params["epochs"])):
        total = 0.0
        for xb, yb in loader:
            xb, yb = xb.to(device), yb.to(device)
            opt.zero_grad()
            loss = loss_fn(model(xb), yb)
            loss.backward()
            opt.step()
            total += float(loss.item())
        last_loss = total / max(1, len(loader))
        task.get_logger().report_scalar("loss", "train", iteration=epoch, value=last_loss)

    MODEL_DIR.mkdir(parents=True, exist_ok=True)
    model_path = MODEL_DIR / "bib_detector_from_dataset.pt"
    torch.save({"state_dict": model.state_dict(), "device": str(device)}, model_path)

    metrics = {
        "final_train_loss": last_loss,
        "epochs": int(params["epochs"]),
        "device": str(device),
        "cuda": torch.cuda.is_available(),
        "elapsed_s": time.perf_counter() - t0,
    }
    manifest_path = MANIFEST_DIR / "bib_detector_from_dataset.manifest.json"
    write_manifest(
        manifest_path,
        model_path=model_path,
        metrics=metrics,
        task_id=task.id,
        dataset_meta=dataset_meta,
    )
    out = OutputModel(task=task, framework="PyTorch", name="bib_detector_from_dataset")
    out.update_weights(str(model_path))
    task.upload_artifact("manifest", artifact_object=str(manifest_path))
    task.upload_artifact("dataset_origin", artifact_object=dataset_meta)
    print(
        json.dumps(
            {
                "model": str(model_path),
                "manifest": str(manifest_path),
                **metrics,
                "dataset": dataset_meta,
            }
        )
    )
    task.close()


if __name__ == "__main__":
    main()
