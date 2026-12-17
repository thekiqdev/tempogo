"""
A2/A3 — Corre bib-detector no vídeo e mede métricas S1 vs cruzamentos.jsonl.

  $env:PYTHONPATH = "C:\\CURSOR\\cronocheckpoint\\experiments\\vision-spike\\src"
  D:\\tempogo-vision-spike\\.venv\\Scripts\\python.exe `
    C:\\CURSOR\\cronocheckpoint\\experiments\\mlops-s1b\\scripts\\eval_s1_bib_detector.py `
    --max-frames 0

--max-frames 0 = vídeo inteiro.
"""

from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2] / "vision-spike" / "src"
sys.path.insert(0, str(ROOT))

from vision_spike.demo_render import run_video_bib_detector  # noqa: E402
from vision_spike.metrics import Prediction, evaluate, load_ground_truth  # noqa: E402


def main() -> int:
    p = argparse.ArgumentParser(description="Avaliação S1 — bib-detector vs cruzamentos")
    p.add_argument(
        "--video",
        type=Path,
        default=Path(r"D:\tempogo-mlops\evidence\s1-real\demo\uploads\3m corrida teste.mp4"),
    )
    p.add_argument(
        "--gt",
        type=Path,
        default=Path(r"D:\tempogo-vision-spike\ground_truth\cruzamentos.jsonl"),
    )
    p.add_argument(
        "--out-root",
        type=Path,
        default=Path(r"D:\tempogo-mlops\evidence\s1-real\cruzamentos"),
    )
    p.add_argument("--stride", type=int, default=3)
    p.add_argument("--max-frames", type=int, default=0, help="0 = sem limite")
    p.add_argument("--window-ms", type=float, default=1000.0)
    p.add_argument("--bib-digits", type=int, default=4)
    p.add_argument("--min-confidence", type=float, default=0.3)
    args = p.parse_args()

    if not args.video.is_file():
        raise SystemExit(f"Vídeo em falta: {args.video}")
    if not args.gt.is_file():
        raise SystemExit(f"GT em falta: {args.gt} — correr build_cruzamentos_from_cvat.py")

    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    out_dir = args.out_root / f"eval_{stamp}"
    out_dir.mkdir(parents=True, exist_ok=True)

    max_frames = None if args.max_frames <= 0 else args.max_frames
    digits = args.bib_digits if args.bib_digits > 0 else None

    print("A correr bib-detector…", flush=True)
    summary = run_video_bib_detector(
        video=args.video,
        out_dir=out_dir,
        stride=max(1, args.stride),
        min_confidence=args.min_confidence,
        max_frames=max_frames,
        bib_digits=digits,
        track=True,
    )

    preds = [
        Prediction(
            pipeline="video-bib-detector",
            frame_index=int(r["frame"]),
            time_ms=float(r["t_ms"]),
            bib=r.get("pred"),
            confidence=float(r.get("ocr_conf") or 0.0),
            box=tuple(r["box"]) if r.get("box") else None,
            extras={
                "track_id": r.get("track_id"),
                "held": r.get("held"),
                "det_score": r.get("det_score"),
            },
        )
        for r in (summary.get("predictions") or [])
    ]

    gt = load_ground_truth(args.gt)
    metrics = evaluate(gt, preds, window_ms=args.window_ms)
    # resumo sem lista enorme no stdout
    light = {k: v for k, v in metrics.items() if k != "associations"}
    light["pipeline_summary"] = {
        k: summary.get(k)
        for k in (
            "n_frames_written",
            "n_detections",
            "n_with_number",
            "n_held",
            "tracking",
            "bib_digits",
        )
    }
    light["video"] = str(args.video)
    light["ground_truth"] = str(args.gt)
    light["out_dir"] = str(out_dir)
    light["decision_hints"] = {
        "go_exact_match_ge": 0.80,
        "go_recall_ge": 0.85,
        "exact_match_rate": metrics.get("exact_match_rate"),
        "recall_passage": metrics.get("recall_passage"),
    }

    (out_dir / "metrics.json").write_text(
        json.dumps(metrics, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    (out_dir / "metrics_light.json").write_text(
        json.dumps(light, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    (out_dir / "pipeline_summary.json").write_text(
        json.dumps({k: v for k, v in summary.items() if k != "predictions"}, indent=2),
        encoding="utf-8",
    )

    print(json.dumps(light, ensure_ascii=False, indent=2), flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
