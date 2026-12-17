-- F1 realinhamento: câmara é um ACESSO do checkpoint, não um modo do posto.
-- capture_mode em checkpoints fica deprecated (ignorado pela API/UI).

ALTER TABLE app.checkpoint_credentials
  ADD COLUMN IF NOT EXISTS access_kind text NOT NULL DEFAULT 'human';

ALTER TABLE app.checkpoint_credentials DROP CONSTRAINT IF EXISTS checkpoint_credentials_access_kind_check;
ALTER TABLE app.checkpoint_credentials
  ADD CONSTRAINT checkpoint_credentials_access_kind_check
  CHECK (access_kind IN ('human', 'vision_camera'));

COMMENT ON COLUMN app.checkpoint_credentials.access_kind IS
  'human = aparelho/operador de campo; vision_camera = fonte IA/câmara no mesmo posto (sombra até go).';

COMMENT ON COLUMN app.checkpoints.capture_mode IS
  'DEPRECATED F1-realign: usar checkpoint_credentials.access_kind. Mantido só por compatibilidade.';
