#!/usr/bin/env python3
"""
Avalia PaddleOCR vs EasyOCR em crops de peito exportados do CVAT (COCO).

Requer o venv do spike S1 (Paddle/Easy), não o .venv-train.
Não declara S1 concluída: só corre se --allow-synthetic ou se o export
não estiver marcado como sintético.

Saída: JSON de métricas exact-match / CER por engine (valores medidos).
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

BIB_RE = __import__("re").compile(r"^[0-9]{1,8}$")


def cer(ref: str, hyp: str) -> float:
    if not ref and not hyp:
        return 0.0
    # Levenshtein simples
    n, m = len(ref), len(hyp)
    dp = list(range(m + 1))
    for i in range(1, n + 1):
        prev, dp = dp, [i] + [0] * m
        for j in range(1, m + 1):
            cost = 0 if ref[i - 1] == hyp[j - 1] else 1
            dp[j] = min(prev[j] + 1, dp[j - 1] + 1, prev[j - 1] + cost)
    return dp[m] / max(1, n)


def load_coco(ann_path: Path, images_dir: Path):
    data = json.loads(ann_path.read_text(encoding="utf-8"))
    id_to_file = {im["id"]: im["file_name"] for im in data["images"]}
    samples = []
    for a in data["annotations"]:
        number = (a.get("attributes") or {}).get("number")
        if not isinstance(number, str) or not BIB_RE.fullmatch(number):
            continue
        bbox = a.get("bbox")
        if not bbox or len(bbox) != 4:
            continue
        fname = id_to_file[a["image_id"]]
        img_path = images_dir / Path(fname).name
        if not img_path.is_file():
            # CVAT nested
            alt = images_dir / fname
            img_path = alt if alt.is_file() else img_path
        samples.append({"path": img_path, "bbox": bbox, "number": number, "id": a.get("id")})
    return samples


def crop(img, bbox):
    import cv2

    x, y, w, h = [int(v) for v in bbox]
    x2, y2 = x + max(1, w), y + max(1, h)
    return img[y:y2, x:x2]


def run_engine(name: str, samples: list, use_gpu: bool) -> dict:
    import cv2
    from vision_spike.ocr_engines import EasyEngine, PaddleEngine, best_bib  # type: ignore

    if name == "paddle":
        engine = PaddleEngine(use_gpu=use_gpu)
    elif name == "easy":
        engine = EasyEngine(use_gpu=use_gpu)
    else:
        raise ValueError(name)

    preds = []
    exact = 0
    cers = []
    for s in samples:
        img = cv2.imread(str(s["path"]))
        if img is None:
            preds.append({**s, "pred": "", "ok": False, "error": "read_fail"})
            continue
        roi = crop(img, s["bbox"])
        hits = engine.read(roi)
        text, conf, _ = best_bib(hits, pattern=r"^[0-9]{1,8}$", min_confidence=0.3)
        text = text or ""
        ok = text == s["number"]
        exact += int(ok)
        if text:
            cers.append(cer(s["number"], text))
        preds.append(
            {
                "id": s["id"],
                "gt": s["number"],
                "pred": text,
                "conf": conf,
                "ok": ok,
            }
        )

    n = max(1, len(samples))
    return {
        "engine": name,
        "n": len(samples),
        "exact_match": exact / n,
        "cer_mean": (sum(cers) / len(cers)) if cers else None,
        "predictions": preds,
    }


def main() -> int:
    p = argparse.ArgumentParser()
    p.add_argument("--annotations", type=Path, required=True)
    p.add_argument("--images-dir", type=Path, required=True)
    p.add_argument("--out", type=Path, required=True)
    p.add_argument("--allow-synthetic", action="store_true")
    p.add_argument("--use-gpu", action="store_true")
    p.add_argument(
        "--engines",
        default="paddle,easy",
        help="Lista separada por vírgula: paddle, easy (correr em separado se torch/paddle colidirem).",
    )
    args = p.parse_args()

    if "synthetic" in str(args.annotations).lower() and not args.allow_synthetic:
        print("Recusado: caminho parece sintético. Use --allow-synthetic só para smoke de pipeline.")
        return 2

    samples = load_coco(args.annotations, args.images_dir)
    if not samples:
        print("Nenhuma anotação válida")
        return 1

    engines = [e.strip() for e in str(args.engines).split(",") if e.strip()]
    results = {}
    for name in engines:
        try:
            results[name] = run_engine(name, samples, args.use_gpu)
        except Exception as exc:  # noqa: BLE001 — evidência de ensaio
            results[name] = {
                "engine": name,
                "n": len(samples),
                "exact_match": None,
                "cer_mean": None,
                "error": f"{type(exc).__name__}: {exc}",
                "predictions": [],
            }
    # strip heavy preds duplication in summary
    summary = {
        k: {kk: vv for kk, vv in v.items() if kk != "predictions"}
        for k, v in results.items()
    }
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(
        json.dumps({"summary": summary, "detail": results}, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    print(json.dumps(summary, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    # garantir import vision_spike
    root = Path(__file__).resolve().parents[2] / "vision-spike" / "src"
    sys.path.insert(0, str(root))
    raise SystemExit(main())
