-- Boxes de visão: coordenadas normalizadas 0–1 (float) em vez de pixels int.
ALTER TABLE app.vision_candidates
  ALTER COLUMN box_x0 TYPE double precision,
  ALTER COLUMN box_y0 TYPE double precision,
  ALTER COLUMN box_x1 TYPE double precision,
  ALTER COLUMN box_y1 TYPE double precision;

COMMENT ON COLUMN app.vision_candidates.box_x0 IS
  'Normalizado 0–1 no frame do worker (ou legado em pixels se > 1.5).';
