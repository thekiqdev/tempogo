#!/usr/bin/env python3
"""
Valida export COCO do CVAT e publica versão no ClearML Data.
Pensado para correr no ClearML Agent (Enqueue pela UI), não no dia a dia no terminal.

Uso (Agent / UI):
  Dataset local em D:\\tempogo-mlops\\datasets\\exports\\<nome>\\
  com annotations/instances_default.json e images/...

Não usar dataset sintético como evidência de precisão real.
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
from pathlib import Path

from clearml import Dataset, Task

ROOT = Path(r"D:\tempogo-mlops")
VALIDATOR = Path(__file__).resolve().parent / "validate_coco_bib.py"


def find_annotations(export_dir: Path) -> Path:
    candidates = list(export_dir.rglob("instances_default.json")) + list(
        export_dir.rglob("annotations.json")
    )
    if not candidates:
        raise FileNotFoundError(f"Nenhuma annotation COCO em {export_dir}")
    return candidates[0]


def find_images_dir(ann_path: Path) -> Path | None:
    # CVAT: images/default ; sintético: images/
    for rel in ("images/default", "images", "../images/default", "../images"):
        p = (ann_path.parent / rel).resolve()
        if p.is_dir():
            return p
    return None


def main() -> int:
    p = argparse.ArgumentParser()
    p.add_argument(
        "--export-dir",
        type=Path,
        required=True,
        help="Pasta descompactada do export CVAT",
    )
    p.add_argument("--dataset-name", default="tempogo-bib-cvat")
    p.add_argument("--project", default="TempoGo/S1b")
    p.add_argument(
        "--synthetic-ok",
        action="store_true",
        help="Permite publicar dataset marcado como sintético (só ops, não S1)",
    )
    args = p.parse_args()

    export_dir = args.export_dir.resolve()
    ann = find_annotations(export_dir)
    images = find_images_dir(ann)

    marker = export_dir / "SYNTHETIC.txt"
    if marker.exists() and not args.synthetic_ok:
        print("Recusado: dataset marcado sintético sem --synthetic-ok")
        return 2

    cmd = [sys.executable, str(VALIDATOR), str(ann)]
    if images:
        cmd += ["--images-dir", str(images)]
    print("validate:", " ".join(cmd))
    proc = subprocess.run(cmd, check=False, capture_output=True, text=True)
    print(proc.stdout)
    if proc.returncode != 0:
        print(proc.stderr)
        return proc.returncode

    task = Task.init(
        project_name=args.project,
        task_name=f"publish_dataset_{args.dataset_name}",
        task_type=Task.TaskTypes.data_processing,
        tags=["dataset", "cvat-export"],
    )
    task.connect({"export_dir": str(export_dir), "annotations": str(ann)})

    ds = Dataset.create(
        dataset_name=args.dataset_name,
        dataset_project=args.project,
        dataset_tags=["cvat", "bib", "coco"],
    )
    # incluir árvore do export
    ds.add_files(path=str(export_dir))
    ds.upload()
    ds.finalize()

    meta = {
        "dataset_id": ds.id,
        "dataset_name": args.dataset_name,
        "annotations": str(ann),
        "validator_stdout": proc.stdout.strip(),
        "synthetic": marker.exists(),
    }
    out = ROOT / "manifests" / f"dataset_{args.dataset_name}.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")
    task.upload_artifact("dataset_meta", artifact_object=str(out))
    task.get_logger().report_text(json.dumps(meta, ensure_ascii=False, indent=2))
    print(json.dumps(meta, ensure_ascii=False))
    task.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
