-- Perfil de cada persona y foto de la organización (decisiones U1 y U2).
--
--  - Cada persona edita su nombre, su foto, su puesto o categoría, su número
--    de carnet profesional (FFCCSS, opcional) y su fecha de ingreso en la
--    empresa o en el turno.
--  - El perfil lo ven la propia persona y quienes la administran: el
--    administrador de un grupo suyo o de una organización suya.
--  - La fecha de ingreso cuenta para la antigüedad del reparto (R9) cuando
--    el administrador no ha puesto otra.
--  - El administrador de la organización pone su foto; la ven sus miembros.
--
-- Las fotos se guardan en JPEG, ya reducidas por la app (como mucho 300 KB),
-- en tablas aparte: así no entran en el registro de auditoría.

CREATE TABLE profiles (
  user_id       uuid PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  position      text CHECK (char_length(position) BETWEEN 1 AND 80),
  badge_number  text CHECK (char_length(badge_number) BETWEEN 1 AND 40),
  start_date    date CHECK (start_date BETWEEN '1950-01-01' AND '2100-12-31'),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

-- ¿Administra la persona actual a esta otra? (de un grupo o de una organización suya)
CREATE FUNCTION app.administers_user(p_user uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$
  SELECT EXISTS (SELECT 1 FROM group_memberships m
                  WHERE m.user_id = p_user AND m.left_at IS NULL AND app.is_admin_of_group(m.group_id))
      OR EXISTS (SELECT 1 FROM organization_memberships o
                  WHERE o.user_id = p_user AND app.is_org_admin(o.organization_id))
$$;

ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY profiles_select ON profiles FOR SELECT
  USING (user_id = app.current_user_id() OR app.administers_user(user_id));
CREATE POLICY profiles_insert ON profiles FOR INSERT WITH CHECK (user_id = app.current_user_id());
CREATE POLICY profiles_update ON profiles FOR UPDATE
  USING (user_id = app.current_user_id()) WITH CHECK (user_id = app.current_user_id());
GRANT SELECT, INSERT, UPDATE ON profiles TO turnos_app;
CREATE TRIGGER profiles_audit AFTER INSERT OR UPDATE OR DELETE ON profiles
  FOR EACH ROW EXECUTE FUNCTION app.audit_row('user_id');

REVOKE ALL ON FUNCTION app.administers_user(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.administers_user(uuid) TO turnos_app;

CREATE TABLE user_photos (
  user_id     uuid PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  photo       bytea NOT NULL CHECK (octet_length(photo) <= 300000),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE user_photos ENABLE ROW LEVEL SECURITY;
CREATE POLICY user_photos_select ON user_photos FOR SELECT
  USING (user_id = app.current_user_id() OR app.administers_user(user_id));
CREATE POLICY user_photos_write ON user_photos FOR ALL
  USING (user_id = app.current_user_id()) WITH CHECK (user_id = app.current_user_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON user_photos TO turnos_app;

CREATE TABLE organization_photos (
  organization_id  uuid PRIMARY KEY REFERENCES organizations (id) ON DELETE CASCADE,
  photo            bytea NOT NULL CHECK (octet_length(photo) <= 300000),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE organization_photos ENABLE ROW LEVEL SECURITY;
CREATE POLICY organization_photos_select ON organization_photos FOR SELECT
  USING (organization_id = ANY (app.user_organization_ids()));
CREATE POLICY organization_photos_write ON organization_photos FOR ALL
  USING (app.is_org_admin(organization_id)) WITH CHECK (app.is_org_admin(organization_id));
GRANT SELECT, INSERT, UPDATE, DELETE ON organization_photos TO turnos_app;

-- La antigüedad del reparto (R9): la que pone el administrador; si no, la
-- fecha de ingreso del perfil; si tampoco, el día en que entró en el grupo.
CREATE OR REPLACE FUNCTION app.allocation_candidates(p_group uuid, p_day date)
RETURNS TABLE (request_id uuid, user_id uuid, user_name text, shift_type_id uuid, seniority date, night boolean, off_days date[], off_nights date[])
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$
BEGIN
  IF NOT app.can_approve_requests(p_group) THEN
    RAISE EXCEPTION 'Grupo no encontrado' USING ERRCODE = 'no_data_found', HINT = 'public';
  END IF;
  RETURN QUERY
  SELECT r.id, r.user_id, u.display_name, r.shift_type_id,
         coalesce(m.seniority_date, p.start_date, m.joined_at::date),
         app.had_night(p_group, r.user_id, p_day),
         coalesce(array_agg(DISTINCT o.day) FILTER (WHERE o.day IS NOT NULL), '{}'),
         coalesce(array_agg(DISTINCT o.day) FILTER (WHERE o.on_night), '{}')
    FROM shift_requests r
    JOIN users u ON u.id = r.user_id
    JOIN group_memberships m ON m.group_id = r.group_id AND m.user_id = r.user_id
    LEFT JOIN profiles p ON p.user_id = r.user_id
    LEFT JOIN LATERAL (
      SELECT a.day, a.on_night FROM roster_assignments a JOIN shift_types t ON t.id = a.shift_type_id
       WHERE a.group_id = p_group AND a.user_id = r.user_id AND app.counts_for_limit(t) AND a.day <> p_day
         AND a.day BETWEEN date_trunc('year', p_day)::date AND (date_trunc('year', p_day) + interval '1 year - 1 day')::date
    ) o ON true
   WHERE r.group_id = p_group AND r.status = 'pending' AND p_day BETWEEN r.start_day AND r.end_day
   GROUP BY r.id, r.user_id, u.display_name, r.shift_type_id, m.seniority_date, p.start_date, m.joined_at;
END
$$;
