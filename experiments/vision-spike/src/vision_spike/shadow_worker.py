"""
Worker de inferência sombra (P4) — fora do monólito TempoGo.

  $env:PYTHONPATH = "C:\\CURSOR\\cronocheckpoint\\experiments\\vision-spike\\src"
  D:\\tempogo-vision-spike\\.venv\\Scripts\\python.exe -m vision_spike.shadow_worker \\
    --video "D:\\…\\corrida.mp4" \\
    --manifest "D:\\tempogo-mlops\\manifests\\bib_detector_frcnn_mobilenet.manifest.json"

Contrato: experiments/mlops-s1b/docs/contrato-worker-sombra-p4.md
"""

from __future__ import annotations

import argparse
import json
import shutil
import uuid
from datetime import datetime, timezone
from pathlib import Path

from .demo_render import run_video_bib_detector

DEFAULT_MANIFEST = Path(
    r"D:\tempogo-mlops\manifests\bib_detector_frcnn_mobilenet.manifest.json"
)
DEFAULT_SHADOW_ROOT = Path(r"D:\tempogo-mlops\evidence\shadow")


def _utc_stamp() -> str:
    return datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")


def load_manifest(path: Path) -> dict:
    data = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(data, dict):
        raise ValueError(f"Manifesto inválido: {path}")
    return data


def candidate_client_event_id(run_id: str, row: dict, bib: str) -> str:
    """UUID estável por corrida+frame+track+bib (idempotência em retry)."""
    key = (
        f"{run_id}|{row.get('frame')}|{row.get('track_id')}|"
        f"{bib}|{row.get('t_ms')}"
    )
    return str(uuid.uuid5(uuid.NAMESPACE_URL, key))


def predictions_to_candidates(
    predictions: list[dict],
    *,
    run_id: str,
    video: Path,
    manifest_path: Path,
    manifest: dict,
) -> list[dict]:
    model_version = str(manifest.get("name") or "unknown")
    artifact = manifest.get("artifact") or {}
    sha = artifact.get("sha256")
    events: list[dict] = []
    for row in predictions:
        bib = row.get("pred")
        if not bib:
            continue
        events.append(
            {
                "schema_version": 1,
                "event_type": "bib_candidate",
                "mode": "shadow",
                "client_event_id": candidate_client_event_id(run_id, row, bib),
                "bib": bib,
                "t_ms": row.get("t_ms"),
                "conf": row.get("ocr_conf"),
                "box": row.get("box"),
                "track_id": row.get("track_id"),
                "frame": row.get("frame"),
                "det_score": row.get("det_score"),
                "held": bool(row.get("held")),
                "locked": bool(row.get("locked")),
                "model_version": model_version,
                "manifest_path": str(manifest_path),
                "artifact_sha256": sha,
                "video": str(video),
                "video_ref": Path(video).name,
                "run_id": run_id,
            }
        )
    return events


def write_jsonl(path: Path, rows: list[dict]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8") as fh:
        for row in rows:
            fh.write(json.dumps(row, ensure_ascii=False) + "\n")


def run_shadow(
    *,
    video: Path,
    manifest_path: Path,
    out_root: Path = DEFAULT_SHADOW_ROOT,
    stride: int = 3,
    max_frames: int | None = None,
    bib_digits: int | None = 4,
    min_confidence: float = 0.3,
    score_thresh: float = 0.4,
    track: bool = True,
) -> dict:
    if not video.is_file():
        raise FileNotFoundError(f"Vídeo não encontrado: {video}")
    if not manifest_path.is_file():
        raise FileNotFoundError(f"Manifesto não encontrado: {manifest_path}")

    manifest = load_manifest(manifest_path)
    run_id = f"shadow_{_utc_stamp()}"
    out_dir = out_root / run_id
    out_dir.mkdir(parents=True, exist_ok=True)

    # Cópia do manifesto na pasta da corrida (auditoria)
    shutil.copy2(manifest_path, out_dir / "manifest.json")

    pipeline = run_video_bib_detector(
        video=video,
        out_dir=out_dir,
        stride=stride,
        min_confidence=min_confidence,
        score_thresh=score_thresh,
        max_frames=max_frames,
        bib_digits=bib_digits,
        track=track,
    )

    candidates = predictions_to_candidates(
        pipeline.get("predictions") or [],
        run_id=run_id,
        video=video,
        manifest_path=manifest_path,
        manifest=manifest,
    )
    events_path = out_dir / "candidates.jsonl"
    write_jsonl(events_path, candidates)

    summary = {
        "schema_version": 1,
        "mode": "shadow",
        "run_id": run_id,
        "video": str(video),
        "manifest_path": str(manifest_path),
        "model_version": manifest.get("name"),
        "artifact_sha256": (manifest.get("artifact") or {}).get("sha256"),
        "tracking": pipeline.get("tracking"),
        "bib_digits": pipeline.get("bib_digits"),
        "stride": stride,
        "max_frames": max_frames,
        "n_frames": pipeline.get("n_frames_written"),
        "n_detections": pipeline.get("n_detections"),
        "n_candidates": len(candidates),
        "n_held": pipeline.get("n_held"),
        "events_path": str(events_path),
        "overlay_mp4": pipeline.get("mp4"),
        "frames_dir": pipeline.get("frames_dir"),
        "out_dir": str(out_dir),
    }
    (out_dir / "summary.json").write_text(
        json.dumps(summary, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    return summary


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description="Worker sombra TempoGo (P4) — só ficheiros locais")
    p.add_argument("--video", type=Path, required=True)
    p.add_argument("--manifest", type=Path, default=DEFAULT_MANIFEST)
    p.add_argument("--out-root", type=Path, default=DEFAULT_SHADOW_ROOT)
    p.add_argument("--stride", type=int, default=3)
    p.add_argument(
        "--max-frames",
        type=int,
        default=None,
        help="Limite de frames; omitir = vídeo inteiro",
    )
    p.add_argument("--bib-digits", type=int, default=4)
    p.add_argument("--min-confidence", type=float, default=0.3)
    p.add_argument("--score-thresh", type=float, default=0.4)
    p.add_argument("--no-track", action="store_true")
    args = p.parse_args(argv)

    digits = args.bib_digits if args.bib_digits > 0 else None
    summary = run_shadow(
        video=args.video,
        manifest_path=args.manifest,
        out_root=args.out_root,
        stride=max(1, args.stride),
        max_frames=args.max_frames,
        bib_digits=digits,
        min_confidence=args.min_confidence,
        score_thresh=args.score_thresh,
        track=not args.no_track,
    )
    print(json.dumps(summary, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
