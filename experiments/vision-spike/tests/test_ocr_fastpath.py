"""Testes do fast-path OCR (preprocess + parse recognition-only)."""

from __future__ import annotations

import unittest

import numpy as np

from vision_spike.ocr_engines import (
    _parse_paddle_rec,
    bib_crop_variants,
    digit_band_crop,
    prepare_bib_crop,
)


class PrepareBibCropTests(unittest.TestCase):
    def test_upscales_small_crop(self):
        img = np.zeros((20, 40, 3), dtype=np.uint8)
        out = prepare_bib_crop(img, min_side=96)
        self.assertGreaterEqual(max(out.shape[:2]), 96)

    def test_empty_passthrough(self):
        empty = np.zeros((0, 0, 3), dtype=np.uint8)
        out = prepare_bib_crop(empty)
        self.assertEqual(out.size, 0)

    def test_digit_band_and_variants(self):
        img = np.zeros((80, 160, 3), dtype=np.uint8)
        img[20:60, 10:150] = 200
        band = digit_band_crop(img)
        self.assertGreater(band.shape[0], 0)
        variants = bib_crop_variants(img)
        self.assertGreaterEqual(len(variants), 2)


class ParsePaddleRecTests(unittest.TestCase):
    def test_nested_list(self):
        hits = _parse_paddle_rec([[["1506", 0.97]]])
        self.assertEqual(len(hits), 1)
        self.assertEqual(hits[0].text, "1506")
        self.assertAlmostEqual(hits[0].confidence, 0.97)

    def test_flat_pair(self):
        hits = _parse_paddle_rec([["7350", 0.91]])
        self.assertEqual(hits[0].text, "7350")

    def test_det_style_fallback(self):
        box = [[0, 0], [10, 0], [10, 5], [0, 5]]
        hits = _parse_paddle_rec([[[box, ("0142", 0.88)]]])
        self.assertEqual(hits[0].text, "0142")


if __name__ == "__main__":
    unittest.main()
