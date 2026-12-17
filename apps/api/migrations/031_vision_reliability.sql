-- Confiabilidade da visão ao vivo (por evento) — limiares lidos pelo worker via live-status.

ALTER TABLE app.events
  ADD COLUMN IF NOT EXISTS vision_reliability jsonb NOT NULL DEFAULT '{}'::jsonb;

COMMENT ON COLUMN app.events.vision_reliability IS
  'Limiares OCR/lock/peito do worker live. Chaves: min_confidence, lock_conf, instant_lock_conf, confirm_lock, score_thresh, ocr_top_k. {} = defaults do código.';
