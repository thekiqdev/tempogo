#!/usr/bin/env python3
"""CLI Etapa 1 — wrapper sobre vision_spike.demo_render."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1] / "src"
sys.path.insert(0, str(ROOT))

from vision_spike.demo_render import (  # noqa: E402
    DEFAULT_ANN,
    DEFAULT_IMAGES,
    DEFAULT_OUT,
    new_run_dir,
    run_gt_coco,
    run_video,
    save_summary,
)


def main() -> int:
    p = argparse.ArgumentParser(description="Render demo overlay (Etapa 1)")
    p.add_argument("--mode", choices=["gt-coco", "video-roi", "video-hog"], default="gt-coco")
    p.add_argument("--annotations", type=Path, default=DEFAULT_ANN)
    p.add_argument("--images-dir", type=Path, default=DEFAULT_IMAGES)
    p.add_argument(
        "--video",
        type=Path,
        default=Path(r"D:\tempogo-vision-spike\videos\smoke_synthetic.mp4"),
    )
    p.add_argument("--out-dir", type=Path, default=DEFAULT_OUT)
    p.add_argument("--roi", type=float, nargs=4, default=[0.20, 0.25, 0.80, 0.80])
    p.add_argument("--stride", type=int, default=5)
    p.add_argument("--min-confidence", type=float, default=0.3)
    p.add_argument("--fps", type=float, default=2.0)
    p.add_argument("--max-frames", type=int, default=None)
    args = p.parse_args()

    out_dir, stamp = new_run_dir(args.out_dir, args.mode)
    if args.mode == "gt-coco":
        summary = run_gt_coco(
            annotations=args.annotations,
            images_dir=args.images_dir,
            out_dir=out_dir,
            min_confidence=args.min_confidence,
            fps=args.fps,
        )
    else:
        summary = run_video(
            mode=args.mode,
            video=args.video,
            out_dir=out_dir,
            roi=list(args.roi),
            stride=args.stride,
            min_confidence=args.min_confidence,
            max_frames=args.max_frames,
        )
    path = save_summary(out_dir, summary, stamp)
    light = {k: v for k, v in summary.items() if k != "predictions"}
    print(json.dumps(light, ensure_ascii=False, indent=2))
    print(f"summary: {path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
