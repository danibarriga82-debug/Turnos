-- Turnos en el calendario del móvil (U6, 2026-12-13): cada persona tiene un
-- enlace secreto de calendario (iCalendar). Al suscribirse a él, el calendario
-- del móvil enseña sus turnos y ausencias y los actualiza solo. Quien tenga el
-- enlace ve esos turnos: se puede cambiar por otro, y el anterior deja de valer.
CREATE TABLE calendar_feeds (
  user_id     uuid PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  token       text NOT NULL UNIQUE,
  created_at  timestamptz NOT NULL DEFAULT now()
);
-- Sin políticas: solo se toca con las funciones de abajo.
ALTER TABLE calendar_feeds ENABLE ROW LEVEL SECURITY;

-- El enlace de la persona; si no tiene, se crea. Con p_new, uno nuevo.
CREATE FUNCTION app.calendar_feed_token(p_new boolean) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$
DECLARE
  uid uuid := app.current_user_id();
  fresh text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  result text;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Sin sesión' USING ERRCODE = '42501'; END IF;
  INSERT INTO calendar_feeds (user_id, token) VALUES (uid, fresh)
  ON CONFLICT (user_id) DO UPDATE SET token = CASE WHEN p_new THEN fresh ELSE calendar_feeds.token END,
                                      created_at = CASE WHEN p_new THEN now() ELSE calendar_feeds.created_at END
  RETURNING token INTO result;
  RETURN result;
END
$$;

-- De quién es un enlace (sin sesión: lo pide el calendario del móvil).
CREATE FUNCTION app.calendar_feed_user(p_token text) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$ SELECT user_id FROM calendar_feeds WHERE token = p_token $$;

REVOKE ALL ON FUNCTION app.calendar_feed_token(boolean), app.calendar_feed_user(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.calendar_feed_token(boolean), app.calendar_feed_user(text) TO turnos_app;
