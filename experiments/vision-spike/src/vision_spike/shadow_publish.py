"""
Sprint 2 — Worker sombra: vídeo → candidatos → POST API TempoGo.

Processo **separado** do monólito Node. Não escreve observations.

  $env:PYTHONPATH = "C:\\CURSOR\\cronocheckpoint\\experiments\\vision-spike\\src"
  $env:TEMPOGO_API_BASE = "http://127.0.0.1:8787"
  $env:TEMPOGO_VISION_TOKEN = "<token 64 hex>"
  $env:TEMPOGO_EVENT_ID = "<uuid>"
  $env:TEMPOGO_CHECKPOINT_ID = "<uuid>"

  D:\\tempogo-vision-spike\\.venv\\Scripts\\python.exe -m vision_spike.shadow_publish `
    --video "D:\\tempogo-mlops\\evidence\\s1-real\\demo\\uploads\\3m corrida teste.mp4" `
    --max-frames 40

  # só ficheiro local (sem API):
  ... -m vision_spike.shadow_publish --video ... --dry-run --max-frames 12
"""

from __future__ import annotations

import argparse
import json
import os
from pathlib import Path

from .shadow_worker import (
    DEFAULT_MANIFEST,
    DEFAULT_SHADOW_ROOT,
    run_shadow,
)
from .tempogo_client import TempoGoShadowClient, to_api_candidate


def env_or(flag: str | None, env_name: str) -> str | None:
    if flag and str(flag).strip():
        return str(flag).strip()
    v = os.environ.get(env_name, "").strip()
    return v or None


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description="Sprint 2 — publicar candidatos sombra na API")
    p.add_argument("--video", type=Path, required=True)
    p.add_argument("--manifest", type=Path, default=DEFAULT_MANIFEST)
    p.add_argument("--out-root", type=Path, default=DEFAULT_SHADOW_ROOT)
    p.add_argument("--stride", type=int, default=3)
    p.add_argument("--max-frames", type=int, default=None)
    p.add_argument("--bib-digits", type=int, default=4)
    p.add_argument("--min-confidence", type=float, default=0.3)
    p.add_argument("--score-thresh", type=float, default=0.4)
    p.add_argument("--no-track", action="store_true")
    p.add_argument("--api-base", default=None, help="ou TEMPOGO_API_BASE")
    p.add_argument("--token", default=None, help="ou TEMPOGO_VISION_TOKEN")
    p.add_argument("--event-id", default=None, help="ou TEMPOGO_EVENT_ID")
    p.add_argument("--checkpoint-id", default=None, help="ou TEMPOGO_CHECKPOINT_ID")
    p.add_argument(
        "--access-id",
        default=None,
        help="UUID acesso vision_camera (ou TEMPOGO_VISION_ACCESS_ID)",
    )
    p.add_argument("--batch-size", type=int, default=100)
    p.add_argument(
        "--dry-run",
        action="store_true",
        help="Só corre pipeline + JSONL local; não chama a API",
    )
    p.add_argument(
        "--from-jsonl",
        type=Path,
        default=None,
        help="Publicar JSONL já gerado (salta inferência)",
    )
    args = p.parse_args(argv)

    api_base = env_or(args.api_base, "TEMPOGO_API_BASE")
    token = env_or(args.token, "TEMPOGO_VISION_TOKEN")
    event_id = env_or(args.event_id, "TEMPOGO_EVENT_ID")
    checkpoint_id = env_or(args.checkpoint_id, "TEMPOGO_CHECKPOINT_ID")
    access_id = env_or(args.access_id, "TEMPOGO_VISION_ACCESS_ID")

    if args.from_jsonl:
        rows = [
            json.loads(line)
            for line in args.from_jsonl.read_text(encoding="utf-8").splitlines()
            if line.strip()
        ]
        summary: dict = {
            "mode": "shadow-publish",
            "from_jsonl": str(args.from_jsonl),
            "n_candidates": len(rows),
            "events_path": str(args.from_jsonl),
        }
        candidates = rows
    else:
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
        path = Path(summary["events_path"])
        candidates = [
            json.loads(line)
            for line in path.read_text(encoding="utf-8").splitlines()
            if line.strip()
        ]

    summary["mode"] = "shadow-publish"
    summary["dry_run"] = bool(args.dry_run)

    if args.dry_run:
        summary["publish"] = {"skipped": True, "reason": "dry-run"}
        print(json.dumps(summary, ensure_ascii=False, indent=2))
        return 0

    missing = [
        name
        for name, val in (
            ("api_base", api_base),
            ("token", token),
            ("event_id", event_id),
            ("checkpoint_id", checkpoint_id),
        )
        if not val
    ]
    if missing:
        raise SystemExit(
            "Faltam parâmetros de publicação: "
            + ", ".join(missing)
            + " (flags ou env TEMPOGO_*)"
        )

    assert api_base and token and event_id and checkpoint_id
    api_rows = [to_api_candidate(r, checkpoint_id=checkpoint_id) for r in candidates]
    # garantir client_event_id
    for r in api_rows:
        if "client_event_id" not in r:
            raise SystemExit("candidato sem client_event_id — regenere o JSONL")
        if access_id:
            r["access_id"] = access_id

    client = TempoGoShadowClient(api_base=api_base, token=token)
    publish = client.post_candidates(
        event_id=event_id,
        candidates=api_rows,
        batch_size=max(1, args.batch_size),
    )
    summary["publish"] = {
        "api_base": api_base,
        "event_id": event_id,
        "checkpoint_id": checkpoint_id,
        "n_sent": len(api_rows),
        "inserted": publish["inserted"],
        "replayed": publish["replayed"],
        "batches": publish["batches"],
    }
    # não dump responses inteiras no stdout se forem enormes
    out_dir = Path(summary.get("out_dir") or args.out_root)
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "publish_result.json").write_text(
        json.dumps({**summary["publish"], "responses": publish["responses"]}, indent=2),
        encoding="utf-8",
    )
    print(json.dumps(summary, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
