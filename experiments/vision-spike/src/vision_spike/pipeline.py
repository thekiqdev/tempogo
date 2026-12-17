"""Pipelines S1: ROI+OCR, pessoa→OCR, quadro completo."""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Any

import numpy as np

from .detect import HogPersonDetector, PersonBox, YoloxOnnxDetector, torso_crop
from .evidence import draw_and_save
from .metrics import Prediction
from .ocr_engines import OcrEngine, best_bib
from .resources import ResourceMonitor
from .video import crop_norm, iter_frames, open_video


@dataclass
class PipelineResult:
    name: str
    predictions: list[Prediction]
    resources: dict
    skipped_reason: str | None = None


def _emit_from_crop(
    *,
    pipeline: str,
    frame_index: int,
    time_ms: float,
    frame: np.ndarray,
    crop: np.ndarray,
    box: tuple[int, int, int, int],
    ocr: OcrEngine,
    bib_pattern: str,
    min_confidence: float,
    evidence_dir: Path,
    save_evidence: bool,
) -> Prediction:
    hits = ocr.read(crop)
    bib, conf, candidates = best_bib(hits, bib_pattern, min_confidence)
    evidence_path = None
    if save_evidence:
        color = (0, 200, 0) if bib else (0, 0, 220)
        label = bib or "?"
        evidence_path = draw_and_save(
            frame,
            evidence_dir / f"{pipeline}_f{frame_index:06d}.jpg",
            [(box[0], box[1], box[2], box[3], f"{label} ({conf:.2f})", color)],
            header=f"{pipeline} t={time_ms:.0f}ms",
        )
    return Prediction(
        pipeline=pipeline,
        frame_index=frame_index,
        time_ms=time_ms,
        bib=bib,
        confidence=conf,
        box=box,
        evidence_path=evidence_path,
        extras={"candidates": candidates, "ocr": ocr.name},
    )


def run_roi_pipeline(
    *,
    name: str,
    video: Path,
    roi: list[float],
    frame_stride: int,
    ocr: OcrEngine,
    bib_pattern: str,
    min_confidence: float,
    evidence_dir: Path,
    resource_every: int,
) -> PipelineResult:
    cap, info = open_video(video)
    monitor = ResourceMonitor(sample_every_n_frames=resource_every)
    preds: list[Prediction] = []
    processed = 0
    try:
        for index, time_ms, frame in iter_frames(cap, stride=frame_stride):
            monitor.sample(index)
            crop, box = crop_norm(frame, roi)
            save_evidence = processed % 30 == 0
            pred = _emit_from_crop(
                pipeline=name,
                frame_index=index,
                time_ms=time_ms,
                frame=frame,
                crop=crop,
                box=box,
                ocr=ocr,
                bib_pattern=bib_pattern,
                min_confidence=min_confidence,
                evidence_dir=evidence_dir,
                save_evidence=False,
            )
            if pred.bib and pred.evidence_path is None:
                pred = _emit_from_crop(
                    pipeline=name,
                    frame_index=index,
                    time_ms=time_ms,
                    frame=frame,
                    crop=crop,
                    box=box,
                    ocr=ocr,
                    bib_pattern=bib_pattern,
                    min_confidence=min_confidence,
                    evidence_dir=evidence_dir,
                    save_evidence=True,
                )
            elif save_evidence and not pred.bib:
                pred = _emit_from_crop(
                    pipeline=name,
                    frame_index=index,
                    time_ms=time_ms,
                    frame=frame,
                    crop=crop,
                    box=box,
                    ocr=ocr,
                    bib_pattern=bib_pattern,
                    min_confidence=min_confidence,
                    evidence_dir=evidence_dir,
                    save_evidence=True,
                )
            if pred.bib or save_evidence:
                preds.append(pred)
            processed += 1
    finally:
        cap.release()

    with_bib = [p for p in preds if p.bib]
    aggregated = _aggregate_bib_runs(with_bib, name)
    return PipelineResult(
        name=name,
        predictions=aggregated,
        resources={**monitor.summary(processed), "video": info.__dict__},
    )


def run_fullframe_pipeline(**kwargs: Any) -> PipelineResult:
    roi = [0.0, 0.0, 1.0, 1.0]
    return run_roi_pipeline(roi=roi, **kwargs)


def run_person_pipeline(
    *,
    name: str,
    video: Path,
    frame_stride: int,
    ocr: OcrEngine,
    detector: Any,
    bib_pattern: str,
    min_confidence: float,
    evidence_dir: Path,
    resource_every: int,
    torso_top: float,
    torso_bottom: float,
) -> PipelineResult:
    cap, info = open_video(video)
    monitor = ResourceMonitor(sample_every_n_frames=resource_every)
    preds: list[Prediction] = []
    processed = 0
    try:
        for index, time_ms, frame in iter_frames(cap, stride=frame_stride):
            monitor.sample(index)
            people: list[PersonBox] = detector.detect(frame)
            best: Prediction | None = None
            boxes_draw: list[tuple[int, int, int, int, str, tuple[int, int, int]]] = []
            for person in people:
                crop, tbox = torso_crop(frame, person, torso_top, torso_bottom)
                hits = ocr.read(crop)
                bib, conf, candidates = best_bib(hits, bib_pattern, min_confidence)
                boxes_draw.append(
                    (
                        person.x0,
                        person.y0,
                        person.x1,
                        person.y1,
                        f"{bib or '?'} {conf:.2f}",
                        (0, 200, 0) if bib else (255, 128, 0),
                    )
                )
                cand = Prediction(
                    pipeline=name,
                    frame_index=index,
                    time_ms=time_ms,
                    bib=bib,
                    confidence=conf,
                    box=tbox,
                    extras={
                        "candidates": candidates,
                        "person_score": person.score,
                        "detector": getattr(detector, "name", "unknown"),
                    },
                )
                if best is None or conf > best.confidence:
                    best = cand
            if best and (best.bib or processed % 30 == 0):
                if boxes_draw:
                    path = draw_and_save(
                        frame,
                        evidence_dir / f"{name}_f{index:06d}.jpg",
                        boxes_draw,
                        header=f"{name} t={time_ms:.0f}ms n={len(people)}",
                    )
                    best.evidence_path = path
                preds.append(best)
            processed += 1
    finally:
        cap.release()
    aggregated = _aggregate_bib_runs(preds, name)
    return PipelineResult(
        name=name,
        predictions=aggregated,
        resources={**monitor.summary(processed), "video": info.__dict__},
    )


def _aggregate_bib_runs(preds: list[Prediction], pipeline: str) -> list[Prediction]:
    """Colapsa leituras consecutivas do mesmo bib em um evento (mediana temporal)."""
    ordered = sorted([p for p in preds if p.bib], key=lambda p: p.time_ms)
    if not ordered:
        return preds
    groups: list[list[Prediction]] = []
    current = [ordered[0]]
    for p in ordered[1:]:
        prev = current[-1]
        if p.bib == prev.bib and (p.time_ms - prev.time_ms) <= 1500:
            current.append(p)
        else:
            groups.append(current)
            current = [p]
    groups.append(current)
    out: list[Prediction] = []
    for g in groups:
        mid = g[len(g) // 2]
        best = max(g, key=lambda p: p.confidence)
        out.append(
            Prediction(
                pipeline=pipeline,
                frame_index=mid.frame_index,
                time_ms=mid.time_ms,
                bib=best.bib,
                confidence=best.confidence,
                box=best.box,
                evidence_path=best.evidence_path or mid.evidence_path,
                extras={
                    **best.extras,
                    "aggregated_from_frames": len(g),
                    "time_ms_first": g[0].time_ms,
                    "time_ms_last": g[-1].time_ms,
                },
            )
        )
    return out


def build_ocr(engine: str, use_gpu: bool, languages: list[str]) -> OcrEngine:
    if engine == "paddle":
        from .ocr_engines import PaddleEngine

        return PaddleEngine(use_gpu=use_gpu, lang=languages[0] if languages else "en")
    if engine == "easy":
        from .ocr_engines import EasyEngine

        return EasyEngine(use_gpu=use_gpu, languages=languages)
    raise ValueError(f"OCR desconhecido: {engine}")


def build_detector(kind: str, cfg: dict) -> Any:
    if kind == "hog":
        return HogPersonDetector()
    if kind == "yolox":
        return YoloxOnnxDetector(
            onnx_path=Path(cfg["onnx_path"]),
            input_size=int(cfg.get("input_size", 416)),
            conf_threshold=float(cfg.get("conf_threshold", 0.4)),
            person_class_id=int(cfg.get("person_class_id", 0)),
        )
    raise ValueError(f"Detector desconhecido: {kind}")
