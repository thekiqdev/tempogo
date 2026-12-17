-- Módulos da plataforma: Visão live (WHIP/stream) activável em Configurações.
ALTER TABLE app.platform_settings
  ADD COLUMN IF NOT EXISTS vision_live_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS vision_live_whip_base text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS vision_live_rtsp_base text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS vision_live_path_prefix text NOT NULL DEFAULT 'tg';

GRANT SELECT (
  singleton,
  vision_live_enabled,
  vision_live_whip_base,
  vision_live_rtsp_base,
  vision_live_path_prefix
) ON app.platform_settings TO cronocheckpoint_app;
