"""Fila OCR em thread(s) — o loop live não bloqueia no Paddle."""

from __future__ import annotations

import queue
import threading
import time
from dataclasses import dataclass
from typing import Any, Callable

import numpy as np

from .ocr_engines import PaddleEngine, read_bib_multipass


@dataclass
class OcrJob:
    track_id: int
    crop: np.ndarray
    frame_index: int
    submitted_at: float
    peito_at: float
    max_passes: int = 2
    src_box: tuple[int, int, int, int] | None = None


@dataclass
class OcrResult:
    track_id: int
    frame_index: int
    bib: str | None
    conf: float
    hint_bib: str | None = None
    hint_conf: float = 0.0
    queue_ms: float = 0.0
    infer_ms: float = 0.0
    total_ms: float = 0.0
    peito_to_ocr_ms: float = 0.0
    stale: bool = False
    src_box: tuple[int, int, int, int] | None = None


class AsyncOcrWorker:
    """N threads consomem crops; o loop principal só submete e drena resultados."""

    def __init__(
        self,
        *,
        ocr: PaddleEngine | None = None,
        engine_factory: Callable[[], PaddleEngine] | None = None,
        pattern: Any,
        min_confidence: float,
        prefer_digits: int | None,
        queue_size: int = 8,
        workers: int = 2,
        preprocess: bool = True,
        stale_ms: float = 400.0,
    ) -> None:
        if engine_factory is None:
            if ocr is None:
                raise ValueError("ocr ou engine_factory obrigatório")
            shared = ocr
            engine_factory = lambda: shared  # noqa: E731
        self._engine_factory = engine_factory
        self._pattern = pattern
        self._min_confidence = min_confidence
        self._prefer_digits = prefer_digits
        self._preprocess = bool(preprocess)
        self._workers_n = max(1, int(workers))
        self._stale_ms = max(50.0, float(stale_ms))
        # Fila curta: preferir crop fresco a backlog de peitos já passados.
        self._jobs: queue.Queue[OcrJob | None] = queue.Queue(
            maxsize=max(self._workers_n + 2, int(queue_size))
        )
        self._results: queue.Queue[OcrResult] = queue.Queue()
        self._stop = threading.Event()
        self._threads: list[threading.Thread] = []
        self._pending_ids: set[int] = set()
        self._lock = threading.Lock()
        self._warmed = threading.Event()
        self.stats = {
            "jobs": 0,
            "ok": 0,
            "empty": 0,
            "stale": 0,
            "infer_ms_sum": 0.0,
            "total_ms_sum": 0.0,
        }

    def start(self) -> None:
        if self._threads:
            return
        for i in range(self._workers_n):
            t = threading.Thread(
                target=self._run,
                name=f"vision-ocr-async-{i}",
                daemon=True,
                args=(i,),
            )
            self._threads.append(t)
            t.start()

    def stop(self) -> None:
        self._stop.set()
        for _ in self._threads:
            try:
                self._jobs.put_nowait(None)
            except queue.Full:
                pass
        for t in self._threads:
            t.join(timeout=2.0)
        self._threads.clear()

    def set_min_confidence(self, value: float) -> None:
        self._min_confidence = max(0.0, min(1.0, float(value)))

    def pending(self, track_id: int) -> bool:
        with self._lock:
            return track_id in self._pending_ids

    def warmup(self, timeout_s: float = 12.0) -> None:
        """Força 1 inferência dummy por worker — evita 1º OCR a 1–3 s em prova."""
        if not self._threads:
            self.start()
        dummy = np.full((96, 160, 3), 220, dtype=np.uint8)
        # Marca branca com “contraste” mínimo para o recognizer aquecer.
        dummy[30:70, 40:120] = 40
        for i in range(self._workers_n):
            self.submit(
                track_id=-(i + 1),
                crop=dummy,
                frame_index=-1,
                peito_at=time.monotonic(),
                max_passes=1,
            )
        deadline = time.monotonic() + max(1.0, float(timeout_s))
        left = set(range(1, self._workers_n + 1))
        while left and time.monotonic() < deadline:
            for res in self.drain():
                tid = abs(int(res.track_id))
                left.discard(tid)
            time.sleep(0.05)
        self._warmed.set()
        print(
            __import__("json").dumps(
                {
                    "event": "ocr_warmup_done",
                    "workers": self._workers_n,
                    "pending_left": sorted(left),
                },
                ensure_ascii=False,
            ),
            flush=True,
        )

    def submit(
        self,
        track_id: int,
        crop: np.ndarray,
        frame_index: int,
        *,
        peito_at: float | None = None,
        max_passes: int = 2,
        src_box: tuple[int, int, int, int] | None = None,
    ) -> bool:
        """Enfileira crop; se a fila estiver cheia, descarta o mais antigo e tenta."""
        if crop is None or crop.size == 0:
            return False
        with self._lock:
            if track_id in self._pending_ids:
                return False
            self._pending_ids.add(track_id)
        now = time.monotonic()
        job = OcrJob(
            track_id=track_id,
            crop=crop.copy(),
            frame_index=frame_index,
            submitted_at=now,
            peito_at=float(peito_at if peito_at is not None else now),
            max_passes=max(1, min(3, int(max_passes))),
            src_box=src_box,
        )
        try:
            self._jobs.put_nowait(job)
            return True
        except queue.Full:
            # Descarta o mais antigo (já stale) para meter o peito fresco.
            try:
                old = self._jobs.get_nowait()
                if old is not None:
                    with self._lock:
                        self._pending_ids.discard(old.track_id)
                        self.stats["stale"] += 1
            except queue.Empty:
                pass
            try:
                self._jobs.put_nowait(job)
                return True
            except queue.Full:
                with self._lock:
                    self._pending_ids.discard(track_id)
                return False

    def drain(self) -> list[OcrResult]:
        out: list[OcrResult] = []
        while True:
            try:
                out.append(self._results.get_nowait())
            except queue.Empty:
                break
        return out

    def _emit_stale(self, job: OcrJob, queue_ms: float) -> None:
        with self._lock:
            self.stats["stale"] += 1
        self._results.put(
            OcrResult(
                track_id=job.track_id,
                frame_index=job.frame_index,
                bib=None,
                conf=0.0,
                queue_ms=queue_ms,
                infer_ms=0.0,
                total_ms=queue_ms,
                peito_to_ocr_ms=max(0.0, (time.monotonic() - job.peito_at) * 1000.0),
                stale=True,
                src_box=job.src_box,
            )
        )

    def _run(self, worker_idx: int) -> None:
        # Cada worker pode ter a sua instância (evita contenção no Paddle).
        ocr = self._engine_factory()
        while not self._stop.is_set():
            try:
                job = self._jobs.get(timeout=0.2)
            except queue.Empty:
                continue
            if job is None:
                break
            started = time.monotonic()
            queue_ms = max(0.0, (started - job.submitted_at) * 1000.0)
            # Crop demasiado velho = atleta já passou — não gastar OCR.
            if queue_ms > self._stale_ms and job.track_id >= 0:
                try:
                    self._emit_stale(job, queue_ms)
                finally:
                    with self._lock:
                        self._pending_ids.discard(job.track_id)
                continue
            try:
                passes = 1 if not self._preprocess else int(job.max_passes or 2)
                bib, conf, hint_bib, hint_conf = read_bib_multipass(
                    ocr,
                    job.crop,
                    pattern=self._pattern,
                    min_confidence=self._min_confidence,
                    prefer_digits=self._prefer_digits,
                    max_passes=passes,
                )
                # Floor 0.70: hint fraco (?0.50 / 0016·0.67) não vira bib.
                provisional_floor = max(0.70, float(self._min_confidence))
                if (
                    not bib
                    and hint_bib
                    and float(hint_conf or 0.0) >= provisional_floor
                    and not set(str(hint_bib).strip()) <= {"0"}
                ):
                    bib = hint_bib
                    conf = float(hint_conf or 0.0)
                if bib and (
                    set(str(bib).strip()) <= {"0"}
                    or float(conf or 0.0) < provisional_floor
                ):
                    if not hint_bib:
                        hint_bib = str(bib)
                        hint_conf = float(conf or 0.0)
                    bib = None
                    conf = 0.0
                ended = time.monotonic()
                infer_ms = max(0.0, (ended - started) * 1000.0)
                total_ms = max(0.0, (ended - job.submitted_at) * 1000.0)
                peito_to_ocr_ms = max(0.0, (ended - job.peito_at) * 1000.0)
                with self._lock:
                    self.stats["jobs"] += 1
                    self.stats["infer_ms_sum"] += infer_ms
                    self.stats["total_ms_sum"] += total_ms
                    if bib:
                        self.stats["ok"] += 1
                    else:
                        self.stats["empty"] += 1
                self._results.put(
                    OcrResult(
                        track_id=job.track_id,
                        frame_index=job.frame_index,
                        bib=bib,
                        conf=float(conf or 0.0),
                        hint_bib=hint_bib,
                        hint_conf=float(hint_conf or 0.0),
                        queue_ms=queue_ms,
                        infer_ms=infer_ms,
                        total_ms=total_ms,
                        peito_to_ocr_ms=peito_to_ocr_ms,
                        src_box=job.src_box,
                    )
                )
            except Exception:
                ended = time.monotonic()
                self._results.put(
                    OcrResult(
                        track_id=job.track_id,
                        frame_index=job.frame_index,
                        bib=None,
                        conf=0.0,
                        hint_bib=None,
                        hint_conf=0.0,
                        queue_ms=queue_ms,
                        infer_ms=max(0.0, (ended - started) * 1000.0),
                        total_ms=max(0.0, (ended - job.submitted_at) * 1000.0),
                        peito_to_ocr_ms=max(0.0, (ended - job.peito_at) * 1000.0),
                        src_box=job.src_box,
                    )
                )
            finally:
                with self._lock:
                    self._pending_ids.discard(job.track_id)
