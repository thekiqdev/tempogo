-- Lookup de token de worker sem app.organization_id (RLS FORCE bloqueava o Bearer).
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cronocheckpoint_token_lookup') THEN
    CREATE ROLE cronocheckpoint_token_lookup NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION BYPASSRLS;
  END IF;
END $$;

GRANT USAGE ON SCHEMA app TO cronocheckpoint_token_lookup;
GRANT SELECT (id, organization_id, token_hash, revoked_at)
  ON app.vision_worker_credentials TO cronocheckpoint_token_lookup;

CREATE OR REPLACE FUNCTION app.vision_worker_by_token(p_token_hash text)
RETURNS TABLE (id uuid, organization_id uuid)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = app, pg_temp
AS $$
  SELECT c.id, c.organization_id
  FROM app.vision_worker_credentials c
  WHERE c.token_hash = p_token_hash AND c.revoked_at IS NULL;
$$;

ALTER FUNCTION app.vision_worker_by_token(text) OWNER TO cronocheckpoint_token_lookup;
REVOKE ALL ON FUNCTION app.vision_worker_by_token(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.vision_worker_by_token(text) TO cronocheckpoint_app;

COMMENT ON FUNCTION app.vision_worker_by_token(text) IS
  'Resolve credencial de worker por hash sem contexto de tenant; usado só no Bearer do worker sombra.';
