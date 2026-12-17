"""
A3 rápido — infere só nos timestamps do cruzamentos.jsonl (seek no vídeo).

  $env:PYTHONPATH = "C:\\CURSOR\\cronocheckpoint\\experiments\\vision-spike\\src"
  D:\\tempogo-vision-spike\\.venv\\Scripts\\python.exe `
    C:\\CURSOR\\cronocheckpoint\\experiments\\mlops-s1b\\scripts\\eval_s1_at_crossings.py
"""

from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

import cv2

ROOT = Path(__file__).resolve().parents[2] / "vision-spike" / "src"
sys.path.insert(0, str(ROOT))

from vision_spike.bib import bib_pattern  # noqa: E402
from vision_spike.bib_detector import BibFrcnnDetector  # noqa: E402
from vision_spike.metrics import Prediction, evaluate, load_ground_truth  # noqa: E402
from vision_spike.ocr_engines import PaddleEngine, best_bib  # noqa: E402
from vision_spike.video import frame_time_ms, open_video  # noqa: E402


def read_frame_at(cap: cv2.VideoCapture, frame_index: int):
    cap.set(cv2.CAP_PROP_POS_FRAMES, float(frame_index))
    ok, frame = cap.read()
    return ok, frame


def main() -> int:
    p = argparse.ArgumentParser()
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
    p.add_argument("--window-ms", type=float, default=1000.0)
    p.add_argument("--bib-digits", type=int, default=4)
    p.add_argument("--min-confidence", type=float, default=0.3)
    p.add_argument("--score-thresh", type=float, default=0.4)
    args = p.parse_args()

    gt = load_ground_truth(args.gt)
    cap, info = open_video(args.video)
    fps = info.fps

    # timestamps únicos (vários bibs no mesmo frame)
    unique_ms = sorted({g.crossing_at_ms for g in gt})

    ocr = PaddleEngine(use_gpu=False)
    detector = BibFrcnnDetector()
    pattern = bib_pattern(args.bib_digits if args.bib_digits > 0 else None)
    prefer = args.bib_digits if args.bib_digits > 0 else None

    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    out_dir = args.out_root / f"eval_at_gt_{stamp}"
    frames_dir = out_dir / "frames"
    frames_dir.mkdir(parents=True, exist_ok=True)

    preds: list[Prediction] = []
    try:
        for t_ms in unique_ms:
            fi = int(round((t_ms / 1000.0) * fps))
            fi = max(0, min(max(0, info.frame_count - 1), fi))
            ok, frame = read_frame_at(cap, fi)
            if not ok or frame is None:
                continue
            actual_ms = frame_time_ms(fi, fps)
            h, w = frame.shape[:2]
            dets = detector.detect(frame, score_thresh=args.score_thresh)
            for x0, y0, x1, y1, det_score in dets:
                x0 = max(0, min(w - 1, x0))
                y0 = max(0, min(h - 1, y0))
                x1 = max(x0 + 1, min(w, x1))
                y1 = max(y0 + 1, min(h, y1))
                pad = 4
                crop = frame[
                    max(0, y0 - pad) : min(h, y1 + pad),
                    max(0, x0 - pad) : min(w, x1 + pad),
                ]
                bib, conf, _ = best_bib(
                    ocr.read(crop),
                    pattern,
                    args.min_confidence,
                    prefer_digits=prefer,
                )
                preds.append(
                    Prediction(
                        pipeline="bib-detector@gt",
                        frame_index=fi,
                        time_ms=actual_ms,
                        bib=bib,
                        confidence=float(conf or 0.0),
                        box=(x0, y0, x1, y1),
                        extras={"det_score": det_score, "gt_t_ms": t_ms},
                    )
                )
            # evidência leve: guardar frame bruto ocasionalmente
            if len(unique_ms) <= 80:
                cv2.imwrite(str(frames_dir / f"f{fi:06d}.jpg"), frame)
    finally:
        cap.release()

    metrics = evaluate(gt, preds, window_ms=args.window_ms)
    light = {k: v for k, v in metrics.items() if k != "associations"}
    light["mode"] = "eval_at_crossings"
    light["n_unique_timestamps"] = len(unique_ms)
    light["video"] = str(args.video)
    light["ground_truth"] = str(args.gt)
    light["out_dir"] = str(out_dir)
    light["fps"] = fps
    em = metrics.get("exact_match_rate")
    rc = metrics.get("recall_passage")
    light["decision_draft"] = (
        "go"
        if (em is not None and rc is not None and em >= 0.80 and rc >= 0.85)
        else (
            "no-go"
            if (em is not None and rc is not None and (em < 0.50 or rc < 0.60))
            else "revisar"
        )
    )

    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "metrics.json").write_text(
        json.dumps(metrics, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    (out_dir / "metrics_light.json").write_text(
        json.dumps(light, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print(json.dumps(light, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
