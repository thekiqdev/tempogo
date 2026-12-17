"""Leitura de vídeo: ficheiros via OpenCV; RTSP live via FFmpeg + thread (descarta atraso)."""

from __future__ import annotations

import os
import shutil
import subprocess
import threading
import time
from dataclasses import dataclass
from pathlib import Path

import cv2
import numpy as np


@dataclass(frozen=True)
class VideoInfo:
    path: Path
    width: int
    height: int
    fps: float
    frame_count: int
    duration_ms: float


def _ffmpeg_bin() -> str:
    env = (os.environ.get("VISION_FFMPEG_EXE") or os.environ.get("FFMPEG_PATH") or "").strip()
    if env and Path(env).is_file():
        return env
    found = shutil.which("ffmpeg")
    if found:
        return found
    raise RuntimeError("ffmpeg não encontrado no PATH (necessário para RTSP live)")


class FfmpegRtspCapture:
    """
    RTSP → FFmpeg raw BGR. Uma thread consome stdout e guarda só o último frame
    (evita write-queue-full quando o detector/OCR é mais lento que o stream).
    """

    def __init__(
        self,
        url: str,
        *,
        width: int = 640,
        height: int = 360,
        fps: float = 5.0,
        ffmpeg_bin: str | None = None,
    ) -> None:
        self._url = url
        self._w = max(16, int(width))
        self._h = max(16, int(height))
        self._fps = float(fps) if fps > 1e-6 else 5.0
        self._frame_bytes = self._w * self._h * 3
        self._ffmpeg = ffmpeg_bin or _ffmpeg_bin()
        self._proc: subprocess.Popen[bytes] | None = None
        self._thread: threading.Thread | None = None
        self._stop = threading.Event()
        self._lock = threading.Lock()
        self._latest: np.ndarray | None = None
        self._frames_seen = 0
        self._last_read_seq = -1
        self._err = ""
        self._open()

    def _open(self) -> None:
        # WHIP/RTSP traz tbr absurdo (90k) → não usar fps=/genpts (duplica ou bloqueia).
        # scale + thread que descarta atraso; -r limita saída CFR para o detector.
        vf = f"scale={self._w}:{self._h}:flags=fast_bilinear"
        out_fps = max(1.0, min(12.0, self._fps))
        cmd = [
            self._ffmpeg,
            "-hide_banner",
            "-loglevel",
            "error",
            "-fflags",
            "nobuffer+discardcorrupt",
            "-flags",
            "low_delay",
            "-rtsp_transport",
            "tcp",
            "-i",
            self._url,
            "-an",
            "-vf",
            vf,
            "-r",
            f"{out_fps:.3f}",
            "-fps_mode",
            "cfr",
            "-f",
            "rawvideo",
            "-pix_fmt",
            "bgr24",
            "-",
        ]
        # stderr NÃO pode ser PIPE sem drain: avisos H264 enchem o buffer e o
        # ffmpeg bloqueia antes de escrever frames no stdout ("sem frames").
        self._err_path = Path(os.environ.get("TEMP") or os.environ.get("TMP") or ".") / (
            f"tempogo-ffmpeg-rtsp-{os.getpid()}-{threading.get_ident()}.log"
        )
        self._err_file = open(self._err_path, "wb")
        self._proc = subprocess.Popen(
            cmd,
            stdout=subprocess.PIPE,
            stderr=self._err_file,
            bufsize=10**7,
        )
        self._thread = threading.Thread(target=self._reader, name="ffmpeg-rtsp", daemon=True)
        self._thread.start()
        self._min_interval = 1.0 / max(1.0, self._fps)

    def _reader(self) -> None:
        assert self._proc is not None and self._proc.stdout is not None
        stdout = self._proc.stdout
        last_keep = 0.0
        try:
            while not self._stop.is_set():
                raw = stdout.read(self._frame_bytes)
                if not raw or len(raw) < self._frame_bytes:
                    break
                now = time.monotonic()
                # Consome todos os frames (evita bloqueio do pipe), mas só guarda ~fps.
                if now - last_keep < self._min_interval:
                    continue
                last_keep = now
                frame = np.frombuffer(raw, dtype=np.uint8).reshape((self._h, self._w, 3)).copy()
                with self._lock:
                    self._latest = frame
                    self._frames_seen += 1
        except Exception as e:
            self._err = str(e)
        finally:
            code = self._proc.poll() if self._proc else None
            msg = ""
            try:
                if getattr(self, "_err_file", None):
                    self._err_file.flush()
                if getattr(self, "_err_path", None) and self._err_path.is_file():
                    msg = self._err_path.read_text(encoding="utf-8", errors="replace").strip()
            except Exception:
                pass
            if msg and not self._err:
                self._err = msg[-500:]
            elif code not in (None, 0) and not self._err:
                self._err = f"ffmpeg exit {code}"

    def isOpened(self) -> bool:
        return self._proc is not None and self._proc.poll() is None

    def wait_first_frame(self, timeout_s: float = 12.0) -> bool:
        deadline = time.monotonic() + timeout_s
        while time.monotonic() < deadline:
            if self._latest is not None:
                return True
            if self._proc is not None and self._proc.poll() is not None:
                return False
            time.sleep(0.05)
        return self._latest is not None

    def read(self) -> tuple[bool, np.ndarray | None]:
        """Espera um frame novo (até ~2s). False só se o FFmpeg morreu."""
        deadline = time.monotonic() + 2.0
        while time.monotonic() < deadline:
            with self._lock:
                if self._latest is not None and self._frames_seen != self._last_read_seq:
                    self._last_read_seq = self._frames_seen
                    return True, self._latest.copy()
            if self._proc is not None and self._proc.poll() is not None:
                return False, None
            time.sleep(0.01)
        if self._proc is not None and self._proc.poll() is not None:
            return False, None
        # Ainda vivo, sem frame novo — o loop do worker deve continuar, não reconnect.
        with self._lock:
            if self._latest is not None:
                self._last_read_seq = self._frames_seen
                return True, self._latest.copy()
        return False, None

    def get(self, prop: int) -> float:
        if prop == cv2.CAP_PROP_FPS:
            return self._fps
        if prop == cv2.CAP_PROP_FRAME_WIDTH:
            return float(self._w)
        if prop == cv2.CAP_PROP_FRAME_HEIGHT:
            return float(self._h)
        if prop == cv2.CAP_PROP_FRAME_COUNT:
            return float(self._frames_seen)
        return 0.0

    def release(self) -> None:
        self._stop.set()
        proc = self._proc
        self._proc = None
        if not proc:
            return
        try:
            if proc.stdout:
                proc.stdout.close()
        except Exception:
            pass
        try:
            proc.terminate()
            proc.wait(timeout=3)
        except Exception:
            try:
                proc.kill()
            except Exception:
                pass
        try:
            if getattr(self, "_err_file", None):
                self._err_file.close()
        except Exception:
            pass
        try:
            if getattr(self, "_err_path", None) and self._err_path.is_file():
                self._err_path.unlink(missing_ok=True)
        except Exception:
            pass
        if self._thread and self._thread.is_alive():
            self._thread.join(timeout=2)


def open_rtsp_ffmpeg(url: str, *, label: Path | None = None) -> tuple[FfmpegRtspCapture, VideoInfo]:
    width = int(os.environ.get("VISION_LIVE_WIDTH") or 640)
    height = int(os.environ.get("VISION_LIVE_HEIGHT") or 360)
    fps = float(os.environ.get("VISION_LIVE_FPS") or 5)
    cap = FfmpegRtspCapture(url, width=width, height=height, fps=fps)
    if not cap.wait_first_frame(timeout_s=15.0):
        err = cap._err or "sem frames"
        cap.release()
        raise RuntimeError(f"ffmpeg RTSP sem frames ({url}): {err}")
    path_label = label or Path(url.split("?")[0])
    info = VideoInfo(
        path=path_label,
        width=width,
        height=height,
        fps=fps,
        frame_count=0,
        duration_ms=0.0,
    )
    return cap, info


def open_video(path: Path) -> tuple[cv2.VideoCapture, VideoInfo]:
    path = Path(path)
    if not path.is_file():
        raise FileNotFoundError(f"Vídeo não encontrado: {path}")
    return open_capture(str(path), label=path)


def open_capture(
    source: str,
    *,
    label: Path | None = None,
) -> tuple[cv2.VideoCapture | FfmpegRtspCapture, VideoInfo]:
    """Abre ficheiro local (OpenCV) ou RTSP (FFmpeg + thread do último frame)."""
    src = str(source).strip()
    if not src:
        raise ValueError("Fonte de vídeo/stream vazia")
    path_label = label or Path(src.split("?")[0])
    if src.lower().startswith("rtsp://"):
        return open_rtsp_ffmpeg(src, label=path_label)
    local = Path(src)
    if "://" not in src and not local.is_file():
        raise FileNotFoundError(f"Vídeo não encontrado: {src}")
    cap = cv2.VideoCapture(src if "://" in src else str(local))
    if not cap.isOpened():
        raise RuntimeError(
            f"OpenCV não abriu a fonte: {src}. "
            "Verifique codec, FFmpeg e URL RTSP/HTTP."
        )
    fps = float(cap.get(cv2.CAP_PROP_FPS) or 0.0)
    if fps <= 1e-6:
        fps = 25.0
    frame_count = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH) or 0)
    height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT) or 0)
    duration_ms = (frame_count / fps) * 1000.0 if frame_count else 0.0
    info = VideoInfo(
        path=path_label,
        width=width,
        height=height,
        fps=fps,
        frame_count=frame_count,
        duration_ms=duration_ms,
    )
    return cap, info


def frame_time_ms(frame_index: int, fps: float) -> float:
    return (frame_index / fps) * 1000.0


def iter_frames(cap: cv2.VideoCapture, stride: int = 1):
    """Gera (index, timestamp_ms, bgr_frame)."""
    fps = float(cap.get(cv2.CAP_PROP_FPS) or 25.0)
    if fps <= 1e-6:
        fps = 25.0
    index = 0
    while True:
        ok, frame = cap.read()
        if not ok:
            break
        if index % max(1, stride) == 0:
            yield index, frame_time_ms(index, fps), frame
        index += 1


def crop_norm(frame: np.ndarray, roi: list[float]) -> tuple[np.ndarray, tuple[int, int, int, int]]:
    """ROI [x0,y0,x1,y1] normalizada → recorte e caixa absoluta (x1,y1,x2,y2)."""
    h, w = frame.shape[:2]
    x0 = int(max(0, min(w - 1, round(roi[0] * w))))
    y0 = int(max(0, min(h - 1, round(roi[1] * h))))
    x1 = int(max(x0 + 1, min(w, round(roi[2] * w))))
    y1 = int(max(y0 + 1, min(h, round(roi[3] * h))))
    return frame[y0:y1, x0:x1].copy(), (x0, y0, x1, y1)
