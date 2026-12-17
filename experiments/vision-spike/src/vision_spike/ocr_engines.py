"""Wrappers PaddleOCR e EasyOCR com a mesma interface."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Protocol

import numpy as np

from .bib import bib_variants, normalize_bib, preferred_bib_key


@dataclass(frozen=True)
class OcrHit:
    text: str
    confidence: float
    box: tuple[int, int, int, int] | None = None  # x0,y0,x1,y1 no recorte


class OcrEngine(Protocol):
    name: str

    def read(self, image_bgr: np.ndarray) -> list[OcrHit]: ...


def _empty(image_bgr: np.ndarray) -> bool:
    return image_bgr is None or image_bgr.size == 0 or min(image_bgr.shape[:2]) < 8


def prepare_bib_crop(
    image_bgr: np.ndarray,
    *,
    min_side: int = 96,
    max_side: int = 420,
) -> np.ndarray:
    """Preprocess rápido do peito: CLAHE + upscale para o recognizer."""
    if _empty(image_bgr):
        return image_bgr
    import cv2

    img = image_bgr
    h, w = img.shape[:2]
    side = max(h, w)
    if side < min_side:
        scale = min_side / float(side)
        img = cv2.resize(
            img,
            (max(8, int(round(w * scale))), max(8, int(round(h * scale)))),
            interpolation=cv2.INTER_CUBIC,
        )
    elif side > max_side:
        scale = max_side / float(side)
        img = cv2.resize(
            img,
            (max(8, int(round(w * scale))), max(8, int(round(h * scale)))),
            interpolation=cv2.INTER_AREA,
        )

    try:
        lab = cv2.cvtColor(img, cv2.COLOR_BGR2LAB)
        l, a, b = cv2.split(lab)
        clahe = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(4, 4))
        l2 = clahe.apply(l)
        img = cv2.cvtColor(cv2.merge([l2, a, b]), cv2.COLOR_LAB2BGR)
    except Exception:
        pass
    return img


def digit_band_crop(image_bgr: np.ndarray) -> np.ndarray:
    """Foca a faixa central da placa (onde costumam estar os dígitos)."""
    if _empty(image_bgr):
        return image_bgr
    h, w = image_bgr.shape[:2]
    y0 = int(round(h * 0.18))
    y1 = int(round(h * 0.88))
    x0 = int(round(w * 0.06))
    x1 = int(round(w * 0.94))
    if y1 <= y0 + 4 or x1 <= x0 + 4:
        return image_bgr
    return image_bgr[y0:y1, x0:x1]


def bib_crop_variants(image_bgr: np.ndarray) -> list[np.ndarray]:
    """Variantes rápidas para multi-pass OCR (para cedo se a 1ª ler bem)."""
    if _empty(image_bgr):
        return []
    import cv2

    variants: list[np.ndarray] = []
    band = digit_band_crop(image_bgr)
    base = prepare_bib_crop(band if band.size else image_bgr, min_side=112, max_side=480)
    variants.append(base)

    # Upscale agressivo (placas pequenas / longe).
    h, w = base.shape[:2]
    big = cv2.resize(
        base,
        (max(8, int(round(w * 1.6))), max(8, int(round(h * 1.6)))),
        interpolation=cv2.INTER_CUBIC,
    )
    variants.append(prepare_bib_crop(big, min_side=128, max_side=520))

    # Cinza + CLAHE (melhor contraste de dígitos).
    try:
        gray = cv2.cvtColor(base, cv2.COLOR_BGR2GRAY)
        clahe = cv2.createCLAHE(clipLimit=3.0, tileGridSize=(4, 4))
        g2 = clahe.apply(gray)
        variants.append(cv2.cvtColor(g2, cv2.COLOR_GRAY2BGR))
    except Exception:
        pass

    # Invertido (placa escura / clara).
    try:
        variants.append(cv2.bitwise_not(base))
    except Exception:
        pass

    # Dedup por shape+hash leve
    out: list[np.ndarray] = []
    seen: set[tuple[int, int, int]] = set()
    for v in variants:
        if _empty(v):
            continue
        key = (v.shape[0], v.shape[1], int(v.mean()) if v.size else 0)
        if key in seen:
            continue
        seen.add(key)
        out.append(v)
    return out or [image_bgr]


def read_bib_multipass(
    ocr: OcrEngine,
    image_bgr: np.ndarray,
    *,
    pattern: str,
    min_confidence: float,
    prefer_digits: int | None = None,
    max_passes: int = 3,
) -> tuple[str | None, float, str | None, float]:
    """
    Tenta até max_passes variantes. Devolve (bib_oficial, conf, hint_bib, hint_conf).
    Para na 1ª leitura oficial boa; hint fica o melhor visto.
    """
    best_hint: str | None = None
    best_hint_conf = 0.0
    for i, crop in enumerate(bib_crop_variants(image_bgr)):
        if i >= max(1, max_passes):
            break
        hits = ocr.read(crop)
        hint, hconf, _ = best_bib(
            hits, pattern, 0.0, prefer_digits=prefer_digits
        )
        if hint and float(hconf or 0.0) > best_hint_conf:
            best_hint = hint
            best_hint_conf = float(hconf or 0.0)
        if hint and float(hconf or 0.0) >= float(min_confidence):
            return hint, float(hconf or 0.0), best_hint, best_hint_conf
    bib = (
        best_hint
        if best_hint and best_hint_conf >= float(min_confidence)
        else None
    )
    conf = best_hint_conf if bib else 0.0
    return bib, conf, best_hint, best_hint_conf


def _prepare_paddleocr_import() -> None:
    """PaddleOCR 2.7 importa imgaug (treino) incompatível com NumPy 2; stub na inferência."""
    import sys
    import types

    if getattr(sys.modules.get("imgaug"), "_vision_spike_stub", False):
        return

    class _Aug:
        def __init__(self, *args, **kwargs) -> None:
            pass

        def __call__(self, *args, **kwargs):
            return args[0] if args else None

    class _Iaa(types.ModuleType):
        def __getattr__(self, name: str):
            return _Aug

    stub = types.ModuleType("imgaug")
    stub._vision_spike_stub = True  # type: ignore[attr-defined]
    stub.augmenters = _Iaa("imgaug.augmenters")  # type: ignore[attr-defined]
    sys.modules["imgaug"] = stub
    sys.modules["imgaug.augmenters"] = stub.augmenters


class PaddleEngine:
    name = "paddleocr"

    def __init__(
        self,
        use_gpu: bool = True,
        lang: str = "en",
        *,
        rec_only: bool = True,
        use_angle_cls: bool = False,
    ) -> None:
        _prepare_paddleocr_import()
        from paddleocr import PaddleOCR

        self.rec_only = bool(rec_only)
        self.use_gpu = bool(use_gpu)
        # Peito já vem do FRCNN → sem detecção de texto / ângulo por omissão (mais rápido).
        kwargs = dict(use_angle_cls=use_angle_cls, lang=lang, show_log=False)

        def _build(gpu: bool) -> object:
            try:
                return PaddleOCR(use_gpu=gpu, **kwargs)
            except TypeError:
                kw = dict(kwargs)
                kw.pop("show_log", None)
                try:
                    return PaddleOCR(use_gpu=gpu, **kw)
                except Exception:
                    return PaddleOCR(lang=lang)

        try:
            self._ocr = _build(self.use_gpu)
        except Exception:
            if self.use_gpu:
                self.use_gpu = False
                self._ocr = _build(False)
            else:
                raise

    def read(self, image_bgr: np.ndarray, *, rec_only: bool | None = None) -> list[OcrHit]:
        if _empty(image_bgr):
            return []
        import cv2

        use_rec = self.rec_only if rec_only is None else bool(rec_only)
        rgb = cv2.cvtColor(image_bgr, cv2.COLOR_BGR2RGB)
        if use_rec:
            try:
                result = self._ocr.ocr(rgb, det=False, cls=False)
            except TypeError:
                try:
                    result = self._ocr.ocr(rgb, det=False)
                except TypeError:
                    result = self._ocr.ocr(rgb)
            return _parse_paddle_rec(result)

        result = self._ocr.ocr(rgb, cls=False)
        return _parse_paddle_det(result)


def _parse_paddle_rec(result: object) -> list[OcrHit]:
    """Parse resultado Paddle com det=False: [[['text', conf], ...]] ou similar."""
    hits: list[OcrHit] = []
    if not result:
        return hits

    def add(text: object, conf: object) -> None:
        t = str(text or "").strip()
        if not t:
            return
        hits.append(OcrHit(text=t, confidence=float(conf or 0.0), box=None))

    # Formatos comuns: [[['9527', 0.99]]]  |  [['9527', 0.99]]  |  ['9527', 0.99]
    if isinstance(result, (list, tuple)) and result:
        level0 = result[0] if isinstance(result[0], (list, tuple)) else result
        rows = level0 if isinstance(level0, (list, tuple)) else [level0]
        for item in rows:
            if item is None:
                continue
            if isinstance(item, (list, tuple)) and len(item) >= 2 and not isinstance(
                item[0], (list, tuple)
            ):
                add(item[0], item[1])
            elif isinstance(item, (list, tuple)) and len(item) >= 2:
                # [box, (text, conf)] fallback
                payload = item[1]
                if isinstance(payload, (list, tuple)) and len(payload) >= 2:
                    add(payload[0], payload[1])
                elif isinstance(payload, str):
                    add(payload, item[2] if len(item) > 2 else 0.0)
            elif isinstance(item, str):
                add(item, 0.0)
    return hits


def _parse_paddle_det(result: object) -> list[OcrHit]:
    hits: list[OcrHit] = []
    if not result:
        return hits
    lines = result[0] if isinstance(result, list) and result and result[0] is not None else []
    for item in lines or []:
        if not item:
            continue
        try:
            box, payload = item
            text, conf = payload
            xs = [int(p[0]) for p in box]
            ys = [int(p[1]) for p in box]
            hits.append(
                OcrHit(
                    text=str(text),
                    confidence=float(conf),
                    box=(min(xs), min(ys), max(xs), max(ys)),
                )
            )
        except Exception:
            continue
    return hits


class EasyEngine:
    name = "easyocr"

    def __init__(
        self,
        use_gpu: bool = True,
        languages: list[str] | None = None,
        model_storage_directory: str | None = None,
    ) -> None:
        import easyocr

        langs = languages or ["en"]
        kwargs: dict = {"gpu": use_gpu}
        # Preferir pesos já baixados no workspace D: (evita falha SSL no download padrão).
        storage = model_storage_directory or r"D:\tempogo-vision-spike\models\easyocr"
        if storage:
            kwargs["model_storage_directory"] = storage
            kwargs["download_enabled"] = True
        self._reader = easyocr.Reader(langs, **kwargs)

    def read(self, image_bgr: np.ndarray) -> list[OcrHit]:
        if _empty(image_bgr):
            return []
        # EasyOCR aceita BGR ndarray
        rows = self._reader.readtext(image_bgr)
        hits: list[OcrHit] = []
        for box, text, conf in rows:
            xs = [int(p[0]) for p in box]
            ys = [int(p[1]) for p in box]
            hits.append(
                OcrHit(
                    text=str(text),
                    confidence=float(conf),
                    box=(min(xs), min(ys), max(xs), max(ys)),
                )
            )
        return hits


def best_bib(
    hits: list[OcrHit],
    pattern: str,
    min_confidence: float,
    prefer_digits: int | None = None,
) -> tuple[str | None, float, list[dict]]:
    """Escolhe o bib com maior confiança que passa no padrão (com variantes OCR)."""
    import re

    from .bib import preferred_bib_key as _pref

    loose = r"^[0-9]{1,8}$"
    candidates: list[dict] = []
    best_bib_val: str | None = None
    best_conf = 0.0
    best_key: tuple | None = None
    for hit in hits:
        # Extrair dígitos com padrão largo; filtrar depois (ex. exact 4 dígitos)
        bib = normalize_bib(hit.text, loose)
        variants = bib_variants(bib) if bib else []
        entry = {
            "raw": hit.text,
            "bib": bib,
            "variants": variants,
            "confidence": hit.confidence,
            "box": hit.box,
        }
        candidates.append(entry)
        if bib is None or hit.confidence < min_confidence:
            continue
        for cand in variants:
            if not re.fullmatch(pattern, cand):
                continue
            key = _pref(cand, hit.confidence, prefer_digits=prefer_digits)
            if best_key is None or key < best_key:
                best_key = key
                best_bib_val = cand
                best_conf = hit.confidence
    return best_bib_val, best_conf, candidates
