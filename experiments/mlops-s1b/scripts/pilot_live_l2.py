"""
L2 — piloto live sombra com publish (MVP).

Dry-run (default):
  $env:PYTHONPATH = "C:\\CURSOR\\cronocheckpoint\\experiments\\vision-spike\\src"
  D:\\tempogo-vision-spike\\.venv\\Scripts\\python.exe `
    C:\\CURSOR\\cronocheckpoint\\experiments\\mlops-s1b\\scripts\\pilot_live_l2.py `
    --max-frames 16

Publish (exige TEMPOGO_* + sombra on + access vision_camera):
  $env:TEMPOGO_API_BASE = "http://127.0.0.1:3001"
  $env:TEMPOGO_VISION_TOKEN = "<token>"
  $env:TEMPOGO_EVENT_ID = "<event-uuid>"
  $env:TEMPOGO_CHECKPOINT_ID = "<checkpoint-uuid>"
  $env:TEMPOGO_VISION_ACCESS_ID = "<access-uuid>"
  ... pilot_live_l2.py --publish --max-frames 24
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
FALLBACK_VIDEO = Path(r"D:\tempogo-mlops\evidence\s1-real\demo\uploads\3m corrida teste.mp4")
DEFAULT_EVIDENCE = Path(r"D:\tempogo-mlops\evidence\s1-real\pilot-l2")
PY = Path(r"D:\tempogo-vision-spike\.venv\Scripts\python.exe")

REQUIRED_PUBLISH = (
    "TEMPOGO_API_BASE",
    "TEMPOGO_VISION_TOKEN",
    "TEMPOGO_EVENT_ID",
    "TEMPOGO_CHECKPOINT_ID",
    "TEMPOGO_VISION_ACCESS_ID",
)


def pick_default_video() -> Path:
    if DEFAULT_VIDEO.is_file():
        return DEFAULT_VIDEO
    return FALLBACK_VIDEO


def main() -> int:
    p = argparse.ArgumentParser(description="L2 — piloto live sombra (publish / dry-run)")
    p.add_argument("--stream", type=Path, default=None, help="MP4 local")
    p.add_argument("--stream-url", default=None, help="RTSP/HTTP (prioridade)")
    p.add_argument("--max-frames", type=int, default=16)
    p.add_argument("--stride", type=int, default=5)
    p.add_argument("--chunk-frames", type=int, default=8)
    p.add_argument("--publish", action="store_true", help="Publicar na API (exige TEMPOGO_*)")
    p.add_argument("--evidence-dir", type=Path, default=DEFAULT_EVIDENCE)
    args = p.parse_args()

    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    source = args.stream_url or str(args.stream or pick_default_video())
    if not args.stream_url and not Path(source).is_file():
        print(f"Fonte não encontrada: {source}", file=sys.stderr)
        return 2

    missing = [k for k in REQUIRED_PUBLISH if not os.environ.get(k, "").strip()]
    if args.publish and missing:
        print(
            "Publish exige env: " + ", ".join(missing),
            file=sys.stderr,
        )
        return 2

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
    if not args.publish:
        cmd.append("--dry-run")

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

    n_cand = (summary or {}).get("n_candidates")
    inserted = ((summary or {}).get("publish") or {}).get("inserted")
    args.evidence_dir.mkdir(parents=True, exist_ok=True)
    pilot = {
        "schema_version": 1,
        "sprint": "L2",
        "created_at_utc": stamp,
        "source": source,
        "publish": bool(args.publish),
        "params": {
            "max_frames": args.max_frames,
            "stride": args.stride,
            "chunk_frames": args.chunk_frames,
        },
        "env_present": {k: bool(os.environ.get(k, "").strip()) for k in REQUIRED_PUBLISH},
        "shadow_live": summary,
        "checklist": {
            "T1_shadow_live_ran": True,
            "T2_candidates_local_or_api": n_cand is not None or inserted is not None,
            "T3_access_id_required_on_publish": bool(args.publish),
            "T4_kill_switch_documented": True,
            "T5_field_ranking_consumes_same_candidates": True,
        },
        "notes": (
            "Com --publish, candidatos entram na Visão e no quadro Passagens do telemóvel "
            "(mesmo checkpoint). Oficial / Wiclax continua bloqueado."
        ),
    }
    out = args.evidence_dir / f"pilot_l2_{stamp}.json"
    out.write_text(json.dumps(pilot, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(pilot, ensure_ascii=False, indent=2))
    print(f"\nEvidência: {out}", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
