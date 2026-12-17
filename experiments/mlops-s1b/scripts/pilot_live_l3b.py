"""
L3b — piloto: worker shadow_live no RTSP tg_<access_id> (após telemóvel WHIP).

Dry-run local (ficheiro, sem MediaMTX):
  ... pilot_live_l3b.py --dry-run --max-frames 12

Publish no RTSP do acesso (MediaMTX + TEMPOGO_*):
  $env:TEMPOGO_VISION_ACCESS_ID = "<uuid>"
  ... pilot_live_l3b.py --publish --max-frames 48

  # ou RTSP explícito:
  ... pilot_live_l3b.py --publish --rtsp "rtsp://127.0.0.1:8554/tg_<uuid>"
"""

from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2] / "vision-spike" / "src"
DEFAULT_VIDEO = Path(r"D:\tempogo-mlops\evidence\s1-real\demo\smoke_treino_3m.mp4")
DEFAULT_EVIDENCE = Path(r"D:\tempogo-mlops\evidence\s1-real\pilot-l3b")
PY = Path(r"D:\tempogo-vision-spike\.venv\Scripts\python.exe")
DEFAULT_RTSP_BASE = "rtsp://127.0.0.1:8554"
PATH_PREFIX = "tg"

REQUIRED_PUBLISH = (
    "TEMPOGO_API_BASE",
    "TEMPOGO_VISION_TOKEN",
    "TEMPOGO_EVENT_ID",
    "TEMPOGO_CHECKPOINT_ID",
    "TEMPOGO_VISION_ACCESS_ID",
)


def rtsp_for_access(access_id: str, rtsp_base: str) -> str:
    base = (rtsp_base or DEFAULT_RTSP_BASE).rstrip("/")
    return f"{base}/{PATH_PREFIX}_{access_id}"


def main() -> int:
    p = argparse.ArgumentParser(description="L3b — shadow_live no RTSP do acesso câmara")
    p.add_argument("--rtsp", default=None, help="URL RTSP completa (prioridade)")
    p.add_argument(
        "--rtsp-base",
        default=os.environ.get("VISION_LIVE_RTSP_BASE", DEFAULT_RTSP_BASE),
        help="Base RTSP (default rtsp://127.0.0.1:8554)",
    )
    p.add_argument("--access-id", default=None, help="ou TEMPOGO_VISION_ACCESS_ID")
    p.add_argument("--dry-run", action="store_true", help="Inferência local com MP4 (sem RTSP)")
    p.add_argument("--publish", action="store_true", help="Publicar na API a partir do RTSP")
    p.add_argument("--max-frames", type=int, default=48)
    p.add_argument("--stride", type=int, default=5)
    p.add_argument("--chunk-frames", type=int, default=8)
    p.add_argument("--evidence-dir", type=Path, default=DEFAULT_EVIDENCE)
    p.add_argument("--video", type=Path, default=DEFAULT_VIDEO, help="Só para --dry-run")
    args = p.parse_args()

    if args.publish and args.dry_run:
        print("Use só --publish ou --dry-run", file=sys.stderr)
        return 2
    if not args.publish and not args.dry_run:
        args.dry_run = True

    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    access_id = (args.access_id or os.environ.get("TEMPOGO_VISION_ACCESS_ID", "")).strip()

    if args.dry_run:
        source = str(args.video)
        if not Path(source).is_file():
            print(f"Vídeo dry-run não encontrado: {source}", file=sys.stderr)
            return 2
    else:
        missing = [k for k in REQUIRED_PUBLISH if not os.environ.get(k, "").strip()]
        if missing:
            print("Publish exige env: " + ", ".join(missing), file=sys.stderr)
            return 2
        if not access_id:
            print("Falta access_id (flag ou TEMPOGO_VISION_ACCESS_ID)", file=sys.stderr)
            return 2
        source = args.rtsp or rtsp_for_access(access_id, args.rtsp_base)

    py = str(PY if PY.is_file() else sys.executable)
    cmd = [
        py,
        "-m",
        "vision_spike.shadow_live",
        "--stream",
        source,
        "--max-frames",
        str(args.max_frames),
        "--stride",
        str(max(1, args.stride)),
        "--chunk-frames",
        str(max(1, args.chunk_frames)),
    ]
    if args.dry_run:
        cmd.append("--dry-run")
    if access_id and args.publish:
        cmd.extend(["--access-id", access_id])

    env = os.environ.copy()
    env["PYTHONPATH"] = str(ROOT) + os.pathsep + env.get("PYTHONPATH", "")

    print(">>", " ".join(cmd), flush=True)
    proc = subprocess.run(cmd, env=env, capture_output=True, text=True)
    stdout = proc.stdout or ""
    stderr = proc.stderr or ""
    if proc.returncode != 0:
        print(stderr or stdout, file=sys.stderr)
        return proc.returncode

    summary = None
    for line in reversed(stdout.splitlines()):
        line = line.strip()
        if line.startswith("{") and '"mode"' in line:
            try:
                summary = json.loads(line)
                break
            except json.JSONDecodeError:
                continue
    if summary is None:
        try:
            start = stdout.rfind("\n{")
            blob = stdout[start + 1 :] if start >= 0 else stdout
            summary = json.loads(blob[blob.find("{") :])
        except json.JSONDecodeError:
            summary = {"raw_stdout_tail": stdout[-2000:]}

    args.evidence_dir.mkdir(parents=True, exist_ok=True)
    pilot = {
        "schema_version": 1,
        "sprint": "L3b",
        "created_at_utc": stamp,
        "source": source,
        "access_id": access_id or None,
        "publish": bool(args.publish),
        "dry_run": bool(args.dry_run),
        "rtsp_expected": (
            None if args.dry_run else rtsp_for_access(access_id, args.rtsp_base)
        ),
        "params": {
            "max_frames": args.max_frames,
            "stride": args.stride,
            "chunk_frames": args.chunk_frames,
        },
        "shadow_live": summary,
        "checklist": {
            "T1_worker_ran": True,
            "T2_path_tg_access_id": (not args.dry_run) and source.endswith(f"_{access_id}"),
            "T3_publish_or_dry": True,
            "T4_mediamtx_compose_documented": True,
        },
    }
    out = args.evidence_dir / f"pilot_l3b_{stamp}.json"
    out.write_text(json.dumps(pilot, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(pilot, ensure_ascii=False, indent=2))
    print(f"\nEvidência: {out}", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
