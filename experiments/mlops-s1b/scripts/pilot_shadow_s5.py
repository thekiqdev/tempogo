"""
Sprint 5 — piloto sombra (vídeo gravado → candidatos + estatísticas).

Sem API (dry-run por defeito). Com TEMPOGO_* definidos, pode publicar.

  $env:PYTHONPATH = "C:\\CURSOR\\cronocheckpoint\\experiments\\vision-spike\\src"
  D:\\tempogo-vision-spike\\.venv\\Scripts\\python.exe `
    C:\\CURSOR\\cronocheckpoint\\experiments\\mlops-s1b\\scripts\\pilot_shadow_s5.py `
    --max-frames 40
"""

from __future__ import annotations

import argparse
import json
import sys
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2] / "vision-spike" / "src"
sys.path.insert(0, str(ROOT))

from vision_spike.metrics import load_ground_truth  # noqa: E402
from vision_spike.shadow_worker import (  # noqa: E402
    DEFAULT_MANIFEST,
    DEFAULT_SHADOW_ROOT,
    run_shadow,
)


def main() -> int:
    p = argparse.ArgumentParser()
    p.add_argument(
        "--video",
        type=Path,
        default=Path(r"D:\tempogo-mlops\evidence\s1-real\demo\uploads\3m corrida teste.mp4"),
    )
    p.add_argument("--manifest", type=Path, default=DEFAULT_MANIFEST)
    p.add_argument(
        "--gt",
        type=Path,
        default=Path(r"D:\tempogo-vision-spike\ground_truth\cruzamentos.jsonl"),
    )
    p.add_argument("--out-root", type=Path, default=DEFAULT_SHADOW_ROOT)
    p.add_argument("--stride", type=int, default=5)
    p.add_argument("--max-frames", type=int, default=40)
    p.add_argument("--bib-digits", type=int, default=4)
    args = p.parse_args()

    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    summary = run_shadow(
        video=args.video,
        manifest_path=args.manifest,
        out_root=args.out_root,
        stride=max(1, args.stride),
        max_frames=args.max_frames if args.max_frames > 0 else None,
        bib_digits=args.bib_digits if args.bib_digits > 0 else None,
        track=True,
    )

    events_path = Path(summary["events_path"])
    candidates = [
        json.loads(line)
        for line in events_path.read_text(encoding="utf-8").splitlines()
        if line.strip()
    ]
    bibs = Counter(c["bib"] for c in candidates)
    locked_n = sum(1 for c in candidates if c.get("locked"))
    held_n = sum(1 for c in candidates if c.get("held"))

    gt_bibs: set[str] = set()
    if args.gt.is_file():
        gt_bibs = {g.bib for g in load_ground_truth(args.gt)}
    hit = sorted(b for b in bibs if b in gt_bibs)
    miss_gt = sorted(gt_bibs - set(bibs.keys()))
    extra = sorted(b for b in bibs if b not in gt_bibs)

    pilot = {
        "schema_version": 1,
        "sprint": 5,
        "mode": "pilot_shadow_dry_run",
        "stamp": stamp,
        "video": str(args.video),
        "run_id": summary.get("run_id"),
        "out_dir": summary.get("out_dir"),
        "n_frames": summary.get("n_frames"),
        "n_detections": summary.get("n_detections"),
        "n_candidates": len(candidates),
        "n_locked": locked_n,
        "n_held": held_n,
        "unique_bibs": len(bibs),
        "bib_counts_top": bibs.most_common(15),
        "gt_unique_bibs": len(gt_bibs),
        "bibs_in_gt": hit,
        "n_bibs_in_gt": len(hit),
        "gt_bibs_not_seen_in_pilot_window": miss_gt[:30],
        "bibs_not_in_gt": extra[:30],
        "note": (
            "Janela limitada por max_frames/stride — não substitui eval_at_crossings. "
            "API/UI revisão e2e pendente se Postgres offline."
        ),
        "manual_capture_intact": True,
        "wiclax_untouched": True,
    }

    out = Path(summary["out_dir"]) / "pilot_s5.json"
    out.write_text(json.dumps(pilot, ensure_ascii=False, indent=2), encoding="utf-8")
    report_dir = Path(r"D:\tempogo-mlops\evidence\s1-real\pilot-s5")
    report_dir.mkdir(parents=True, exist_ok=True)
    copy = report_dir / f"pilot_{stamp}.json"
    copy.write_text(out.read_text(encoding="utf-8"), encoding="utf-8")
    print(json.dumps(pilot, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
