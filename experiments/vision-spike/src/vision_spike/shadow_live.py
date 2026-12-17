"""
F2 — Worker live sombra: stream/RTSP (ou ficheiro) → candidatos → API.

Kill switch: sombra desligada no evento (live-status) ou ficheiro --stop-file.

  $env:TEMPOGO_API_BASE = "http://127.0.0.1:3001"
  $env:TEMPOGO_VISION_TOKEN = "<token>"
  $env:TEMPOGO_EVENT_ID = "<uuid>"
  $env:TEMPOGO_CHECKPOINT_ID = "<uuid>"
  $env:TEMPOGO_VISION_ACCESS_ID = "<uuid acesso vision_camera>"

  python -m vision_spike.shadow_live `
    --stream "rtsp://127.0.0.1:8554/cam" `
    --max-frames 80 --chunk-frames 10

  # ensaio sem RTSP (usa MP4 como fonte):
  python -m vision_spike.shadow_live `
    --stream "D:\\tempogo-mlops\\evidence\\s1-real\\demo\\uploads\\3m corrida teste.mp4" `
    --max-frames 24 --chunk-frames 8
"""

from __future__ import annotations

import argparse
import json
import os
import queue
import signal
import threading
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

import cv2

from .bib import bib_pattern
from .bib_detector import BibFrcnnDetector
from .evidence import draw_overlay
from .ocr_async import AsyncOcrWorker
from .ocr_engines import PaddleEngine
from .shadow_publish import env_or
from .shadow_worker import (
    DEFAULT_MANIFEST,
    DEFAULT_SHADOW_ROOT,
    candidate_client_event_id,
    load_manifest,
    write_jsonl,
)
from .tempogo_client import TempoGoShadowClient, to_api_candidate
from .tracker import SimpleIouTracker, Track
from .video import frame_time_ms, open_capture

_STOP = False


def _request_stop(*_args: object) -> None:
    global _STOP
    _STOP = True


def _utc_stamp() -> str:
    return datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")


def fetch_live_status(*, api_base: str, token: str, event_id: str, timeout_s: float = 10.0) -> dict:
    url = f"{api_base.rstrip('/')}/api/v1/vision/shadow/events/{event_id}/live-status"
    req = urllib.request.Request(
        url,
        method="GET",
        headers={
            "Authorization": f"Bearer {token}",
            "Accept": "application/json",
            "Origin": api_base.rstrip("/"),
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout_s) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        body = e.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"live-status HTTP {e.code}: {body}") from e


def main(argv: list[str] | None = None) -> int:
    global _STOP
    _STOP = False
    signal.signal(signal.SIGINT, _request_stop)
    signal.signal(signal.SIGTERM, _request_stop)

    p = argparse.ArgumentParser(description="F2 — live sombra (stream → API)")
    p.add_argument(
        "--stream",
        required=True,
        help="URL RTSP/HTTP ou caminho de ficheiro (ensaio)",
    )
    p.add_argument("--manifest", type=Path, default=DEFAULT_MANIFEST)
    p.add_argument("--out-root", type=Path, default=DEFAULT_SHADOW_ROOT / "live")
    p.add_argument("--stride", type=int, default=3)
    p.add_argument("--max-frames", type=int, default=120, help="0 = sem limite de frames")
    p.add_argument("--max-seconds", type=float, default=0, help="0 = sem limite de tempo")
    p.add_argument(
        "--chunk-frames",
        type=int,
        default=10,
        help="Publicar a cada N frames processados (com candidatos)",
    )
    p.add_argument("--bib-digits", type=int, default=4)
    p.add_argument("--min-confidence", type=float, default=0.3)
    p.add_argument(
        "--score-thresh",
        type=float,
        default=0.50,
        help="Score mínimo FRCNN (anti falso-positivo ombro/cara)",
    )
    p.add_argument(
        "--ocr-top-k",
        type=int,
        default=8,
        help="Máx. peitos com OCR por frame (0 = todos). Locked tracks saltam OCR.",
    )
    p.add_argument(
        "--ocr-gpu",
        action="store_true",
        help="PaddleOCR com GPU (se disponível)",
    )
    p.add_argument(
        "--ocr-workers",
        type=int,
        default=4,
        help="Threads OCR em paralelo (cada uma com motor próprio)",
    )
    p.add_argument(
        "--bib-cooldown-s",
        type=float,
        default=12.0,
        help="Após lock de um bib, não voltar a OCR/publicar o mesmo número durante N s",
    )
    p.add_argument(
        "--ocr-full-det",
        action="store_true",
        help="OCR com detecção de texto (mais lento). Por omissão: recognition-only no peito.",
    )
    p.add_argument(
        "--instant-lock-conf",
        type=float,
        default=0.80,
        help="1 leitura com conf>=isto → lock imediato",
    )
    p.add_argument(
        "--lock-conf",
        type=float,
        default=0.72,
        help="Confiança mínima para contar confirmação de lock",
    )
    p.add_argument(
        "--confirm-lock",
        type=int,
        default=1,
        help="Leituras iguais >= --lock-conf para lock (1 = 1ª leitura boa)",
    )
    p.add_argument("--no-track", action="store_true")
    p.add_argument("--api-base", default=None)
    p.add_argument("--token", default=None)
    p.add_argument("--event-id", default=None)
    p.add_argument("--checkpoint-id", default=None)
    p.add_argument(
        "--access-id",
        default=None,
        help="UUID do acesso vision_camera (ou TEMPOGO_VISION_ACCESS_ID)",
    )
    p.add_argument("--batch-size", type=int, default=100)
    p.add_argument("--poll-kill-s", type=float, default=5.0)
    p.add_argument(
        "--stop-file",
        type=Path,
        default=None,
        help="Se o ficheiro existir, para (kill switch local)",
    )
    p.add_argument("--dry-run", action="store_true")
    p.add_argument("--save-frames", action="store_true", help="Gravar overlays JPEG (mais lento)")
    p.add_argument(
        "--reconnect",
        action="store_true",
        help="Em RTSP/HTTP: espera o stream e reabre se cair (piloto live)",
    )
    p.add_argument(
        "--reconnect-wait-s",
        type=float,
        default=3.0,
        help="Segundos entre tentativas de reopen (com --reconnect)",
    )
    args = p.parse_args(argv)

    api_base = env_or(args.api_base, "TEMPOGO_API_BASE")
    token = env_or(args.token, "TEMPOGO_VISION_TOKEN")
    event_id = env_or(args.event_id, "TEMPOGO_EVENT_ID")
    checkpoint_id = env_or(args.checkpoint_id, "TEMPOGO_CHECKPOINT_ID")
    access_id = env_or(args.access_id, "TEMPOGO_VISION_ACCESS_ID")

    if not args.manifest.is_file():
        raise SystemExit(f"Manifesto não encontrado: {args.manifest}")
    if not args.dry_run:
        missing = [
            n
            for n, v in (
                ("api_base", api_base),
                ("token", token),
                ("event_id", event_id),
                ("checkpoint_id", checkpoint_id),
                ("access_id", access_id),
            )
            if not v
        ]
        if missing:
            raise SystemExit("Faltam: " + ", ".join(missing) + " (flags ou TEMPOGO_*)")

    manifest = load_manifest(args.manifest)
    model_version = str(manifest.get("name") or "unknown")
    sha = (manifest.get("artifact") or {}).get("sha256")
    run_id = f"live_{_utc_stamp()}"
    out_dir = args.out_root / run_id
    out_dir.mkdir(parents=True, exist_ok=True)
    frames_dir = out_dir / "frames"
    if args.save_frames:
        frames_dir.mkdir(parents=True, exist_ok=True)

    stream_ref = str(args.stream)[:500]
    video_ref = Path(stream_ref.split("?")[0]).name or "live-stream"

    rec_only = not bool(args.ocr_full_det)
    ocr_workers_n = max(1, int(args.ocr_workers))

    def make_ocr() -> PaddleEngine:
        return PaddleEngine(
            use_gpu=bool(args.ocr_gpu),
            rec_only=rec_only,
            use_angle_cls=False,
        )

    detector = BibFrcnnDetector()
    tracker = (
        None
        if args.no_track
        else SimpleIouTracker(
            iou_thresh=0.25,
            max_age=45,
            coast_frames=5,  # tracker estável; anti-fantasma só no overlay (age≤2)
            center_gate=120.0,
            lock_conf=float(args.lock_conf),
            confirm_lock=max(1, int(args.confirm_lock)),
            instant_lock_conf=float(args.instant_lock_conf),
            provisional_conf=0.65,
        )
    )
    pattern = bib_pattern(args.bib_digits if args.bib_digits > 0 else None)
    ocr_worker = AsyncOcrWorker(
        engine_factory=make_ocr,
        pattern=pattern,
        min_confidence=args.min_confidence,
        prefer_digits=args.bib_digits if args.bib_digits > 0 else None,
        # Fila curta: crop fresco > backlog (atleta já passou).
        queue_size=max(ocr_workers_n + 2, min(8, int(args.ocr_top_k) + 2)),
        workers=ocr_workers_n,
        preprocess=True,
        stale_ms=380.0,
    )
    ocr_started = False

    def ensure_ocr_ready() -> None:
        """Só aquecer Paddle quando o RTSP abre — offline não come 4 workers."""
        nonlocal ocr_started
        if ocr_started:
            return
        ocr_worker.start()
        ocr_worker.warmup(timeout_s=15.0)
        ocr_started = True
        paddle_cuda = False
        if bool(args.ocr_gpu):
            try:
                import paddle

                paddle_cuda = bool(paddle.device.is_compiled_with_cuda())
            except Exception:
                paddle_cuda = False
        print(
            json.dumps(
                {
                    "event": "ocr_ready",
                    "rec_only": rec_only,
                    "gpu": bool(args.ocr_gpu),
                    "paddle_cuda": paddle_cuda,
                    "ocr_first_passes": "1_or_2_hi_det",
                    "provisional_min_conf": 0.70,
                    "empty_ocr_hi_det": 0.90,
                    "empty_ocr_hi_abandon_streak": 8,
                    "empty_ocr_hi_max_attempts": 10,
                    "workers": ocr_workers_n,
                    "instant_lock_conf": float(args.instant_lock_conf),
                    "lock_conf": float(args.lock_conf),
                    "confirm_lock": max(1, int(args.confirm_lock)),
                    "stale_ms": 380,
                },
                ensure_ascii=False,
            ),
            flush=True,
        )

    client = (
        None
        if args.dry_run
        else TempoGoShadowClient(api_base=api_base or "", token=token or "")
    )

    def kill_requested() -> str | None:
        if _STOP:
            return "signal"
        if args.stop_file and args.stop_file.exists():
            return f"stop-file:{args.stop_file}"
        return None

    # Limiares runtime (CLI = base; live-status do evento pode sobrescrever).
    runtime = {
        "min_confidence": float(args.min_confidence),
        "lock_conf": float(args.lock_conf),
        "instant_lock_conf": float(args.instant_lock_conf),
        "confirm_lock": max(1, int(args.confirm_lock)),
        "score_thresh": float(args.score_thresh),
        "ocr_top_k": max(0, int(args.ocr_top_k)),
    }

    def apply_reliability(raw: object) -> bool:
        """Aplica vision_reliability do live-status. Devolve True se mudou."""
        if not isinstance(raw, dict):
            return False
        changed = False

        def take_float(key: str, lo: float = 0.0, hi: float = 1.0) -> None:
            nonlocal changed
            v = raw.get(key)
            if not isinstance(v, (int, float)):
                return
            nv = max(lo, min(hi, float(v)))
            if abs(float(runtime[key]) - nv) > 1e-6:
                runtime[key] = nv
                changed = True

        def take_int(key: str, lo: int, hi: int) -> None:
            nonlocal changed
            v = raw.get(key)
            if not isinstance(v, (int, float)):
                return
            nv = max(lo, min(hi, int(round(float(v)))))
            if int(runtime[key]) != nv:
                runtime[key] = nv
                changed = True

        take_float("min_confidence")
        take_float("lock_conf")
        take_float("instant_lock_conf")
        take_float("score_thresh")
        take_int("confirm_lock", 1, 5)
        take_int("ocr_top_k", 1, 16)
        if float(runtime["instant_lock_conf"]) < float(runtime["lock_conf"]):
            runtime["instant_lock_conf"] = float(runtime["lock_conf"])
            changed = True
        if not changed:
            return False
        ocr_worker.set_min_confidence(float(runtime["min_confidence"]))
        if tracker is not None:
            tracker.lock_conf = float(runtime["lock_conf"])
            tracker.instant_lock_conf = float(runtime["instant_lock_conf"])
            tracker.confirm_lock = int(runtime["confirm_lock"])
        print(
            json.dumps({"event": "reliability_applied", **runtime}, ensure_ascii=False),
            flush=True,
        )
        return True

    def poll_live_status() -> dict | None:
        if args.dry_run or not api_base or not token or not event_id:
            return None
        try:
            return fetch_live_status(api_base=api_base, token=token, event_id=event_id)
        except RuntimeError as e:
            print(
                json.dumps({"event": "poll_error", "error": str(e)[:240]}, ensure_ascii=False),
                flush=True,
            )
            return None

    def shadow_disabled() -> bool:
        status = poll_live_status()
        if status is None:
            return False
        apply_reliability(status.get("vision_reliability"))
        return bool(status.get("kill_switch") or not status.get("vision_shadow_enabled"))

    if not args.dry_run and shadow_disabled():
        summary = {
            "mode": "shadow-live",
            "stopped": "shadow-disabled-before-start",
            "run_id": run_id,
        }
        print(json.dumps(summary, ensure_ascii=False, indent=2))
        return 0

    stream_is_url = "://" in str(args.stream)
    reconnect = bool(args.reconnect and stream_is_url)
    reconnect_wait = max(0.5, float(args.reconnect_wait_s or 3.0))

    def open_stream_with_wait():
        wait_logs = 0
        last_wait_log = 0.0
        while True:
            reason = kill_requested()
            if reason:
                raise SystemExit(f"stopped-before-open:{reason}")
            if not args.dry_run and shadow_disabled():
                raise SystemExit("shadow-disabled-before-open")
            try:
                opened = open_capture(args.stream)
                print(
                    json.dumps(
                        {"event": "stream_opened", "stream": stream_ref},
                        ensure_ascii=False,
                    ),
                    flush=True,
                )
                ensure_ocr_ready()
                return opened
            except Exception as e:
                if not reconnect:
                    raise
                wait_logs += 1
                now_log = time.monotonic()
                # Offline (ex. 5 km): não spammar stream_wait a cada retry.
                if wait_logs <= 2 or now_log - last_wait_log >= 30.0:
                    last_wait_log = now_log
                    print(
                        json.dumps(
                            {
                                "event": "stream_wait",
                                "stream": stream_ref,
                                "error": str(e)[:160],
                                "retry_in_s": reconnect_wait,
                                "attempts": wait_logs,
                            },
                            ensure_ascii=False,
                        ),
                        flush=True,
                    )
                time.sleep(reconnect_wait)

    cap, info = open_stream_with_wait()
    pending: list[dict] = []
    all_rows: list[dict] = []
    publish_totals = {"inserted": 0, "replayed": 0, "batches": 0}
    written = 0
    frame_index = 0
    started = time.monotonic()
    last_poll = 0.0
    stop_reason = None
    # track_id → (bib, last_publish_monotonic, locked)
    last_published: dict[int, tuple[str, float, bool]] = {}
    last_live_tracks_at = 0.0
    live_tracks_min_interval_s = 0.03
    ocr_rr_cursor = 0
    # Latência peito → OCR → lock (por track).
    track_first_seen: dict[int, float] = {}
    # 1º submit OCR útil (métrica sem inflar com peito vazio antigo).
    track_first_ocr_submit: dict[int, float] = {}
    track_ocr_attempts: dict[int, int] = {}
    latency_samples: list[dict] = []
    # bib → monotonic até quando não re-OCR / republicar (cravar passagem).
    bib_cooldown_until: dict[str, float] = {}
    bib_cooldown_s = max(0.0, float(args.bib_cooldown_s))
    # track_id → monotonic: backoff após OCR vazio (não monopolizar a fila).
    ocr_backoff_until: dict[int, float] = {}
    # OCR alinhado à placa FRCNN: tentativas limitadas, sem forçar lixo.
    empty_ocr_max_age_s = 3.5
    empty_ocr_hard_age_s = 6.0
    empty_ocr_abandon_streak = 4
    empty_ocr_max_attempts = 5
    empty_ocr_hi_det = 0.90  # Sprint 2/4: bypass backoff + mais retries
    # Sprint 4: placa nítida (caso 1421) — não abandonar após 4 vazios.
    empty_ocr_hi_abandon_streak = 8
    empty_ocr_hi_max_attempts = 10
    empty_ocr_hi_max_age_s = 5.5
    empty_ocr_hi_hard_age_s = 8.0
    provisional_min_conf = 0.70  # anti-lixo (ex. 0016·0.67); lock continua em lock_conf

    def _is_junk_bib(bib: str | None, conf: float) -> bool:
        if not bib:
            return True
        b = str(bib).strip()
        if not b or set(b) <= {"0"}:
            return True
        return float(conf or 0.0) < provisional_min_conf

    def _weak_or_empty(tr: Track) -> bool:
        if not tr.bib:
            return True
        return _is_junk_bib(tr.bib, float(tr.ocr_conf or 0.0))

    def bib_in_cooldown(bib: str) -> bool:
        until = bib_cooldown_until.get(str(bib))
        return until is not None and time.monotonic() < until

    def arm_bib_cooldown(bib: str) -> None:
        b = str(bib or "").strip()
        if not b or bib_cooldown_s <= 0:
            return
        bib_cooldown_until[b] = time.monotonic() + bib_cooldown_s

    def should_publish_candidate(
        *, track_id: int, bib: str, locked: bool
    ) -> bool:
        """1ª leitura / lock por track; cooldown por bib só depois da 1ª publicação.

        Importante: nunca armar cooldown antes do enqueue — senão lock instantâneo
        fica verde no overlay e não entra em Passagens.
        """
        prev = last_published.get(track_id)
        if prev is not None:
            prev_bib, _prev_t, prev_locked = prev
            if bib == prev_bib and not (locked and not prev_locked):
                return False
            # Upgrade provisional → locked: sempre republica (mesmo em cooldown).
            if bib == prev_bib and locked and not prev_locked:
                return True
            # Mesmo track mudou de bib: deixa publicar o novo.
            if bib != prev_bib:
                if bib_in_cooldown(bib):
                    return False
                return True
        # Track novo: 1ª vez deste bib neste worker.
        if bib_in_cooldown(bib):
            return False
        return True

    def note_latency(event: str, **payload: object) -> None:
        row = {"event": event, **payload}
        latency_samples.append(row)
        print(json.dumps(row, ensure_ascii=False), flush=True)

    # Publish fora do caminho crítico (não bloquear OCR no HTTP).
    pending_lock = threading.Lock()
    publish_fatal: list[str] = []
    live_latest: dict | None = None
    live_lock = threading.Lock()
    live_wake = threading.Event()
    cand_q: queue.Queue = queue.Queue(maxsize=32)

    def _publisher_loop() -> None:
        nonlocal live_latest
        while not _STOP or live_latest is not None or not cand_q.empty():
            # 1) Overlay: só o snapshot mais recente.
            payload = None
            with live_lock:
                if live_latest is not None:
                    payload = live_latest
                    live_latest = None
            if payload is not None and client is not None and not args.dry_run:
                try:
                    client.post_live_tracks(**payload)
                except Exception as e:
                    print(
                        json.dumps(
                            {
                                "event": "live_tracks_error",
                                "error": str(e)[:240],
                            },
                            ensure_ascii=False,
                        ),
                        flush=True,
                    )
            # 2) Candidatos.
            try:
                item = cand_q.get(timeout=0.02)
            except queue.Empty:
                live_wake.wait(0.02)
                live_wake.clear()
                if _STOP and live_latest is None and cand_q.empty():
                    break
                continue
            reason, batch_rows, api_rows = item
            try:
                assert client is not None
                result = client.post_candidates(
                    event_id=event_id or "",
                    candidates=api_rows,
                    batch_size=max(1, args.batch_size),
                )
            except RuntimeError as e:
                msg = str(e)
                if "VISION_SHADOW_DISABLED" in msg:
                    publish_fatal.append("shadow-disabled")
                    return
                if "VISION_CAMERA_ACCESS" in msg:
                    publish_fatal.append(f"access:{msg[:120]}")
                    return
                print(
                    json.dumps(
                        {
                            "event": "chunk_publish_error",
                            "reason": reason,
                            "error": msg[:240],
                            "pending": len(api_rows),
                        },
                        ensure_ascii=False,
                    ),
                    flush=True,
                )
                with pending_lock:
                    pending = list(batch_rows) + pending
                continue
            publish_totals["inserted"] += int(result.get("inserted") or 0)
            publish_totals["replayed"] += int(result.get("replayed") or 0)
            publish_totals["batches"] += int(result.get("batches") or 0)
            print(
                json.dumps(
                    {
                        "event": "chunk_published",
                        "reason": reason,
                        "inserted": result.get("inserted"),
                        "replayed": result.get("replayed"),
                    },
                    ensure_ascii=False,
                ),
                flush=True,
            )

    pub_thread = threading.Thread(
        target=_publisher_loop, name="vision-publish", daemon=True
    )
    if not args.dry_run and client is not None:
        pub_thread.start()

    def flush(reason: str) -> None:
        nonlocal pending
        with pending_lock:
            if not pending:
                return
            batch = list(pending)
            pending = []
        chunk_path = out_dir / f"chunk_{publish_totals['batches']:04d}.jsonl"
        write_jsonl(chunk_path, batch)
        if args.dry_run or client is None:
            return
        assert checkpoint_id and access_id
        api_rows = []
        for row in batch:
            mapped = to_api_candidate(row, checkpoint_id=checkpoint_id)
            mapped["access_id"] = access_id
            api_rows.append(mapped)
        try:
            cand_q.put_nowait((reason, batch, api_rows))
        except queue.Full:
            # Não bloquear o loop — devolve ao pending.
            with pending_lock:
                pending = batch + pending
            print(
                json.dumps(
                    {
                        "event": "chunk_publish_deferred",
                        "reason": reason,
                        "pending": len(batch),
                    },
                    ensure_ascii=False,
                ),
                flush=True,
            )
        live_wake.set()

    try:
        while True:
            reason = kill_requested()
            if reason:
                stop_reason = reason
                break
            now = time.monotonic()
            if args.poll_kill_s > 0 and now - last_poll >= args.poll_kill_s:
                last_poll = now
                try:
                    if shadow_disabled():
                        stop_reason = "shadow-disabled"
                        break
                except RuntimeError as e:
                    print(json.dumps({"event": "poll_error", "error": str(e)}), flush=True)

            if args.max_seconds > 0 and (now - started) >= args.max_seconds:
                stop_reason = "max-seconds"
                break
            if args.max_frames > 0 and written >= args.max_frames:
                stop_reason = "max-frames"
                break

            ok, frame = cap.read()
            if not ok:
                still_open = bool(getattr(cap, "isOpened", lambda: False)())
                if still_open:
                    time.sleep(0.05)
                    continue
                if reconnect:
                    try:
                        flush("reconnect")
                    except Exception as e:
                        print(
                            json.dumps(
                                {"event": "reconnect_flush_error", "error": str(e)},
                                ensure_ascii=False,
                            ),
                            flush=True,
                        )
                    cap.release()
                    print(
                        json.dumps(
                            {
                                "event": "stream_reconnecting",
                                "stream": stream_ref,
                                "wait_s": reconnect_wait,
                            },
                            ensure_ascii=False,
                        ),
                        flush=True,
                    )
                    time.sleep(reconnect_wait)
                    try:
                        cap, info = open_stream_with_wait()
                    except SystemExit as e:
                        stop_reason = str(e)
                        break
                    continue
                stop_reason = "stream-ended"
                break
            if frame is None:
                continue
            if frame_index % max(1, args.stride) != 0:
                frame_index += 1
                continue

            time_ms = frame_time_ms(frame_index, info.fps)
            h, w = frame.shape[:2]
            frame_area = float(max(1, h * w))

            # Aplicar OCR assíncrono do frame anterior (não bloqueia peito).
            ocr_applied = 0
            ocr_locked_now: list[int] = []
            by_id = (
                {t.track_id: t for t in (tracker.tracks if tracker is not None else [])}
                if tracker is not None
                else {}
            )
            def _box_iou(
                a: tuple[int, int, int, int], b: tuple[int, int, int, int]
            ) -> float:
                ax0, ay0, ax1, ay1 = a
                bx0, by0, bx1, by1 = b
                ix0, iy0 = max(ax0, bx0), max(ay0, by0)
                ix1, iy1 = min(ax1, bx1), min(ay1, by1)
                iw, ih = max(0, ix1 - ix0), max(0, iy1 - iy0)
                inter = iw * ih
                if inter <= 0:
                    return 0.0
                area_a = max(1, (ax1 - ax0) * (ay1 - ay0))
                area_b = max(1, (bx1 - bx0) * (by1 - by0))
                return inter / float(area_a + area_b - inter)

            def _resolve_ocr_track(res_track_id: int, src_box, want_bib: bool):
                """Cola OCR no track vivo: evita número perdido após troca de track_id."""
                tr0 = by_id.get(res_track_id)
                if tr0 is not None and getattr(tr0, "ocr_reading", False):
                    tr0.ocr_reading = False
                if not want_bib:
                    return tr0
                # Preferir peito jovem sem bib (o que o ecrã está a mostrar).
                ref = src_box or (tr0.box if tr0 is not None else None)
                pool = list(tracker.tracks) if tracker is not None else []
                best = None
                best_iou = 0.12
                for cand in pool:
                    if getattr(cand, "bib_locked", False):
                        continue
                    if int(getattr(cand, "age", 0) or 0) > 5:
                        continue
                    if cand.bib and not _is_junk_bib(
                        cand.bib, float(cand.ocr_conf or 0.0)
                    ):
                        continue
                    if ref is None:
                        if best is None and int(cand.age) == 0:
                            best = cand
                        continue
                    ov = _box_iou(ref, cand.box)
                    if ov > best_iou:
                        best_iou = ov
                        best = cand
                if best is not None:
                    return best
                # Original ainda útil se não for demasiado velho.
                if tr0 is not None and int(getattr(tr0, "age", 0) or 0) <= 12:
                    return tr0
                return tr0

            for res in ocr_worker.drain():
                # Warmup usa track_id negativo.
                if int(res.track_id) < 0:
                    continue
                # Job velho descartado — não conta como vazio nem atrasa o peito.
                if getattr(res, "stale", False):
                    tr_stale = by_id.get(int(res.track_id))
                    if tr_stale is not None:
                        tr_stale.ocr_reading = False
                    continue
                applied_bib = res.bib
                applied_conf = float(res.conf or 0.0)
                # Provisório lixo (0000 / conf baixa) → hint only, conta como vazio.
                if applied_bib and _is_junk_bib(applied_bib, applied_conf):
                    applied_bib = None
                    applied_conf = 0.0
                want_bib = bool(applied_bib)
                tr = _resolve_ocr_track(
                    int(res.track_id),
                    getattr(res, "src_box", None),
                    want_bib,
                )
                if tr is None:
                    continue
                was_locked = bool(getattr(tr, "bib_locked", False) and tr.bib)
                tr.ocr_reading = False
                # Já locked: ignora OCR in-flight (congela bib).
                if was_locked:
                    continue
                if res.hint_bib:
                    tr.ocr_hint = str(res.hint_bib)
                    tr.ocr_hint_conf = float(res.hint_conf or 0.0)
                if applied_bib and _is_junk_bib(applied_bib, applied_conf):
                    tr.ocr_hint = str(applied_bib)
                    tr.ocr_hint_conf = applied_conf
                    applied_bib = None
                    applied_conf = 0.0
                # Bib recentemente locked noutro track → não reabrir OCR.
                if applied_bib and bib_in_cooldown(str(applied_bib)):
                    continue
                if tracker is not None:
                    tracker.set_bib(tr, applied_bib, applied_conf)
                else:
                    if applied_bib:
                        tr.bib = applied_bib
                        tr.ocr_conf = applied_conf
                    tr.frames_since_ocr = 0
                now_locked = bool(getattr(tr, "bib_locked", False) and tr.bib)
                if applied_bib and not _is_junk_bib(applied_bib, applied_conf):
                    tr.ocr_empty_streak = 0
                    ocr_backoff_until.pop(int(tr.track_id), None)
                    # Herdar métrica do track que submeteu o OCR.
                    src_tid = int(res.track_id)
                    dst_tid = int(tr.track_id)
                    if src_tid != dst_tid and src_tid in track_first_ocr_submit:
                        track_first_ocr_submit.setdefault(
                            dst_tid, track_first_ocr_submit[src_tid]
                        )
                elif _weak_or_empty(tr):
                    streak = int(getattr(tr, "ocr_empty_streak", 0) or 0) + 1
                    tr.ocr_empty_streak = streak
                    # Placa FRCNN nítida: retry imediato (sem backoff longo).
                    if float(tr.det_score or 0.0) >= empty_ocr_hi_det:
                        ocr_backoff_until.pop(int(tr.track_id), None)
                    else:
                        delay = min(2.5, 0.35 * (2 ** min(2, streak - 1)))
                        ocr_backoff_until[int(tr.track_id)] = time.monotonic() + delay
                else:
                    ocr_backoff_until[int(tr.track_id)] = time.monotonic() + 0.35
                ocr_applied += 1
                # Log leituras úteis; vazios só se lentos (anti-spam).
                if applied_bib or res.infer_ms >= 250:
                    note_latency(
                        "ocr_latency",
                        track_id=int(tr.track_id),
                        src_track_id=int(res.track_id),
                        bib=applied_bib,
                        conf=round(float(applied_conf or 0.0), 3),
                        queue_ms=round(res.queue_ms, 1),
                        infer_ms=round(res.infer_ms, 1),
                        total_ms=round(res.total_ms, 1),
                        peito_to_ocr_ms=round(res.peito_to_ocr_ms, 1),
                        locked=now_locked,
                    )
                if now_locked and not was_locked:
                    # Cooldown só após enqueue/publish — armar no lock bloqueava Passagens.
                    ocr_locked_now.append(int(tr.track_id))
                    tid = int(tr.track_id)
                    ocr0 = track_first_ocr_submit.get(tid)
                    seen0 = track_first_seen.get(tid)
                    if ocr0 is not None or seen0 is not None:
                        note_latency(
                            "lock_latency",
                            track_id=tid,
                            bib=tr.bib,
                            conf=round(float(tr.ocr_conf or 0.0), 3),
                            # Desde 1º OCR submit (não desde 1º peito vazio).
                            peito_to_lock_ms=round(
                                (time.monotonic() - (ocr0 or seen0)) * 1000.0, 1
                            ),
                            track_age_ms=round(
                                (time.monotonic() - (seen0 or ocr0)) * 1000.0, 1
                            ),
                        )

            raw_dets = []
            for x0, y0, x1, y1, det_score in detector.detect(
                frame, score_thresh=float(runtime["score_thresh"])
            ):
                x0 = max(0, min(w - 1, x0))
                y0 = max(0, min(h - 1, y0))
                x1 = max(x0 + 1, min(w, x1))
                y1 = max(y0 + 1, min(h, y1))
                raw_dets.append((x0, y0, x1, y1, det_score))

            if tracker is not None:
                active = tracker.update(raw_dets)
            else:
                active = [
                    Track(track_id=i + 1, box=d[:4], det_score=d[4])
                    for i, d in enumerate(raw_dets)
                ]

            now_mono = time.monotonic()
            for tr in active:
                tid = int(tr.track_id)
                if tid not in track_first_seen:
                    track_first_seen[tid] = now_mono

            def norm_box(x0: int, y0: int, x1: int, y1: int) -> list[float]:
                return [
                    max(0.0, min(1.0, x0 / max(1, w))),
                    max(0.0, min(1.0, y0 / max(1, h))),
                    max(0.0, min(1.0, x1 / max(1, w))),
                    max(0.0, min(1.0, y1 / max(1, h))),
                ]

            def build_live_tracks() -> list[dict]:
                rows: list[dict] = []
                for tr in active:
                    # Sem det fresca: não manter caixa no ecrã (fantasma).
                    # age 0 = match neste frame; 1–2 = coast curto.
                    if int(getattr(tr, "age", 0) or 0) > 2:
                        continue
                    x0, y0, x1, y1 = tr.box
                    shown = tr.bib
                    locked = bool(getattr(tr, "bib_locked", False) and shown)
                    published = bool(getattr(tr, "bib_published", False) and shown)
                    reading = bool(getattr(tr, "ocr_reading", False)) or ocr_worker.pending(
                        int(tr.track_id)
                    )
                    hint = getattr(tr, "ocr_hint", None)
                    hint_conf = float(getattr(tr, "ocr_hint_conf", 0.0) or 0.0)
                    if locked and published:
                        status = "locked"
                    elif locked:
                        status = "confirming"
                    elif shown:
                        status = "provisional"
                    elif reading:
                        status = "reading"
                    elif hint:
                        status = "hint"
                    else:
                        status = "peito"
                    rows.append(
                        {
                            "track_id": int(tr.track_id),
                            "box": norm_box(x0, y0, x1, y1),
                            "bib": str(shown) if shown else None,
                            "conf": float(tr.ocr_conf or 0.0),
                            "det_score": float(tr.det_score or 0.0),
                            "locked": locked,
                            "published": published,
                            "status": status,
                            "hint": str(hint) if hint and not shown else None,
                            "hint_conf": hint_conf if hint and not shown else 0.0,
                            "reading": reading and not locked,
                        }
                    )
                return rows

            def publish_live_tracks(tracks: list[dict]) -> None:
                nonlocal last_live_tracks_at, live_latest
                now_mono = time.monotonic()
                if (
                    client is None
                    or args.dry_run
                    or not access_id
                    or not checkpoint_id
                    or now_mono - last_live_tracks_at < live_tracks_min_interval_s
                ):
                    return
                last_live_tracks_at = now_mono
                # Só o último snapshot — thread de publish envia sem bloquear OCR.
                with live_lock:
                    live_latest = {
                        "event_id": event_id or "",
                        "access_id": access_id,
                        "checkpoint_id": checkpoint_id,
                        "frame_w": w,
                        "frame_h": h,
                        "tracks": tracks,
                    }
                live_wake.set()

            def enqueue_candidate(tr: Track) -> None:
                shown = tr.bib
                if not shown:
                    return
                # Publica no match do frame, logo após OCR, ou lock ainda não gravado.
                just_ocr = int(getattr(tr, "frames_since_ocr", 99) or 99) == 0
                locked = bool(getattr(tr, "bib_locked", False) and shown)
                needs_publish = locked and not bool(getattr(tr, "bib_published", False))
                if tr.age != 0 and not just_ocr and not needs_publish:
                    return
                held = bool(tr.bib_held and shown)
                x0, y0, x1, y1 = tr.box
                box_n = norm_box(x0, y0, x1, y1)
                if not should_publish_candidate(
                    track_id=int(tr.track_id), bib=str(shown), locked=locked
                ):
                    return
                pred_row = {
                    "frame": frame_index,
                    "t_ms": time_ms,
                    "track_id": tr.track_id,
                    "box": box_n,
                    "det_score": tr.det_score,
                    "pred": shown,
                    "ocr_conf": tr.ocr_conf,
                    "held": held,
                    "locked": locked,
                }
                cand = {
                    "schema_version": 1,
                    "event_type": "bib_candidate",
                    "mode": "shadow_live",
                    "client_event_id": candidate_client_event_id(run_id, pred_row, shown),
                    "bib": shown,
                    "t_ms": time_ms,
                    "conf": tr.ocr_conf,
                    "box": box_n,
                    "track_id": tr.track_id,
                    "frame": frame_index,
                    "det_score": tr.det_score,
                    "held": held,
                    "locked": locked,
                    "model_version": model_version,
                    "artifact_sha256": sha,
                    "video_ref": video_ref,
                    "access_id": access_id,
                    "run_id": run_id,
                    "stream": stream_ref,
                }
                with pending_lock:
                    pending.append(cand)
                all_rows.append(cand)
                last_published[int(tr.track_id)] = (
                    str(shown),
                    time.monotonic(),
                    locked,
                )
                tr.bib_published = True
                # 1ª publicação (ou lock) → cooldown: corta N alto e re-OCR do mesmo bib.
                arm_bib_cooldown(str(shown))

            # 0) OCR NO MESMO FRAME DO PEITO — antes de qualquer HTTP.
            ocr_budget = max(0, int(runtime["ocr_top_k"]))
            # Já com bib (locked ou provisório forte): não re-ler a mesma placa.
            claimed_active = [
                t
                for t in active
                if t.bib
                and (
                    getattr(t, "bib_locked", False)
                    or float(getattr(t, "ocr_conf", 0.0) or 0.0) >= provisional_min_conf
                )
            ]

            def _near_locked_track(tr: Track) -> bool:
                """Só bloqueia duplicado da MESMA placa (IoU). Vizinho ao lado deve ler."""
                if not claimed_active:
                    return False
                for lt in claimed_active:
                    if int(lt.track_id) == int(tr.track_id):
                        continue
                    lx0, ly0, lx1, ly1 = lt.box
                    ix0, iy0 = max(tr.box[0], lx0), max(tr.box[1], ly0)
                    ix1, iy1 = min(tr.box[2], lx1), min(tr.box[3], ly1)
                    iw, ih = max(0, ix1 - ix0), max(0, iy1 - iy0)
                    inter = iw * ih
                    if inter <= 0:
                        continue
                    area_a = max(1, (tr.box[2] - tr.box[0]) * (tr.box[3] - tr.box[1]))
                    area_b = max(1, (lx1 - lx0) * (ly1 - ly0))
                    # 0.35: fantasma na mesma placa; 2 corredores lado a lado passam.
                    if inter / float(area_a + area_b - inter) >= 0.35:
                        return True
                return False

            lock_conf_now = float(runtime["lock_conf"])
            now_m = time.monotonic()
            # Linha de checkpoint: prioridade, mas NÃO exclusividade (imagem parada / 2 peitos).
            finish_x = 0.50
            finish_band = 0.25

            def _in_finish_zone(tr: Track) -> bool:
                cx = (tr.box[0] + tr.box[2]) * 0.5 / max(1, w)
                return abs(cx - finish_x) <= finish_band

            def _wants_ocr(tr: Track) -> bool:
                if int(tr.age) > 1:
                    return False
                if getattr(tr, "bib_locked", False):
                    return False
                if not ocr_started:
                    return False
                if ocr_worker.pending(int(tr.track_id)):
                    return False
                if _near_locked_track(tr):
                    return False
                tid = int(tr.track_id)
                until = ocr_backoff_until.get(tid)
                hi_det = float(tr.det_score or 0.0) >= empty_ocr_hi_det
                if until is not None and now_m < until and not hi_det:
                    return False
                streak = int(getattr(tr, "ocr_empty_streak", 0) or 0)
                attempts = int(track_ocr_attempts.get(tid, 0))
                abandon_lim = (
                    empty_ocr_hi_abandon_streak if hi_det else empty_ocr_abandon_streak
                )
                attempts_lim = (
                    empty_ocr_hi_max_attempts if hi_det else empty_ocr_max_attempts
                )
                hard_age_lim = (
                    empty_ocr_hi_hard_age_s if hi_det else empty_ocr_hard_age_s
                )
                max_age_lim = empty_ocr_hi_max_age_s if hi_det else empty_ocr_max_age_s
                if streak >= abandon_lim:
                    return False
                weak = _weak_or_empty(tr)
                if weak:
                    if attempts >= attempts_lim:
                        return False
                    first = track_first_seen.get(tid)
                    if first is not None:
                        age_s = now_m - first
                        if age_s >= hard_age_lim:
                            return False
                        if age_s >= max_age_lim and not _in_finish_zone(tr):
                            return False
                    return True
                if attempts >= attempts_lim + 1:
                    return False
                return float(tr.ocr_conf or 0.0) < lock_conf_now

            need_ocr = [tr for tr in active if _wants_ocr(tr)]

            def ocr_priority(t: Track) -> tuple:
                x0, y0, x1, y1 = t.box
                area_frac = ((x1 - x0) * (y1 - y0)) / frame_area
                cx = (x0 + x1) * 0.5 / max(1, w)
                cy = (y0 + y1) * 0.5 / max(1, h)
                center_dist = abs(cx - finish_x) + abs(cy - 0.5) * 0.35
                zone = 0 if _in_finish_zone(t) else 1
                stage = 0 if _weak_or_empty(t) else 1
                attempts = int(track_ocr_attempts.get(int(t.track_id), 0))
                empty_streak = int(getattr(t, "ocr_empty_streak", 0) or 0)
                det = float(t.det_score or 0.0)
                urgency = 0 if attempts == 0 else (1 if attempts == 1 else 2)
                return (
                    urgency,
                    zone,
                    stage,
                    empty_streak,
                    center_dist,
                    -area_frac,
                    -det,
                )

            need_ocr.sort(key=ocr_priority)
            if need_ocr and ocr_budget > 0:
                virgin = [
                    t
                    for t in need_ocr
                    if int(track_ocr_attempts.get(int(t.track_id), 0)) == 0
                ]
                rest = [
                    t
                    for t in need_ocr
                    if int(track_ocr_attempts.get(int(t.track_id), 0)) > 0
                ]
                ocr_targets = (virgin + rest)[:ocr_budget]
            else:
                ocr_targets = []

            submitted = 0
            for tr in ocr_targets:
                x0, y0, x1, y1 = tr.box
                bw = max(1, x1 - x0)
                bh = max(1, y1 - y0)
                tid = int(tr.track_id)
                attempts = int(track_ocr_attempts.get(tid, 0))
                hi_det = float(tr.det_score or 0.0) >= empty_ocr_hi_det
                # 1.ª: crop apertado (treino FRCNN). Retry hi-det: pad um pouco maior.
                if attempts == 0:
                    pad_frac = 0.08
                elif hi_det:
                    pad_frac = 0.14
                else:
                    pad_frac = 0.10
                pad_x = max(4, int(round(bw * pad_frac)))
                pad_y = max(4, int(round(bh * pad_frac)))
                crop = frame[
                    max(0, y0 - pad_y) : min(h, y1 + pad_y),
                    max(0, x0 - pad_x) : min(w, x1 + pad_x),
                ]
                if tid not in track_first_ocr_submit:
                    track_first_ocr_submit[tid] = time.monotonic()
                peito_at = track_first_ocr_submit[tid]
                # 1.ª rápida=1; hi-det já na 1.ª=2; retry hi-det=3; resto=2.
                if attempts == 0:
                    passes = 2 if hi_det else 1
                elif hi_det:
                    passes = 3
                else:
                    passes = 2
                if ocr_worker.submit(
                    tid,
                    crop,
                    frame_index,
                    peito_at=peito_at,
                    max_passes=passes,
                    src_box=(int(x0), int(y0), int(x1), int(y1)),
                ):
                    tr.ocr_reading = True
                    track_ocr_attempts[tid] = attempts + 1
                    submitted += 1

            # 1) Overlay + publish (async). Lock → enqueue forçado + flush imediato.
            if ocr_applied or ocr_locked_now:
                for tr in active:
                    enqueue_candidate(tr)
                # Tracks que acabaram de lockar: garantir enqueue mesmo se age>0.
                for tid in ocr_locked_now:
                    tr = by_id.get(tid)
                    if tr is not None:
                        enqueue_candidate(tr)
                flush("ocr-hit" if ocr_applied else "lock")
            live_tracks = build_live_tracks()
            publish_live_tracks(live_tracks)
            if publish_fatal:
                stop_reason = publish_fatal[0]
                break

            draw_boxes = []
            for tr in active:
                x0, y0, x1, y1 = tr.box
                shown = tr.bib
                locked = bool(getattr(tr, "bib_locked", False) and shown)
                label = f"#{tr.track_id} {shown or '?'}"
                if locked:
                    color = (0, 200, 0)
                elif shown:
                    color = (0, 140, 255)
                else:
                    color = (0, 165, 255)
                draw_boxes.append((x0, y0, x1, y1, label, color))
                enqueue_candidate(tr)

            if submitted and written % 30 == 0:
                print(
                    json.dumps(
                        {
                            "event": "ocr_queue",
                            "submitted": submitted,
                            "applied": ocr_applied,
                            "need": len(need_ocr),
                        },
                        ensure_ascii=False,
                    ),
                    flush=True,
                )

            if args.save_frames:
                header = f"live f={frame_index} t={time_ms:.0f}ms n={len(draw_boxes)}"
                vis = draw_overlay(frame, draw_boxes, header=header)
                cv2.imwrite(str(frames_dir / f"{written:05d}_f{frame_index:06d}.jpg"), vis)

            written += 1
            frame_index += 1
            if written == 1 or written % 30 == 0:
                print(
                    json.dumps(
                        {
                            "event": "frames_progress",
                            "written": written,
                            "pending": len(pending),
                            "candidates": len(all_rows),
                        },
                        ensure_ascii=False,
                    ),
                    flush=True,
                )

            if args.chunk_frames > 0 and written % args.chunk_frames == 0:
                flush("chunk")
    finally:
        try:
            ocr_worker.stop()
        except Exception:
            pass
        try:
            cap.release()
        except Exception:
            pass
        try:
            flush("final")
        except SystemExit:
            raise
        except Exception as e:
            print(json.dumps({"event": "final_flush_error", "error": str(e)}), flush=True)

    write_jsonl(out_dir / "candidates.jsonl", all_rows)
    ocr_stats = dict(ocr_worker.stats)
    jobs_n = max(1, int(ocr_stats.get("jobs") or 0))
    ocr_stats["infer_ms_avg"] = round(
        float(ocr_stats.get("infer_ms_sum") or 0.0) / jobs_n, 1
    ) if ocr_stats.get("jobs") else 0.0
    ocr_stats["total_ms_avg"] = round(
        float(ocr_stats.get("total_ms_sum") or 0.0) / jobs_n, 1
    ) if ocr_stats.get("jobs") else 0.0
    lock_rows = [r for r in latency_samples if r.get("event") == "lock_latency"]
    lock_ms = [float(r["peito_to_lock_ms"]) for r in lock_rows if "peito_to_lock_ms" in r]
    summary = {
        "schema_version": 1,
        "mode": "shadow-live",
        "run_id": run_id,
        "stream": stream_ref,
        "video_ref": video_ref,
        "access_id": access_id,
        "checkpoint_id": checkpoint_id,
        "event_id": event_id,
        "dry_run": bool(args.dry_run),
        "stop_reason": stop_reason,
        "n_frames": written,
        "n_candidates": len(all_rows),
        "publish": publish_totals,
        "ocr": {
            **{k: v for k, v in ocr_stats.items() if k.endswith("_sum") is False},
            "rec_only": rec_only,
            "gpu": bool(args.ocr_gpu),
            "workers": ocr_workers_n,
        },
        "lock_latency_ms": {
            "n": len(lock_ms),
            "avg": round(sum(lock_ms) / len(lock_ms), 1) if lock_ms else None,
            "p95": round(sorted(lock_ms)[int(0.95 * (len(lock_ms) - 1))], 1)
            if len(lock_ms) >= 2
            else (round(lock_ms[0], 1) if lock_ms else None),
        },
        "out_dir": str(out_dir),
        "model_version": model_version,
    }
    (out_dir / "summary.json").write_text(
        json.dumps(summary, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    print(json.dumps(summary, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
