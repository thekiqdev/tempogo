-- Sprint 3: revisão humana de candidatos sombra.
ALTER TABLE app.vision_candidates
  ADD COLUMN IF NOT EXISTS reviewed_at timestamptz,
  ADD COLUMN IF NOT EXISTS reviewed_by uuid REFERENCES app.users(id),
  ADD COLUMN IF NOT EXISTS review_note text,
  ADD COLUMN IF NOT EXISTS reviewed_bib text CHECK (reviewed_bib IS NULL OR reviewed_bib ~ '^[0-9]{1,8}$');

COMMENT ON COLUMN app.vision_candidates.reviewed_bib IS
  'Bib efectivo após correção humana; NULL = manter bib original.';
