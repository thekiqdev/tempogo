"""Cliente HTTP mínimo — POST candidatos sombra na API TempoGo (Sprint 2)."""

from __future__ import annotations

import json
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any


def to_api_candidate(row: dict, *, checkpoint_id: str) -> dict[str, Any]:
    """Mapeia linha P4/JSONL → body de um candidato da API Sprint 1."""
    conf = row.get("conf")
    if conf is None:
        conf = row.get("ocr_conf") or 0.0
    out: dict[str, Any] = {
        "client_event_id": row["client_event_id"],
        "checkpoint_id": checkpoint_id,
        "bib": str(row["bib"]),
        "t_ms": float(row["t_ms"]),
        "conf": float(conf),
        "model_version": str(row["model_version"]),
    }
    if row.get("box"):
        # Preferir normalizado 0–1 (float); API aceita ambos.
        out["box"] = [float(v) for v in row["box"][:4]]
    if row.get("track_id") is not None:
        out["track_id"] = int(row["track_id"])
    if row.get("frame") is not None:
        out["frame"] = int(row["frame"])
    if row.get("det_score") is not None:
        out["det_score"] = float(row["det_score"])
    if "held" in row:
        out["held"] = bool(row["held"])
    if "locked" in row:
        out["locked"] = bool(row["locked"])
    sha = row.get("artifact_sha256")
    if sha:
        out["artifact_sha256"] = str(sha)
    video_ref = row.get("video_ref")
    if not video_ref and row.get("video"):
        video_ref = Path(str(row["video"])).name
    if video_ref:
        out["video_ref"] = str(video_ref)[:500]
    if row.get("access_id"):
        out["access_id"] = str(row["access_id"])
    return out


def chunked(items: list[dict], size: int) -> list[list[dict]]:
    size = max(1, size)
    return [items[i : i + size] for i in range(0, len(items), size)]


class TempoGoShadowClient:
    def __init__(self, *, api_base: str, token: str, timeout_s: float = 60.0) -> None:
        self.api_base = api_base.rstrip("/")
        self.token = token
        self.timeout_s = timeout_s

    def post_live_tracks(
        self,
        *,
        event_id: str,
        access_id: str,
        checkpoint_id: str,
        frame_w: int,
        frame_h: int,
        tracks: list[dict[str, Any]],
    ) -> dict:
        """Overlay ao vivo (peito ± bib) — não grava candidatos."""
        url = f"{self.api_base}/api/v1/vision/shadow/events/{event_id}/live-tracks"
        body = json.dumps(
            {
                "access_id": access_id,
                "checkpoint_id": checkpoint_id,
                "frame_w": int(frame_w),
                "frame_h": int(frame_h),
                "tracks": tracks,
            }
        ).encode("utf-8")
        req = urllib.request.Request(
            url,
            data=body,
            method="POST",
            headers={
                "Authorization": f"Bearer {self.token}",
                "Content-Type": "application/json",
                "Accept": "application/json",
                "Origin": self.api_base,
            },
        )
        try:
            with urllib.request.urlopen(req, timeout=min(10.0, self.timeout_s)) as resp:
                raw = resp.read().decode("utf-8")
                return json.loads(raw) if raw else {"ok": True}
        except urllib.error.HTTPError as e:
            err_body = e.read().decode("utf-8", errors="replace")
            raise RuntimeError(f"POST live-tracks falhou HTTP {e.code}: {err_body}") from e
        except urllib.error.URLError as e:
            raise RuntimeError(f"POST live-tracks falhou: {e}") from e

    def post_candidates(
        self,
        *,
        event_id: str,
        candidates: list[dict],
        batch_size: int = 100,
    ) -> dict:
        """Envia lotes; devolve somatório inserted/replayed e respostas brutas."""
        totals = {"inserted": 0, "replayed": 0, "batches": 0, "responses": []}
        for batch in chunked(candidates, batch_size):
            url = f"{self.api_base}/api/v1/vision/shadow/events/{event_id}/candidates"
            body = json.dumps({"candidates": batch}).encode("utf-8")
            req = urllib.request.Request(
                url,
                data=body,
                method="POST",
                headers={
                    "Authorization": f"Bearer {self.token}",
                    "Content-Type": "application/json",
                    "Accept": "application/json",
                    # Compatível com APIs que ainda validam Origin em POST.
                    "Origin": self.api_base,
                },
            )
            try:
                with urllib.request.urlopen(req, timeout=self.timeout_s) as resp:
                    raw = resp.read().decode("utf-8")
                    data = json.loads(raw) if raw else {}
                    totals["inserted"] += int(data.get("inserted") or 0)
                    totals["replayed"] += int(data.get("replayed") or 0)
                    totals["batches"] += 1
                    totals["responses"].append(
                        {"status": resp.status, "body": data}
                    )
            except urllib.error.HTTPError as e:
                err_body = e.read().decode("utf-8", errors="replace")
                raise RuntimeError(
                    f"POST candidatos falhou HTTP {e.code}: {err_body}"
                ) from e
            except urllib.error.URLError as e:
                raise RuntimeError(f"API inalcançável ({self.api_base}): {e}") from e
        return totals
