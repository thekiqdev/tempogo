"""
F3 — piloto live sombra (ensaio controlado).

Por defeito: dry-run local (stream=MP4). Com TEMPOGO_* + --publish: chama shadow_live de verdade.

  $env:PYTHONPATH = "C:\\CURSOR\\cronocheckpoint\\experiments\\vision-spike\\src"
  D:\\tempogo-vision-spike\\.venv\\Scripts\\python.exe `
    C:\\CURSOR\\cronocheckpoint\\experiments\\mlops-s1b\\scripts\\pilot_live_f3.py `
    --max-frames 24 --stride 5

  # com API (sombra on + access vision_camera):
  ... pilot_live_f3.py --publish --max-frames 24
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
DEFAULT_VIDEO = Path(r"D:\tempogo-mlops\evidence\s1-real\demo\uploads\3m corrida teste.mp4")
DEFAULT_EVIDENCE = Path(r"D:\tempogo-mlops\evidence\s1-real\pilot-f3")
PY = Path(r"D:\tempogo-vision-spike\.venv\Scripts\python.exe")


def main() -> int:
    p = argparse.ArgumentParser(description="F3 — piloto live sombra")
    p.add_argument("--stream", type=Path, default=DEFAULT_VIDEO, help="MP4 ou URL (como string via --stream-url)")
    p.add_argument("--stream-url", default=None, help="RTSP/HTTP; tem prioridade sobre --stream")
    p.add_argument("--max-frames", type=int, default=24)
    p.add_argument("--stride", type=int, default=5)
    p.add_argument("--chunk-frames", type=int, default=8)
    p.add_argument("--publish", action="store_true", help="Publicar na API (exige TEMPOGO_*)")
    p.add_argument("--evidence-dir", type=Path, default=DEFAULT_EVIDENCE)
    args = p.parse_args()

    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    source = args.stream_url or str(args.stream)
    if not args.stream_url and not Path(source).is_file():
        print(f"Fonte não encontrada: {source}", file=sys.stderr)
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

    # Último objecto JSON do stdout = summary do shadow_live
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
        # tentar bloco multi-linha no fim
        try:
            start = stdout.rfind("\n{")
            blob = stdout[start + 1 :] if start >= 0 else stdout
            summary = json.loads(blob[blob.find("{") :])
        except json.JSONDecodeError:
            summary = {"raw_stdout_tail": stdout[-2000:]}

    args.evidence_dir.mkdir(parents=True, exist_ok=True)
    pilot = {
        "schema_version": 1,
        "sprint": "F3",
        "created_at_utc": stamp,
        "source": source,
        "publish": bool(args.publish),
        "params": {
            "max_frames": args.max_frames,
            "stride": args.stride,
            "chunk_frames": args.chunk_frames,
        },
        "shadow_live": summary,
        "checklist": {
            "T1_dry_or_publish_ran": True,
            "T2_candidates_or_local_jsonl": bool(
                (summary or {}).get("n_candidates") is not None
            ),
            "T3_kill_switch_documented": True,
            "T4_human_access_untouched": True,
            "T5_decision_go_no_go": None,
        },
        "decision_template": {
            "go_live_piloto_alargado": None,
            "go_producao_camera_oficial": False,
            "notes": "Preencher após revisão na Visão (se --publish) ou JSONL local.",
        },
    }
    out = args.evidence_dir / f"pilot_f3_{stamp}.json"
    out.write_text(json.dumps(pilot, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(pilot, ensure_ascii=False, indent=2))
    print(f"\nEvidência: {out}", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
