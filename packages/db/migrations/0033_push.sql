-- Avisos en el móvil (N2, 2026-12-13): cada aviso de la app llega también al
-- móvil de la persona como notificación. La API los recoge cada pocos segundos
-- (app.claim_pushes) y los manda por el servicio de avisos de Expo.

-- Los móviles de cada persona. Un móvil es de quien inició sesión en él la última vez.
CREATE TABLE push_tokens (
  token       text PRIMARY KEY CHECK (length(token) BETWEEN 10 AND 300),
  user_id     uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX push_tokens_user_idx ON push_tokens (user_id);
-- Sin políticas: solo se toca con las funciones de abajo.
ALTER TABLE push_tokens ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION app.register_push_token(p_token text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$
DECLARE uid uuid := app.current_user_id();
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Sin sesión' USING ERRCODE = '42501'; END IF;
  INSERT INTO push_tokens (token, user_id) VALUES (p_token, uid)
  ON CONFLICT (token) DO UPDATE SET user_id = uid, updated_at = now();
END
$$;

CREATE FUNCTION app.unregister_push_token(p_token text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$ DELETE FROM push_tokens WHERE token = p_token AND user_id = app.current_user_id() $$;

-- Un móvil que ya no existe (lo dice Expo): se olvida.
CREATE FUNCTION app.drop_push_token(p_token text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$ DELETE FROM push_tokens WHERE token = p_token $$;

-- Cuándo se mandó al móvil. Los de cuadrante se juntan (y cambian created_at):
-- si cambia después de mandarlo, se vuelve a mandar.
ALTER TABLE notifications ADD COLUMN pushed_at timestamptz;
UPDATE notifications SET pushed_at = now();

-- Los avisos por mandar: sin leer, con medio minuto de calma (para juntar los
-- cambios seguidos del cuadrante) y de menos de un día. Quedan marcados.
CREATE FUNCTION app.claim_pushes()
RETURNS TABLE (token text, title text, body text, group_id uuid, link text, day text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$
BEGIN
  RETURN QUERY
  WITH due AS (
    UPDATE notifications n SET pushed_at = now()
     WHERE n.read_at IS NULL AND (n.pushed_at IS NULL OR n.created_at > n.pushed_at)
       AND n.created_at < now() - interval '30 seconds' AND n.created_at > now() - interval '1 day'
    RETURNING n.user_id, n.title, n.body, n.group_id, n.link, n.days
  )
  SELECT t.token, d.title, d.body, d.group_id, d.link, to_char(d.days[1], 'YYYY-MM-DD')
    FROM due d JOIN push_tokens t ON t.user_id = d.user_id;
END
$$;

REVOKE ALL ON FUNCTION app.register_push_token(text), app.unregister_push_token(text), app.drop_push_token(text),
  app.claim_pushes() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.register_push_token(text), app.unregister_push_token(text), app.drop_push_token(text),
  app.claim_pushes() TO turnos_app;
