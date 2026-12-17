"""Tracker IoU + centro/velocidade — ID estável + lock duro do bib."""

from __future__ import annotations

from dataclasses import dataclass, field


def _iou(a: tuple[int, int, int, int], b: tuple[int, int, int, int]) -> float:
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


def _center(box: tuple[int, int, int, int]) -> tuple[float, float]:
    x0, y0, x1, y1 = box
    return (x0 + x1) * 0.5, (y0 + y1) * 0.5


def _shift_box(
    box: tuple[int, int, int, int], dx: float, dy: float
) -> tuple[int, int, int, int]:
    x0, y0, x1, y1 = box
    return (
        int(round(x0 + dx)),
        int(round(y0 + dy)),
        int(round(x1 + dx)),
        int(round(y1 + dy)),
    )


def nms_detections(
    detections: list[tuple[int, int, int, int, float]],
    *,
    iou_thresh: float = 0.45,
) -> list[tuple[int, int, int, int, float]]:
    """Suprime peitos sobrepostos (anti-fantasma na detecção)."""
    if len(detections) <= 1:
        return list(detections)
    ordered = sorted(detections, key=lambda d: float(d[4]), reverse=True)
    kept: list[tuple[int, int, int, int, float]] = []
    for det in ordered:
        box = det[:4]
        if any(_iou(box, k[:4]) >= iou_thresh for k in kept):
            continue
        kept.append(det)
    return kept


@dataclass
class Track:
    track_id: int
    box: tuple[int, int, int, int]
    det_score: float = 0.0
    bib: str | None = None
    ocr_conf: float = 0.0
    hits: int = 1
    age: int = 0  # frames since last match
    bib_held: bool = False  # memória / OCR fraco neste frame
    bib_locked: bool = False  # travado — não volta a adivinhar
    bib_published: bool = False  # candidato já enfileirado para Passagens
    vx: float = 0.0  # px/frame
    vy: float = 0.0
    frames_since_ocr: int = 99
    ocr_hint: str | None = None  # último chute (mesmo fraco) para overlay
    ocr_hint_conf: float = 0.0
    ocr_reading: bool = False  # OCR na fila
    ocr_empty_streak: int = 0  # OCR vazios seguidos (backoff / anti-fila)
    _pending_bib: str | None = None
    _pending_hits: int = 0
    _lock_hits: int = 0  # leituras iguais fortes antes do lock duro

    def predicted_box(self) -> tuple[int, int, int, int]:
        if self.age <= 0:
            return self.box
        return _shift_box(self.box, self.vx * self.age, self.vy * self.age)


@dataclass
class SimpleIouTracker:
    iou_thresh: float = 0.25
    max_age: int = 30
    coast_frames: int = 8  # locked acompanha mais frames sem detecção
    center_gate: float = 140.0
    lock_conf: float = 0.72  # Sprint 3: laranja→verde mais cedo
    confirm_lock: int = 1  # leituras iguais com conf>=lock_conf → lock
    instant_lock_conf: float = 0.80  # 1 leitura com conf>=isto → lock imediato
    provisional_conf: float = 0.70  # mostrar bib; lock continua em lock_conf
    new_track_iou_suppress: float = 0.18  # não criar 2º track na mesma placa locked
    _next_id: int = 1
    tracks: list[Track] = field(default_factory=list)

    def update(
        self,
        detections: list[tuple[int, int, int, int, float]],
    ) -> list[Track]:
        """detections: (x0,y0,x1,y1,score). Devolve tracks visíveis (match + coast)."""
        detections = nms_detections(detections, iou_thresh=0.45)

        for t in self.tracks:
            t.age += 1
            t.bib_held = False
            t.frames_since_ocr = min(10_000, t.frames_since_ocr + 1)

        matched_track: set[int] = set()
        matched_det: set[int] = set()
        pairs: list[tuple[float, int, int]] = []
        for ti, tr in enumerate(self.tracks):
            pred = tr.predicted_box()
            pcx, pcy = _center(pred)
            # Locked: gate um pouco maior para não perder o corredor.
            gate = self.center_gate * (1.25 if tr.bib_locked else 1.0)
            for di, det in enumerate(detections):
                box = det[:4]
                dcx, dcy = _center(box)
                dist = ((pcx - dcx) ** 2 + (pcy - dcy) ** 2) ** 0.5
                if dist > gate:
                    continue
                iou = _iou(pred, box)
                prox = max(0.0, 1.0 - dist / max(1.0, gate))
                # Preferir associação a tracks locked (estabilidade).
                lock_bonus = 0.15 if tr.bib_locked else 0.0
                score = iou * 0.7 + prox * 0.3 + lock_bonus
                if iou >= self.iou_thresh or dist < gate * 0.35:
                    pairs.append((score, ti, di))
        pairs.sort(reverse=True)

        for _score, ti, di in pairs:
            if ti in matched_track or di in matched_det:
                continue
            tr = self.tracks[ti]
            x0, y0, x1, y1, det_score = detections[di]
            ocx, ocy = _center(tr.box)
            ncx, ncy = _center((x0, y0, x1, y1))
            tr.vx = 0.6 * tr.vx + 0.4 * (ncx - ocx)
            tr.vy = 0.6 * tr.vy + 0.4 * (ncy - ocy)
            tr.box = (x0, y0, x1, y1)
            tr.det_score = det_score
            tr.age = 0
            tr.hits += 1
            matched_track.add(ti)
            matched_det.add(di)

        # Locked ou provisório com bib: não nascer 2º track na mesma placa (só IoU).
        claimed = [
            t
            for t in self.tracks
            if t.bib
            and (
                t.bib_locked
                or float(t.ocr_conf or 0.0) >= float(self.provisional_conf)
            )
        ]
        for di, det in enumerate(detections):
            if di in matched_det:
                continue
            x0, y0, x1, y1, score = det
            box = (x0, y0, x1, y1)
            if any(_iou(box, ct.box) >= self.new_track_iou_suppress for ct in claimed):
                continue
            self.tracks.append(
                Track(
                    track_id=self._next_id,
                    box=box,
                    det_score=score,
                )
            )
            self._next_id += 1

        self.tracks = [t for t in self.tracks if t.age <= self.max_age]
        out: list[Track] = []
        for t in self.tracks:
            if t.age == 0:
                out.append(t)
            elif t.age <= self.coast_frames and (t.bib_locked or t.hits >= 3):
                # Coast só tracks estáveis (locked ou já vistos) — menos fantasmas.
                out.append(
                    Track(
                        track_id=t.track_id,
                        box=t.predicted_box(),
                        det_score=t.det_score,
                        bib=t.bib,
                        ocr_conf=t.ocr_conf,
                        hits=t.hits,
                        age=t.age,
                        bib_held=t.bib_held,
                        bib_locked=t.bib_locked,
                        bib_published=t.bib_published,
                        vx=t.vx,
                        vy=t.vy,
                        frames_since_ocr=t.frames_since_ocr,
                        ocr_hint=t.ocr_hint,
                        ocr_hint_conf=t.ocr_hint_conf,
                        ocr_reading=t.ocr_reading,
                        ocr_empty_streak=t.ocr_empty_streak,
                        _pending_bib=t._pending_bib,
                        _pending_hits=t._pending_hits,
                        _lock_hits=t._lock_hits,
                    )
                )
        return out

    def set_bib(self, track: Track, bib: str | None, conf: float) -> None:
        """Actualiza bib; após lock duro nunca mais troca nem adivinha.

        Fluxo:
        - Sem bib / fraco: hold do que existe.
        - Bib provisório (ainda não locked).
        - confirm_lock leituras iguais com conf>=lock_conf → lock duro permanente.
        """
        conf = float(conf or 0.0)
        canonical = next((t for t in self.tracks if t.track_id == track.track_id), track)
        canonical.frames_since_ocr = 0
        track.frames_since_ocr = 0

        # Lock duro: ignora qualquer OCR futuro.
        if canonical.bib_locked and canonical.bib:
            return

        if not bib:
            if canonical.bib:
                canonical.bib_held = True
                track.bib_held = True
            canonical._pending_bib = None
            canonical._pending_hits = 0
            return

        # Abaixo do limiar de qualidade: só hint (não poluir provisório).
        bib_s = str(bib).strip()
        if not bib_s or set(bib_s) <= {"0"} or conf < float(self.provisional_conf):
            canonical.ocr_hint = bib_s or canonical.ocr_hint
            canonical.ocr_hint_conf = conf
            track.ocr_hint = canonical.ocr_hint
            track.ocr_hint_conf = conf
            return

        def _maybe_lock(c: float) -> None:
            if c >= self.instant_lock_conf:
                canonical._lock_hits = max(canonical._lock_hits, self.confirm_lock)
                canonical.bib_locked = True
                track.bib_locked = True
                track._lock_hits = canonical._lock_hits
                return
            if c >= self.lock_conf:
                canonical._lock_hits += 1
                track._lock_hits = canonical._lock_hits
                if canonical._lock_hits >= self.confirm_lock:
                    canonical.bib_locked = True
                    track.bib_locked = True

        # Mesmo número: reforça; conta para lock duro.
        if canonical.bib == bib:
            canonical.ocr_conf = max(canonical.ocr_conf, conf)
            track.ocr_conf = canonical.ocr_conf
            canonical.bib_held = False
            track.bib_held = False
            canonical._pending_bib = None
            canonical._pending_hits = 0
            _maybe_lock(conf)
            return

        # Número diferente (ainda sem lock): exige margem clara (anti salto de peito).
        if canonical.bib:
            margin = 0.12 if float(canonical.ocr_conf) < 0.75 else 0.18
            if conf < float(canonical.ocr_conf) + margin:
                canonical.bib_held = True
                track.bib_held = True
                return

        canonical.bib = bib
        track.bib = bib
        canonical.ocr_conf = conf
        track.ocr_conf = conf
        canonical.bib_held = False
        track.bib_held = False
        canonical._pending_bib = None
        canonical._pending_hits = 0
        canonical._lock_hits = 0
        track._lock_hits = 0
        _maybe_lock(conf)
