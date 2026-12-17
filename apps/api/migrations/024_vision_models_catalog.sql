-- Sprint 4 / P5: catálogo Super Admin de modelos de visão (sem upload de pesos).
CREATE TABLE app.vision_models (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE CHECK (length(name) BETWEEN 1 AND 120),
  label text NOT NULL CHECK (length(label) BETWEEN 2 AND 160),
  artifact_sha256 text NOT NULL CHECK (artifact_sha256 ~ '^[a-f0-9]{64}$'),
  artifact_path text,
  license_note text,
  framework text,
  metrics jsonb NOT NULL DEFAULT '{}'::jsonb,
  links jsonb NOT NULL DEFAULT '{}'::jsonb,
  manifest jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'approved', 'rejected', 'retired')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  approved_at timestamptz,
  approved_by uuid REFERENCES app.users(id),
  rejected_at timestamptz,
  rejected_by uuid REFERENCES app.users(id),
  retired_at timestamptz,
  retired_by uuid REFERENCES app.users(id),
  reason text
);

CREATE UNIQUE INDEX vision_models_one_approved
  ON app.vision_models ((status))
  WHERE status = 'approved';

CREATE INDEX vision_models_status ON app.vision_models (status, updated_at DESC);

COMMENT ON TABLE app.vision_models IS
  'Catálogo de modelos de visão; Super Admin aprova. Worker só usa status=approved.';

GRANT SELECT, INSERT, UPDATE ON app.vision_models TO cronocheckpoint_platform;
GRANT SELECT ON app.vision_models TO cronocheckpoint_app;
