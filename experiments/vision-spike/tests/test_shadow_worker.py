"""Testes do contrato sombra P4 (sem vídeo)."""

from __future__ import annotations

import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1] / "src"
sys.path.insert(0, str(ROOT))

from vision_spike.shadow_worker import predictions_to_candidates
from vision_spike.tempogo_client import to_api_candidate


class ShadowContractTests(unittest.TestCase):
    def test_only_rows_with_bib(self):
        preds = [
            {"pred": "1506", "t_ms": 100.0, "ocr_conf": 0.9, "box": [1, 2, 3, 4],
             "track_id": 1, "frame": 0, "det_score": 0.8, "held": False, "locked": True},
            {"pred": None, "t_ms": 200.0, "ocr_conf": 0.0, "box": [0, 0, 1, 1],
             "track_id": 2, "frame": 1, "det_score": 0.5, "held": False},
        ]
        events = predictions_to_candidates(
            preds,
            run_id="shadow_test",
            video=Path("x.mp4"),
            manifest_path=Path("m.json"),
            manifest={"name": "bib-detector-frcnn-mobilenet", "artifact": {"sha256": "a" * 64}},
        )
        self.assertEqual(len(events), 1)
        e = events[0]
        self.assertEqual(e["event_type"], "bib_candidate")
        self.assertEqual(e["mode"], "shadow")
        self.assertEqual(e["bib"], "1506")
        self.assertEqual(e["model_version"], "bib-detector-frcnn-mobilenet")
        self.assertEqual(e["artifact_sha256"], "a" * 64)
        self.assertTrue(e["client_event_id"])
        self.assertTrue(e["locked"])
        api = to_api_candidate(e, checkpoint_id="11111111-1111-1111-1111-111111111111")
        self.assertEqual(api["bib"], "1506")
        self.assertEqual(api["checkpoint_id"], "11111111-1111-1111-1111-111111111111")
        self.assertEqual(api["client_event_id"], e["client_event_id"])
        self.assertEqual(api["video_ref"], "x.mp4")


if __name__ == "__main__":
    unittest.main()
