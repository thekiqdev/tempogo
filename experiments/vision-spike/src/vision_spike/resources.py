"""Amostragem de CPU/RAM/VRAM durante o processamento."""

from __future__ import annotations

import time
from dataclasses import dataclass, field

import psutil


def _gpu_mem_mb() -> float | None:
    try:
        import subprocess

        out = subprocess.check_output(
            [
                "nvidia-smi",
                "--query-gpu=memory.used",
                "--format=csv,noheader,nounits",
            ],
            text=True,
            timeout=2,
        )
        return float(out.strip().splitlines()[0])
    except Exception:
        return None


@dataclass
class ResourceMonitor:
    sample_every_n_frames: int = 10
    samples: list[dict] = field(default_factory=list)
    t0: float = field(default_factory=time.perf_counter)
    process: psutil.Process = field(default_factory=psutil.Process)

    def sample(self, frame_index: int) -> None:
        if frame_index % max(1, self.sample_every_n_frames) != 0:
            return
        mem = self.process.memory_info().rss / (1024 * 1024)
        self.samples.append(
            {
                "frame_index": frame_index,
                "elapsed_s": time.perf_counter() - self.t0,
                "cpu_percent": self.process.cpu_percent(interval=None),
                "rss_mb": mem,
                "gpu_mem_mb": _gpu_mem_mb(),
            }
        )

    def summary(self, frames_processed: int) -> dict:
        elapsed = time.perf_counter() - self.t0
        rss = [s["rss_mb"] for s in self.samples] or [0.0]
        gpu = [s["gpu_mem_mb"] for s in self.samples if s["gpu_mem_mb"] is not None]
        return {
            "elapsed_s": elapsed,
            "frames_processed": frames_processed,
            "fps_effective": frames_processed / elapsed if elapsed > 0 else None,
            "rss_mb_peak": max(rss),
            "rss_mb_mean": sum(rss) / len(rss),
            "gpu_mem_mb_peak": max(gpu) if gpu else None,
            "samples": len(self.samples),
        }
