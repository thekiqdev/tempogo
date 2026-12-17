-- Sprint 1: candidatos de visão em modo sombra (não são observations / Wiclax).
ALTER TABLE app.events
  ADD COLUMN IF NOT EXISTS vision_shadow_enabled boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN app.events.vision_shadow_enabled IS
  'Quando true, worker de visão pode POST candidatos sombra neste evento.';

CREATE TABLE app.vision_worker_credentials (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES app.organizations(id),
  token_hash text UNIQUE NOT NULL,
  label text NOT NULL CHECK (length(label) BETWEEN 2 AND 80),
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  UNIQUE (organization_id, id)
);

CREATE TABLE app.vision_candidates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  event_id uuid NOT NULL,
  checkpoint_id uuid NOT NULL,
  client_event_id uuid NOT NULL,
  bib text NOT NULL CHECK (bib ~ '^[0-9]{1,8}$'),
  t_ms double precision NOT NULL CHECK (t_ms >= 0),
  conf double precision NOT NULL CHECK (conf >= 0 AND conf <= 1),
  box_x0 int, box_y0 int, box_x1 int, box_y1 int,
  track_id int,
  frame int,
  det_score double precision,
  held boolean NOT NULL DEFAULT false,
  locked boolean NOT NULL DEFAULT false,
  model_version text NOT NULL CHECK (length(model_version) BETWEEN 1 AND 120),
  artifact_sha256 text CHECK (artifact_sha256 IS NULL OR artifact_sha256 ~ '^[a-f0-9]{64}$'),
  video_ref text,
  status text NOT NULL DEFAULT 'suggested'
    CHECK (status IN ('suggested', 'accepted', 'rejected')),
  canonical_payload jsonb NOT NULL,
  received_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (organization_id, event_id, client_event_id),
  UNIQUE (organization_id, id),
  FOREIGN KEY (organization_id, event_id) REFERENCES app.events (organization_id, id),
  FOREIGN KEY (organization_id, event_id, checkpoint_id)
    REFERENCES app.checkpoints (organization_id, event_id, id)
);

CREATE INDEX vision_candidates_event_received
  ON app.vision_candidates (organization_id, event_id, received_at DESC, id);

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['vision_worker_credentials', 'vision_candidates'] LOOP
    EXECUTE format('ALTER TABLE app.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE app.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_scope ON app.%I USING (organization_id=nullif(current_setting(''app.organization_id'',true),'''')::uuid) WITH CHECK (organization_id=nullif(current_setting(''app.organization_id'',true),'''')::uuid)',
      t
    );
  END LOOP;
END $$;

GRANT SELECT, INSERT, UPDATE ON app.vision_worker_credentials TO cronocheckpoint_app;
GRANT SELECT, INSERT, UPDATE ON app.vision_candidates TO cronocheckpoint_app;
