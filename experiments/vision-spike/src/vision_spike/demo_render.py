"""Núcleo de render da demo visual local (Etapa 1/2) — sem UI."""

from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path

import cv2

from .bib import bib_pattern
from .bib_detector import BibFrcnnDetector
from .detect import HogPersonDetector, torso_crop
from .evidence import draw_overlay
from .ocr_engines import PaddleEngine, best_bib
from .tracker import SimpleIouTracker, Track
from .video import crop_norm, iter_frames, open_video

DEFAULT_OUT = Path(r"D:\tempogo-mlops\evidence\s1-real\demo")
DEFAULT_ANN = Path(
    r"D:\tempogo-mlops\datasets\exports\treino_3m_corrida\annotations\instances_default.json"
)
DEFAULT_IMAGES = Path(r"D:\tempogo-mlops\datasets\exports\treino_3m_corrida\images\default")
BIB_RE = r"^[0-9]{1,8}$"


def load_coco(ann_path: Path, images_dir: Path):
    data = json.loads(ann_path.read_text(encoding="utf-8"))
    id_to_file = {im["id"]: im["file_name"] for im in data["images"]}
    by_image: dict[int, list] = {}
    for a in data["annotations"]:
        by_image.setdefault(a["image_id"], []).append(a)
    return id_to_file, by_image


def resolve_image(images_dir: Path, file_name: str) -> Path:
    p = images_dir / Path(file_name).name
    if p.is_file():
        return p
    return images_dir / file_name


def write_mp4(frames_dir: Path, out_mp4: Path, fps: float = 2.0) -> None:
    paths = sorted(frames_dir.glob("*.jpg"))
    if not paths:
        raise RuntimeError(f"Sem frames em {frames_dir}")
    first = cv2.imread(str(paths[0]))
    if first is None:
        raise RuntimeError(f"Falha a ler {paths[0]}")
    h, w = first.shape[:2]
    out_mp4.parent.mkdir(parents=True, exist_ok=True)
    writer = cv2.VideoWriter(
        str(out_mp4),
        cv2.VideoWriter_fourcc(*"mp4v"),
        max(0.5, float(fps)),
        (w, h),
    )
    try:
        for p in paths:
            img = cv2.imread(str(p))
            if img is None:
                continue
            if img.shape[0] != h or img.shape[1] != w:
                img = cv2.resize(img, (w, h))
            writer.write(img)
    finally:
        writer.release()


def run_gt_coco(
    *,
    annotations: Path,
    images_dir: Path,
    out_dir: Path,
    min_confidence: float = 0.3,
    fps: float = 2.0,
) -> dict:
    ocr = PaddleEngine(use_gpu=False)
    id_to_file, by_image = load_coco(annotations, images_dir)
    frames_dir = out_dir / "frames"
    frames_dir.mkdir(parents=True, exist_ok=True)

    rows = []
    exact = 0
    total = 0
    for i, (image_id, file_name) in enumerate(sorted(id_to_file.items(), key=lambda x: x[1])):
        img_path = resolve_image(images_dir, file_name)
        frame = cv2.imread(str(img_path))
        if frame is None:
            continue
        draw_boxes = []
        for a in by_image.get(image_id, []):
            bbox = a.get("bbox")
            if not bbox or len(bbox) != 4:
                continue
            x, y, bw, bh = [int(v) for v in bbox]
            x1, y1 = x + max(1, bw), y + max(1, bh)
            crop = frame[y:y1, x:x1]
            hits = ocr.read(crop)
            pred, conf, _ = best_bib(hits, BIB_RE, min_confidence)
            gt = (a.get("attributes") or {}).get("number")
            pred = pred or ""
            ok = isinstance(gt, str) and pred == gt
            if isinstance(gt, str) and gt:
                total += 1
                exact += int(ok)
            color = (0, 200, 0) if ok else (0, 0, 220)
            label = f"{pred or '?'} ({conf:.2f})"
            if isinstance(gt, str) and gt:
                label = f"P:{pred or '?'} GT:{gt}"
            draw_boxes.append((x, y, x1, y1, label, color))
            rows.append(
                {"image": file_name, "gt": gt, "pred": pred, "conf": conf, "ok": ok}
            )
        header = f"gt-coco+paddle  exact_so_far={exact}/{max(1, total)}"
        vis = draw_overlay(frame, draw_boxes, header=header)
        cv2.imwrite(str(frames_dir / f"{i:04d}_{Path(file_name).stem}.jpg"), vis)

    mp4 = out_dir / "demo_overlay.mp4"
    write_mp4(frames_dir, mp4, fps=fps)
    return {
        "mode": "gt-coco",
        "n_images": len(list(frames_dir.glob("*.jpg"))),
        "n_anns_with_number": total,
        "exact_match": (exact / total) if total else None,
        "exact_count": exact,
        "mp4": str(mp4),
        "frames_dir": str(frames_dir),
        "predictions": rows,
    }


def run_video(
    *,
    mode: str,
    video: Path,
    out_dir: Path,
    roi: list[float] | None = None,
    stride: int = 5,
    min_confidence: float = 0.3,
    max_frames: int | None = 120,
) -> dict:
    if mode not in ("video-roi", "video-hog"):
        raise ValueError(mode)
    roi = list(roi or [0.20, 0.25, 0.80, 0.80])
    ocr = PaddleEngine(use_gpu=False)
    detector = HogPersonDetector() if mode == "video-hog" else None
    cap, info = open_video(video)
    frames_dir = out_dir / "frames"
    frames_dir.mkdir(parents=True, exist_ok=True)

    rows = []
    written = 0
    try:
        for index, time_ms, frame in iter_frames(cap, stride=stride):
            if max_frames is not None and written >= max_frames:
                break
            draw_boxes = []
            if mode == "video-roi":
                crop, box = crop_norm(frame, roi)
                hits = ocr.read(crop)
                bib, conf, _ = best_bib(hits, BIB_RE, min_confidence)
                color = (0, 200, 0) if bib else (0, 165, 255)
                draw_boxes.append(
                    (box[0], box[1], box[2], box[3], f"{bib or '?'} ({conf:.2f})", color)
                )
                rows.append({"frame": index, "t_ms": time_ms, "pred": bib, "conf": conf})
            else:
                people = detector.detect(frame) if detector else []
                for person in people[:8]:
                    crop, tbox = torso_crop(frame, person)
                    hits = ocr.read(crop)
                    bib, conf, _ = best_bib(hits, BIB_RE, min_confidence)
                    color = (0, 200, 0) if bib else (0, 165, 255)
                    draw_boxes.append(
                        (
                            tbox[0],
                            tbox[1],
                            tbox[2],
                            tbox[3],
                            f"{bib or '?'} ({conf:.2f})",
                            color,
                        )
                    )
                    rows.append(
                        {
                            "frame": index,
                            "t_ms": time_ms,
                            "pred": bib,
                            "conf": conf,
                            "person_score": person.score,
                        }
                    )
            header = f"{mode} f={index} t={time_ms:.0f}ms"
            vis = draw_overlay(frame, draw_boxes, header=header)
            cv2.imwrite(str(frames_dir / f"{written:05d}_f{index:06d}.jpg"), vis)
            written += 1
    finally:
        cap.release()

    mp4 = out_dir / "demo_overlay.mp4"
    fps_out = max(1.0, float(info.fps) / max(1, stride))
    write_mp4(frames_dir, mp4, fps=min(10.0, fps_out))
    return {
        "mode": mode,
        "video": str(video),
        "n_frames_written": written,
        "mp4": str(mp4),
        "frames_dir": str(frames_dir),
        "predictions": rows,
    }


def run_video_bib_detector(
    *,
    video: Path,
    out_dir: Path,
    stride: int = 3,
    min_confidence: float = 0.3,
    score_thresh: float = 0.4,
    max_frames: int | None = 120,
    bib_digits: int | None = 4,
    track: bool = True,
) -> dict:
    """P1+P3: detector + OCR + tracker IoU (ID estável / hold do número)."""
    ocr = PaddleEngine(use_gpu=False)
    detector = BibFrcnnDetector()
    tracker = (
        SimpleIouTracker(iou_thresh=0.3, max_age=15, lock_conf=0.85, confirm_lock=2)
        if track
        else None
    )
    pattern = bib_pattern(bib_digits)
    cap, info = open_video(video)
    frames_dir = out_dir / "frames"
    frames_dir.mkdir(parents=True, exist_ok=True)

    rows = []
    written = 0
    try:
        for index, time_ms, frame in iter_frames(cap, stride=stride):
            if max_frames is not None and written >= max_frames:
                break
            h, w = frame.shape[:2]
            raw_dets = []
            for x0, y0, x1, y1, det_score in detector.detect(frame, score_thresh=score_thresh):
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

            draw_boxes = []
            for tr in active:
                x0, y0, x1, y1 = tr.box
                pad = 4
                cx0, cy0 = max(0, x0 - pad), max(0, y0 - pad)
                cx1, cy1 = min(w, x1 + pad), min(h, y1 + pad)
                crop = frame[cy0:cy1, cx0:cx1]
                hits = ocr.read(crop)
                bib, conf, _ = best_bib(
                    hits,
                    pattern,
                    min_confidence,
                    prefer_digits=bib_digits,
                )
                if tracker is not None:
                    tracker.set_bib(tr, bib, conf)
                else:
                    tr.bib = bib
                    tr.ocr_conf = conf or 0.0

                shown = tr.bib
                held = bool(tr.bib_held and shown)
                locked = bool(getattr(tr, "bib_locked", False) and shown)
                if shown:
                    if locked and not held:
                        color = (255, 128, 0)  # azul claro BGR = travado
                        tag = f"lock {tr.ocr_conf:.2f}"
                    elif held:
                        color = (0, 255, 255)  # amarelo = hold
                        tag = "lock/hold" if locked else "hold"
                    else:
                        color = (0, 200, 0)  # verde = OCR fresco
                        tag = f"{tr.ocr_conf:.2f}"
                    label = f"#{tr.track_id} {shown} ({tag})"
                else:
                    color = (0, 165, 255)
                    label = f"#{tr.track_id} ? d={tr.det_score:.2f}"
                draw_boxes.append((x0, y0, x1, y1, label, color))
                rows.append(
                    {
                        "frame": index,
                        "t_ms": time_ms,
                        "track_id": tr.track_id,
                        "box": [x0, y0, x1, y1],
                        "det_score": tr.det_score,
                        "pred": shown,
                        "ocr_conf": tr.ocr_conf,
                        "held": held,
                        "locked": locked,
                        "bib_digits": bib_digits,
                    }
                )
            header = (
                f"bib-detector+track f={index} t={time_ms:.0f}ms "
                f"n={len(draw_boxes)} digits={bib_digits}"
            )
            vis = draw_overlay(frame, draw_boxes, header=header)
            cv2.imwrite(str(frames_dir / f"{written:05d}_f{index:06d}.jpg"), vis)
            written += 1
    finally:
        cap.release()

    mp4 = out_dir / "demo_overlay.mp4"
    fps_out = max(1.0, float(info.fps) / max(1, stride))
    write_mp4(frames_dir, mp4, fps=min(10.0, fps_out))
    with_num = sum(1 for r in rows if r.get("pred"))
    held_n = sum(1 for r in rows if r.get("held"))
    locked_n = sum(1 for r in rows if r.get("locked"))
    return {
        "mode": "video-bib-detector",
        "tracking": bool(track),
        "bib_lock": bool(track),
        "bib_digits": bib_digits,
        "video": str(video),
        "n_frames_written": written,
        "n_detections": len(rows),
        "n_with_number": with_num,
        "n_held": held_n,
        "n_locked": locked_n,
        "mp4": str(mp4),
        "frames_dir": str(frames_dir),
        "predictions": rows,
    }


def new_run_dir(base: Path, mode: str) -> tuple[Path, str]:
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    out_dir = base / f"run_{stamp}_{mode}"
    out_dir.mkdir(parents=True, exist_ok=True)
    return out_dir, stamp


def save_summary(out_dir: Path, summary: dict, stamp: str) -> Path:
    summary = dict(summary)
    summary["created_at_utc"] = stamp
    path = out_dir / "demo_summary.json"
    path.write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")
    return path
