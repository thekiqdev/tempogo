-- Etapa E2: promoção controlada de candidato aceite → observation rascunho (vision_draft).
-- Wiclax NÃO deve ler source=vision_draft (filtro na bridge).

ALTER TABLE app.events
  ADD COLUMN IF NOT EXISTS vision_promote_draft_enabled boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN app.events.vision_promote_draft_enabled IS
  'Quando true, operador pode promover candidatos aceite a observation source=vision_draft. Default off.';

ALTER TABLE app.vision_candidates
  ADD COLUMN IF NOT EXISTS promoted_observation_id uuid;

COMMENT ON COLUMN app.vision_candidates.promoted_observation_id IS
  'Observation rascunho criada por promoção E2; NULL = ainda não promovido.';

-- Ligação 1:1 candidato → observation (quando preenchido).
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'vision_candidates_promoted_observation_id_key'
  ) THEN
    ALTER TABLE app.vision_candidates
      ADD CONSTRAINT vision_candidates_promoted_observation_id_key UNIQUE (promoted_observation_id);
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'vision_candidates_promoted_observation_fk'
  ) THEN
    ALTER TABLE app.vision_candidates
      ADD CONSTRAINT vision_candidates_promoted_observation_fk
      FOREIGN KEY (organization_id, promoted_observation_id)
      REFERENCES app.observations (organization_id, id);
  END IF;
END $$;

-- Permitir vision_draft; session/device opcionais só para esse source.
ALTER TABLE app.observations
  ALTER COLUMN session_id DROP NOT NULL,
  ALTER COLUMN device_id DROP NOT NULL;

ALTER TABLE app.observations DROP CONSTRAINT IF EXISTS observations_source_check;
ALTER TABLE app.observations
  ADD CONSTRAINT observations_source_check
  CHECK (source IN ('manual', 'vision_draft'));

ALTER TABLE app.observations DROP CONSTRAINT IF EXISTS observations_vision_draft_shape;
ALTER TABLE app.observations
  ADD CONSTRAINT observations_vision_draft_shape CHECK (
    (source = 'manual' AND session_id IS NOT NULL AND device_id IS NOT NULL)
    OR (source = 'vision_draft' AND session_id IS NULL AND device_id IS NULL)
  );

COMMENT ON COLUMN app.observations.source IS
  'manual = captura de campo; vision_draft = rascunho promovido da Visão (não oficial / não Wiclax).';
