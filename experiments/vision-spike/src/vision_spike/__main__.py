"""CLI: python -m vision_spike --config D:/tempogo-vision-spike/config.yaml"""

from __future__ import annotations

import argparse
import json
import sys
import traceback
from datetime import datetime, timezone
from pathlib import Path

import yaml

from . import __version__
from .metrics import dump_predictions, evaluate, load_ground_truth
from .pipeline import build_detector, build_ocr, run_fullframe_pipeline, run_person_pipeline, run_roi_pipeline


def _path(value: str | Path) -> Path:
    return Path(value).expanduser().resolve()


def run(config_path: Path) -> int:
    cfg = yaml.safe_load(config_path.read_text(encoding="utf-8"))
    video = _path(cfg["video"])
    gt_path = _path(cfg["ground_truth"])
    out_dir = _path(cfg["out_dir"])
    evidence_root = out_dir / "evidence"
    reports = out_dir / "reports"
    reports.mkdir(parents=True, exist_ok=True)
    evidence_root.mkdir(parents=True, exist_ok=True)

    if not video.is_file():
        print(
            f"ERRO: vídeo ausente: {video}\n"
            "Coloque um vídeo autorizado e atualize config.yaml. "
            "A S1 não conclui sem vídeo real + ground truth.",
            file=sys.stderr,
        )
        return 2

    if not gt_path.is_file():
        print(f"ERRO: ground truth ausente: {gt_path}", file=sys.stderr)
        return 2

    ground_truth = load_ground_truth(gt_path)
    ocr_cfg = cfg.get("ocr", {})
    use_gpu = bool(ocr_cfg.get("use_gpu", True))
    languages = list(ocr_cfg.get("languages", ["en"]))
    min_conf = float(ocr_cfg.get("min_confidence", 0.3))
    bib_pattern = str(cfg.get("bib_pattern", r"^[0-9]{1,8}$"))
    stride = int(cfg.get("frame_stride", 5))
    roi = list(cfg.get("roi", [0.25, 0.35, 0.75, 0.75]))
    window = float(cfg.get("association_window_ms", 1000))
    resource_every = int(cfg.get("resources", {}).get("sample_every_n_frames", 10))
    yolox_cfg = cfg.get("yolox", {})
    pipelines = list(cfg.get("pipelines", ["roi_paddle", "roi_easy"]))

    ocr_cache: dict[str, object] = {}

    def ocr(kind: str):
        if kind not in ocr_cache:
            print(f"Carregando OCR: {kind} ...")
            ocr_cache[kind] = build_ocr(kind, use_gpu=use_gpu, languages=languages)
        return ocr_cache[kind]

    results = []
    comparison = {}

    for name in pipelines:
        print(f"\n=== Pipeline {name} ===")
        evidence_dir = evidence_root / name
        evidence_dir.mkdir(parents=True, exist_ok=True)
        try:
            if name.startswith("roi_"):
                engine = "paddle" if "paddle" in name else "easy"
                result = run_roi_pipeline(
                    name=name,
                    video=video,
                    roi=roi,
                    frame_stride=stride,
                    ocr=ocr(engine),
                    bib_pattern=bib_pattern,
                    min_confidence=min_conf,
                    evidence_dir=evidence_dir,
                    resource_every=resource_every,
                )
            elif name.startswith("fullframe_"):
                engine = "paddle" if "paddle" in name else "easy"
                result = run_fullframe_pipeline(
                    name=name,
                    video=video,
                    frame_stride=stride,
                    ocr=ocr(engine),
                    bib_pattern=bib_pattern,
                    min_confidence=min_conf,
                    evidence_dir=evidence_dir,
                    resource_every=resource_every,
                )
            elif name.startswith("person_"):
                engine = "paddle" if "paddle" in name else "easy"
                det_kind = "yolox" if "yolox" in name else "hog"
                try:
                    detector = build_detector(det_kind, yolox_cfg)
                except FileNotFoundError as exc:
                    print(f"PULADO: {exc}")
                    results.append(
                        {
                            "name": name,
                            "skipped_reason": str(exc),
                            "metrics": None,
                            "resources": None,
                        }
                    )
                    continue
                result = run_person_pipeline(
                    name=name,
                    video=video,
                    frame_stride=stride,
                    ocr=ocr(engine),
                    detector=detector,
                    bib_pattern=bib_pattern,
                    min_confidence=min_conf,
                    evidence_dir=evidence_dir,
                    resource_every=resource_every,
                    torso_top=float(yolox_cfg.get("torso_top", 0.15)),
                    torso_bottom=float(yolox_cfg.get("torso_bottom", 0.65)),
                )
            else:
                print(f"Pipeline desconhecido: {name}")
                continue

            pred_path = reports / f"predictions_{name}.jsonl"
            dump_predictions(pred_path, result.predictions)
            metrics = evaluate(ground_truth, result.predictions, window)
            metrics_path = reports / f"metrics_{name}.json"
            metrics_path.write_text(
                json.dumps(
                    {"pipeline": name, "metrics": metrics, "resources": result.resources},
                    ensure_ascii=False,
                    indent=2,
                    default=str,
                ),
                encoding="utf-8",
            )
            print(
                f"exact_match_rate={metrics['exact_match_rate']} "
                f"recall={metrics['recall_passage']} "
                f"missed={metrics['missed']} "
                f"fps={result.resources.get('fps_effective')}"
            )
            entry = {
                "name": name,
                "skipped_reason": None,
                "metrics": metrics,
                "resources": result.resources,
                "predictions_path": str(pred_path),
                "metrics_path": str(metrics_path),
            }
            results.append(entry)
            comparison[name] = {
                "exact_match_rate": metrics["exact_match_rate"],
                "recall_passage": metrics["recall_passage"],
                "missed": metrics["missed"],
                "duplicates_extra": metrics["duplicates_extra"],
                "identity_swap": metrics["identity_swap"],
                "cer_mean": metrics["cer_mean"],
                "time_error_ms": metrics["time_error_ms"],
                "fps_effective": result.resources.get("fps_effective"),
                "rss_mb_peak": result.resources.get("rss_mb_peak"),
                "gpu_mem_mb_peak": result.resources.get("gpu_mem_mb_peak"),
            }
        except Exception as exc:
            print(f"FALHA em {name}: {exc}", file=sys.stderr)
            traceback.print_exc()
            results.append({"name": name, "skipped_reason": f"error: {exc}", "metrics": None})

    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    summary = {
        "sprint": "S1",
        "vision_spike_version": __version__,
        "generated_at_utc": stamp,
        "config": str(config_path),
        "video": str(video),
        "ground_truth": str(gt_path),
        "n_ground_truth": len(ground_truth),
        "comparison": comparison,
        "results": results,
        "decision_note": (
            "Aplicar limiares de experiments/vision-spike/CRITERIOS.md "
            "somente sobre estes números medidos. Sem vídeo autorizado a S1 permanece incompleta."
        ),
    }
    summary_path = reports / f"summary_{stamp}.json"
    summary_path.write_text(
        json.dumps(summary, ensure_ascii=False, indent=2, default=str),
        encoding="utf-8",
    )
    latest = reports / "summary_latest.json"
    latest.write_text(summary_path.read_text(encoding="utf-8"), encoding="utf-8")
    print(f"\nResumo: {summary_path}")
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="TempoGo vision-spike S1 (isolado)")
    parser.add_argument(
        "--config",
        type=Path,
        default=Path(r"D:\tempogo-vision-spike\config.yaml"),
        help="Caminho do config.yaml",
    )
    args = parser.parse_args(argv)
    if not args.config.is_file():
        print(
            f"Config não encontrado: {args.config}\n"
            "Copie experiments/vision-spike/config.example.yaml "
            "para D:/tempogo-vision-spike/config.yaml",
            file=sys.stderr,
        )
        return 2
    return run(args.config.resolve())


if __name__ == "__main__":
    raise SystemExit(main())
