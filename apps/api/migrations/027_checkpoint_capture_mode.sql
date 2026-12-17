-- Etapa F1: modo de captura no checkpoint (humano vs câmara).
-- camera_official fica reservado no schema; runtime oficial só pós go F3/G.

ALTER TABLE app.checkpoints
  ADD COLUMN IF NOT EXISTS capture_mode text NOT NULL DEFAULT 'human';

ALTER TABLE app.checkpoints DROP CONSTRAINT IF EXISTS checkpoints_capture_mode_check;
ALTER TABLE app.checkpoints
  ADD CONSTRAINT checkpoints_capture_mode_check
  CHECK (capture_mode IN ('human', 'camera_shadow', 'camera_official'));

COMMENT ON COLUMN app.checkpoints.capture_mode IS
  'human = captura manual/chip; camera_shadow = stream→candidatos Visão; camera_official = reservado até go.';
