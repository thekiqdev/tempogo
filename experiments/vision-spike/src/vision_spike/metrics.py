"""Métricas S1 a partir de ground truth e predições — só valores calculados."""

from __future__ import annotations

import json
from dataclasses import asdict, dataclass, field
from pathlib import Path


@dataclass
class GroundTruth:
    crossing_id: str
    bib: str
    crossing_at_ms: float
    notes: str = ""


@dataclass
class Prediction:
    pipeline: str
    frame_index: int
    time_ms: float
    bib: str | None
    confidence: float
    box: tuple[int, int, int, int] | None = None
    evidence_path: str | None = None
    extras: dict = field(default_factory=dict)


def load_ground_truth(path: Path) -> list[GroundTruth]:
    rows: list[GroundTruth] = []
    for line in Path(path).read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        data = json.loads(line)
        bib = data["bib"]
        if not isinstance(bib, str):
            raise ValueError(f"bib deve ser string (zeros à esquerda): {data}")
        rows.append(
            GroundTruth(
                crossing_id=str(data["crossing_id"]),
                bib=bib,
                crossing_at_ms=float(data["crossing_at_ms"]),
                notes=str(data.get("notes", "")),
            )
        )
    return rows


def char_error_rate(ref: str, hyp: str) -> float:
    """CER clássico (Levenshtein / len(ref))."""
    if ref == "":
        return 0.0 if hyp == "" else 1.0
    prev = list(range(len(hyp) + 1))
    for i, rc in enumerate(ref, 1):
        cur = [i]
        for j, hc in enumerate(hyp, 1):
            ins = cur[j - 1] + 1
            delete = prev[j] + 1
            sub = prev[j - 1] + (rc != hc)
            cur.append(min(ins, delete, sub))
        prev = cur
    return prev[-1] / len(ref)


def evaluate(
    ground_truth: list[GroundTruth],
    predictions: list[Prediction],
    window_ms: float,
) -> dict:
    preds = sorted(predictions, key=lambda p: p.time_ms)
    used_pred: set[int] = set()
    associations: list[dict] = []
    temporal_errors: list[float] = []
    cers: list[float] = []

    matched = 0
    exact = 0
    identity_swap = 0
    missed = 0

    for gt in ground_truth:
        candidates = [
            (i, p)
            for i, p in enumerate(preds)
            if i not in used_pred and abs(p.time_ms - gt.crossing_at_ms) <= window_ms
        ]
        if not candidates:
            missed += 1
            associations.append(
                {
                    "crossing_id": gt.crossing_id,
                    "gt_bib": gt.bib,
                    "status": "missed",
                }
            )
            continue
        # 1) preferir bib exacto na janela; 2) senão pred com bib mais próxima no tempo
        exact_hits = [(i, p) for i, p in candidates if p.bib == gt.bib]
        if exact_hits:
            i, p = min(exact_hits, key=lambda ip: abs(ip[1].time_ms - gt.crossing_at_ms))
        else:
            with_bib = [(i, p) for i, p in candidates if p.bib]
            pool = with_bib or candidates
            i, p = min(pool, key=lambda ip: abs(ip[1].time_ms - gt.crossing_at_ms))
        used_pred.add(i)
        matched += 1
        err = abs(p.time_ms - gt.crossing_at_ms)
        temporal_errors.append(err)
        status = "matched"
        if p.bib == gt.bib:
            exact += 1
            status = "exact"
        elif p.bib:
            identity_swap += 1
            status = "identity_swap"
            cers.append(char_error_rate(gt.bib, p.bib))
        else:
            status = "empty_bib"
        if p.bib:
            cers.append(char_error_rate(gt.bib, p.bib))
        associations.append(
            {
                "crossing_id": gt.crossing_id,
                "gt_bib": gt.bib,
                "pred_bib": p.bib,
                "pred_time_ms": p.time_ms,
                "time_error_ms": err,
                "confidence": p.confidence,
                "status": status,
                "evidence_path": p.evidence_path,
            }
        )

    duplicates = 0
    # predições com bib na janela de algum GT já associado, além da usada
    for i, p in enumerate(preds):
        if i in used_pred or not p.bib:
            continue
        if any(abs(p.time_ms - gt.crossing_at_ms) <= window_ms for gt in ground_truth):
            duplicates += 1

    n_gt = len(ground_truth)
    n_pred_bib = sum(1 for p in preds if p.bib)
    exact_rate = exact / n_gt if n_gt else None
    recall = matched / n_gt if n_gt else None
    precision = (
        exact / n_pred_bib if n_pred_bib else (None if n_gt else None)
    )

    def percentile(vals: list[float], p: float) -> float | None:
        if not vals:
            return None
        s = sorted(vals)
        k = min(len(s) - 1, max(0, int(round((p / 100) * (len(s) - 1)))))
        return s[k]

    return {
        "n_ground_truth": n_gt,
        "n_predictions": len(preds),
        "n_predictions_with_bib": n_pred_bib,
        "exact_match": exact,
        "exact_match_rate": exact_rate,
        "recall_passage": recall,
        "precision_event_exact": precision,
        "missed": missed,
        "identity_swap": identity_swap,
        "duplicates_extra": duplicates,
        "cer_mean": sum(cers) / len(cers) if cers else None,
        "time_error_ms": {
            "p50": percentile(temporal_errors, 50),
            "p95": percentile(temporal_errors, 95),
            "max": max(temporal_errors) if temporal_errors else None,
            "n": len(temporal_errors),
        },
        "association_window_ms": window_ms,
        "associations": associations,
    }


def dump_predictions(path: Path, predictions: list[Prediction]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8") as f:
        for p in predictions:
            f.write(json.dumps(asdict(p), ensure_ascii=False) + "\n")
