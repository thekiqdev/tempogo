#!/usr/bin/env python3
"""Enfileira o treino sintético com caminho local (sem depender do Git remoto)."""

from __future__ import annotations

import os
from pathlib import Path

from clearml.backend_api.session.client import APIClient

SCRIPT = Path(__file__).resolve().parents[1] / "training" / "train_bib_synthetic.py"
REQ = Path(__file__).resolve().parents[1] / "training" / "requirements-train.txt"
PROJECT_ID = os.environ.get("CLEARML_S1B_PROJECT", "7d02bab795674ce79117e754fc74bddb")
QUEUE_ID = os.environ.get("CLEARML_DEFAULT_QUEUE", "c2d486bb12d04399803002646c1be986")


def main() -> None:
    assert SCRIPT.is_file(), SCRIPT
    os.environ.setdefault("CLEARML_CONFIG_FILE", r"D:\tempogo-mlops\config\clearml.conf")
    client = APIClient()
    created = client.tasks.create(
        name="train_bib_detector_synthetic_ui_local",
        project=PROJECT_ID,
        type="training",
        script={
            "repository": "",
            "entry_point": str(SCRIPT),
            "working_dir": str(SCRIPT.parent),
            "requirements": {"pip": REQ.read_text(encoding="utf-8")},
        },
    )
    client.tasks.enqueue(task=created.id, queue=QUEUE_ID)
    print(f"enqueued task_id={created.id} queue={QUEUE_ID}")


if __name__ == "__main__":
    main()
