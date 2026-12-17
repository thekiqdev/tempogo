"""Testes unitários sem vídeo — normalização e métricas."""

from __future__ import annotations

import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1] / "src"
sys.path.insert(0, str(ROOT))

from vision_spike.bib import bib_pattern, bib_variants, normalize_bib, preferred_bib_key
from vision_spike.ocr_engines import OcrHit, best_bib
from vision_spike.metrics import Prediction, char_error_rate, evaluate
from vision_spike.metrics import GroundTruth
from vision_spike.tracker import SimpleIouTracker


class BibTests(unittest.TestCase):
    def test_preserves_leading_zeros(self):
        self.assertEqual(normalize_bib("0142"), "0142")
        self.assertEqual(normalize_bib("0007"), "0007")

    def test_rejects_non_digit_only_noise(self):
        self.assertIsNone(normalize_bib("abc"))

    def test_ocr_confusions(self):
        self.assertEqual(normalize_bib("O142"), "0142")

    def test_spurious_leading_one_variants(self):
        self.assertEqual(bib_variants("11506"), ["11506", "1506"])
        self.assertEqual(bib_variants("1506"), ["1506"])  # GT legítimo de 4 dígitos

    def test_best_bib_strips_spurious_leading_one(self):
        hits = [OcrHit(text="11506", confidence=0.95, box=None)]
        bib, conf, _ = best_bib(hits, pattern=r"^[0-9]{1,8}$", min_confidence=0.3)
        self.assertEqual(bib, "1506")
        self.assertEqual(conf, 0.95)
        # Preferência de comprimento típico
        self.assertLess(
            preferred_bib_key("1506", 0.9)[:3],
            preferred_bib_key("11506", 0.9)[:3],
        )

    def test_bib_digits_exact_four(self):
        hits = [OcrHit(text="11506", confidence=0.95, box=None)]
        bib, _, _ = best_bib(
            hits,
            pattern=bib_pattern(4),
            min_confidence=0.3,
            prefer_digits=4,
        )
        self.assertEqual(bib, "1506")
        self.assertEqual(bib_pattern(4), r"^[0-9]{4}$")


class TrackerTests(unittest.TestCase):
    def test_iou_stable_id_and_hold(self):
        # Sem instant-lock: testa hold quando OCR volta vazio.
        trk = SimpleIouTracker(
            iou_thresh=0.3,
            max_age=5,
            lock_conf=0.85,
            confirm_lock=2,
            instant_lock_conf=0.99,
        )
        a = trk.update([(10, 10, 50, 50, 0.9)])
        self.assertEqual(len(a), 1)
        tid = a[0].track_id
        trk.set_bib(a[0], "1506", 0.9)
        b = trk.update([(12, 12, 52, 52, 0.8)])
        self.assertEqual(b[0].track_id, tid)
        self.assertEqual(b[0].bib, "1506")
        trk.set_bib(b[0], None, 0.0)
        self.assertTrue(b[0].bib_held)
        self.assertEqual(b[0].bib, "1506")

    def test_hard_lock_never_changes(self):
        trk = SimpleIouTracker(lock_conf=0.85, confirm_lock=2, instant_lock_conf=0.95)
        a = trk.update([(10, 10, 50, 50, 0.9)])[0]
        # 1ª leitura forte → provisório (ainda sem lock)
        trk.set_bib(a, "1506", 0.90)
        self.assertEqual(a.bib, "1506")
        self.assertFalse(a.bib_locked)
        # 2ª leitura igual → lock duro
        trk.set_bib(a, "1506", 0.91)
        self.assertTrue(a.bib_locked)
        # Qualquer OCR futuro é ignorado
        trk.set_bib(a, "9999", 0.99)
        self.assertEqual(a.bib, "1506")
        trk.set_bib(a, None, 0.0)
        self.assertEqual(a.bib, "1506")
        self.assertTrue(a.bib_locked)

    def test_instant_lock_on_high_conf(self):
        trk = SimpleIouTracker(lock_conf=0.85, confirm_lock=2, instant_lock_conf=0.95)
        a = trk.update([(10, 10, 50, 50, 0.9)])[0]
        trk.set_bib(a, "7350", 0.99)
        self.assertEqual(a.bib, "7350")
        self.assertTrue(a.bib_locked)
        trk.set_bib(a, "1111", 0.99)
        self.assertEqual(a.bib, "7350")


class MetricsTests(unittest.TestCase):
    def test_cer(self):
        self.assertEqual(char_error_rate("0142", "0142"), 0.0)
        self.assertGreater(char_error_rate("0142", "0143"), 0.0)

    def test_exact_and_miss(self):
        gt = [
            GroundTruth("a", "0142", 1000),
            GroundTruth("b", "0007", 5000),
        ]
        preds = [
            Prediction("roi", 1, 1050, "0142", 0.9),
        ]
        m = evaluate(gt, preds, window_ms=500)
        self.assertEqual(m["exact_match"], 1)
        self.assertEqual(m["missed"], 1)
        self.assertAlmostEqual(m["exact_match_rate"], 0.5)


if __name__ == "__main__":
    unittest.main()
