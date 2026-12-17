"""
A1 — Gera rascunho de cruzamentos.jsonl a partir do export CVAT COCO.

Usa o número anotado por humano e o índice no nome do ficheiro
(frame_000340.PNG → frame 340 → t_ms = frame/fps*1000).

  D:\\tempogo-vision-spike\\.venv\\Scripts\\python.exe `
    C:\\CURSOR\\cronocheckpoint\\experiments\\mlops-s1b\\scripts\\build_cruzamentos_from_cvat.py

Revisar o JSONL antes de declarar Go (tempos = instante do frame anotado, não linha de chegada).
"""

from __future__ import annotations

import argparse
import json
import re
from pathlib import Path

_FRAME_RE = re.compile(r"frame[_\-]?(\d+)", re.I)


def frame_index(file_name: str) -> int | None:
    m = _FRAME_RE.search(Path(file_name).stem)
    return int(m.group(1)) if m else None


def main() -> int:
    p = argparse.ArgumentParser()
    p.add_argument(
        "--ann",
        type=Path,
        default=Path(r"D:\tempogo-mlops\datasets\exports\treino_3m_corrida\annotations\instances_default.json"),
    )
    p.add_argument("--fps", type=float, default=60.0)
    p.add_argument(
        "--out",
        type=Path,
        default=Path(r"D:\tempogo-vision-spike\ground_truth\cruzamentos.jsonl"),
    )
    p.add_argument(
        "--notes",
        default="derivado de frame CVAT (humano); tempo = frame/fps",
    )
    args = p.parse_args()

    data = json.loads(args.ann.read_text(encoding="utf-8"))
    id_to_file = {im["id"]: im["file_name"] for im in data["images"]}
    rows: list[dict] = []
    for i, a in enumerate(data["annotations"], start=1):
        attrs = a.get("attributes") or {}
        bib = attrs.get("number")
        if bib is None:
            continue
        bib = str(bib)
        file_name = id_to_file.get(a["image_id"], "")
        fi = frame_index(file_name)
        if fi is None:
            continue
        t_ms = (fi / float(args.fps)) * 1000.0
        rows.append(
            {
                "crossing_id": f"cvat-{i:03d}",
                "bib": bib,
                "crossing_at_ms": round(t_ms, 3),
                "notes": f"{args.notes}; file={file_name}",
            }
        )
    rows.sort(key=lambda r: r["crossing_at_ms"])

    args.out.parent.mkdir(parents=True, exist_ok=True)
    with args.out.open("w", encoding="utf-8") as fh:
        for r in rows:
            fh.write(json.dumps(r, ensure_ascii=False) + "\n")

    print(json.dumps({"out": str(args.out), "n": len(rows), "fps": args.fps}, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
