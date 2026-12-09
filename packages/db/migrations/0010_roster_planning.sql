-- Organizar el cuadrante antes de que entren los empleados (decisiones O1 a O5).
--
--  - Cada grupo elige su modo (O2): 'individual' (turnos distintos: se asigna a
--    cada persona) o 'shared' (mismo turno para todos: el administrador pone el
--    turno de cada día del grupo y vale para todos los miembros, también los
--    que entren después).
--  - En 'shared', lo que se le pone a una persona un día manda sobre el turno
--    del grupo ese día (O3).
--  - Empleados ficticios (O4): filas del cuadrante sin persona. Cuando entra un
--    empleado real, hereda sus turnos desde la fecha que elija el administrador.
--    Solo los ve el administrador (O5).
--
-- Una asignación es ahora de una persona (user_id), de un ficticio
-- (placeholder_id) o del grupo entero (ninguno de los dos: el «turno del grupo»).

ALTER TABLE groups ADD COLUMN roster_mode text NOT NULL DEFAULT 'individual'
  CHECK (roster_mode IN ('individual', 'shared'));

CREATE TABLE roster_placeholders (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id  uuid NOT NULL,
  group_id         uuid NOT NULL,
  name             text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 40),
  created_at       timestamptz NOT NULL DEFAULT now(),
  -- Retirado al sustituirlo por un empleado real (o a mano). Conserva sus días anteriores.
  archived_at      timestamptz,
  replaced_by      uuid REFERENCES users (id) ON DELETE SET NULL,
  FOREIGN KEY (group_id, organization_id) REFERENCES groups (id, organization_id) ON DELETE CASCADE
);
CREATE INDEX roster_placeholders_group_idx ON roster_placeholders (group_id);

CREATE TRIGGER roster_placeholders_fixed_org BEFORE UPDATE ON roster_placeholders
  FOR EACH ROW EXECUTE FUNCTION app.forbid_org_change();
CREATE TRIGGER roster_placeholders_audit AFTER INSERT OR UPDATE OR DELETE ON roster_placeholders
  FOR EACH ROW EXECUTE FUNCTION app.audit_row('id');

ALTER TABLE roster_placeholders ENABLE ROW LEVEL SECURITY;
CREATE POLICY roster_placeholders_admin ON roster_placeholders FOR ALL
  USING (app.is_admin_of_group(group_id)) WITH CHECK (app.is_admin_of_group(group_id));
GRANT SELECT ON roster_placeholders TO turnos_app;
GRANT INSERT (organization_id, group_id, name) ON roster_placeholders TO turnos_app;
GRANT UPDATE (name, archived_at) ON roster_placeholders TO turnos_app;

-- Asignaciones de ficticios y del grupo entero.
ALTER TABLE roster_assignments
  ALTER COLUMN user_id DROP NOT NULL,
  ADD COLUMN placeholder_id uuid REFERENCES roster_placeholders (id) ON DELETE CASCADE,
  ADD CONSTRAINT roster_one_owner CHECK (num_nonnulls(user_id, placeholder_id) <= 1);
-- Uno de cada clase por día, también para los ficticios y para el turno del grupo.
CREATE UNIQUE INDEX roster_one_per_kind_placeholder ON roster_assignments (group_id, placeholder_id, day, kind)
  WHERE placeholder_id IS NOT NULL;
CREATE UNIQUE INDEX roster_one_per_kind_group ON roster_assignments (group_id, day, kind)
  WHERE user_id IS NULL AND placeholder_id IS NULL;
GRANT INSERT (placeholder_id) ON roster_assignments TO turnos_app;

-- Las comprobaciones de cada asignación, ahora para los tres casos.
CREATE OR REPLACE FUNCTION app.check_roster_assignment() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$
DECLARE
  t shift_types;
BEGIN
  SELECT * INTO t FROM shift_types WHERE id = NEW.shift_type_id;
  IF t.group_id IS DISTINCT FROM NEW.group_id THEN
    RAISE EXCEPTION 'Ese turno o ausencia no es de este grupo' USING ERRCODE = 'check_violation', HINT = 'public';
  END IF;
  IF t.archived_at IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.shift_type_id IS DISTINCT FROM OLD.shift_type_id) THEN
    RAISE EXCEPTION 'Ese turno o ausencia está retirado' USING ERRCODE = 'check_violation', HINT = 'public';
  END IF;
  NEW.kind := t.kind;
  IF TG_OP = 'INSERT' THEN
    NEW.created_by := app.current_user_id();
  END IF;

  IF NEW.user_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM group_memberships
        WHERE group_id = NEW.group_id AND user_id = NEW.user_id AND left_at IS NULL) THEN
    RAISE EXCEPTION 'Esa persona no pertenece al grupo' USING ERRCODE = 'check_violation', HINT = 'public';
  END IF;
  IF NEW.placeholder_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM roster_placeholders
        WHERE id = NEW.placeholder_id AND group_id = NEW.group_id AND archived_at IS NULL) THEN
    RAISE EXCEPTION 'Ese empleado ficticio no es de este grupo o ya está retirado' USING ERRCODE = 'check_violation', HINT = 'public';
  END IF;

  IF EXISTS (SELECT 1 FROM roster_assignments a
             WHERE a.group_id = NEW.group_id AND a.day = NEW.day AND a.kind <> NEW.kind AND a.id <> NEW.id
               AND a.user_id IS NOT DISTINCT FROM NEW.user_id
               AND a.placeholder_id IS NOT DISTINCT FROM NEW.placeholder_id)
     AND NOT (SELECT shift_and_absence_same_day FROM groups WHERE id = NEW.group_id) THEN
    RAISE EXCEPTION 'En este grupo un día no puede tener a la vez un turno y una ausencia'
      USING ERRCODE = 'check_violation', HINT = 'public';
  END IF;
  RETURN NEW;
END
$$;

-- Cuadrante tal como lo ve la persona actual, ahora con el turno del grupo y los ficticios.
--  source: 'personal' (de la persona), 'group' (turno del grupo que le toca a
--  un miembro en modo 'shared'), 'placeholder' (de un ficticio) o 'plan' (el
--  turno del grupo en sí). Los dos últimos, solo para administradores (O5).
DROP FUNCTION app.group_roster(uuid, date, date);
CREATE FUNCTION app.group_roster(p_group uuid, p_from date, p_to date)
RETURNS TABLE (user_id uuid, placeholder_id uuid, day date, shift_type_id uuid, source text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$
  WITH me AS (
    SELECT app.current_user_id() AS id, app.is_admin_of_group(p_group) AS admin,
           EXISTS (SELECT 1 FROM group_memberships
                   WHERE group_id = p_group AND user_id = app.current_user_id() AND left_at IS NULL) AS member
  ), g AS (
    SELECT collective_roster_visible, absence_reason_visible, roster_mode,
           (SELECT id FROM shift_types WHERE group_id = p_group AND system_key = 'free') AS free_id
    FROM groups WHERE id = p_group
  ), plan AS (
    SELECT a.day, a.shift_type_id, a.kind FROM roster_assignments a
     WHERE a.group_id = p_group AND a.day BETWEEN p_from AND p_to
       AND a.user_id IS NULL AND a.placeholder_id IS NULL
  ), people AS (
    -- De cada persona: lo suyo y, en modo 'shared', el turno del grupo los días que no tiene nada propio.
    SELECT a.user_id, a.day, a.shift_type_id, a.kind, 'personal' AS source
      FROM roster_assignments a
     WHERE a.group_id = p_group AND a.day BETWEEN p_from AND p_to AND a.user_id IS NOT NULL
    UNION ALL
    SELECT gm.user_id, p.day, p.shift_type_id, p.kind, 'group'
      FROM group_memberships gm CROSS JOIN plan p CROSS JOIN g
     WHERE g.roster_mode = 'shared' AND gm.group_id = p_group AND gm.left_at IS NULL
       AND NOT EXISTS (SELECT 1 FROM roster_assignments o
                        WHERE o.group_id = p_group AND o.user_id = gm.user_id AND o.day = p.day)
  )
  SELECT x.user_id, NULL::uuid, x.day,
         CASE
           WHEN me.admin OR x.user_id = me.id OR x.kind = 'shift' THEN x.shift_type_id
           WHEN g.absence_reason_visible AND NOT t.is_health THEN x.shift_type_id
           ELSE g.free_id
         END,
         x.source
    FROM people x
    JOIN shift_types t ON t.id = x.shift_type_id
    CROSS JOIN me CROSS JOIN g
   WHERE me.admin OR (me.member AND (x.user_id = me.id OR g.collective_roster_visible))
  UNION ALL
  SELECT NULL, a.placeholder_id, a.day, a.shift_type_id, 'placeholder'
    FROM roster_assignments a CROSS JOIN me
   WHERE me.admin AND a.group_id = p_group AND a.day BETWEEN p_from AND p_to AND a.placeholder_id IS NOT NULL
  UNION ALL
  SELECT NULL, NULL, p.day, p.shift_type_id, 'plan'
    FROM plan p CROSS JOIN me
   WHERE me.admin
$$;
REVOKE ALL ON FUNCTION app.group_roster(uuid, date, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.group_roster(uuid, date, date) TO turnos_app;

-- Un empleado real sustituye a un ficticio (O4): hereda sus días desde p_from
-- (lo que tuviera él esos días se sustituye) y el ficticio queda retirado,
-- con sus días anteriores como historial.
CREATE FUNCTION app.replace_placeholder(p_placeholder uuid, p_user uuid, p_from date) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$
DECLARE
  ph roster_placeholders;
  moved integer;
BEGIN
  SELECT * INTO ph FROM roster_placeholders WHERE id = p_placeholder;
  IF ph.id IS NULL OR NOT app.is_admin_of_group(ph.group_id) THEN
    RAISE EXCEPTION 'Empleado ficticio no encontrado' USING ERRCODE = 'no_data_found', HINT = 'public';
  END IF;
  IF ph.archived_at IS NOT NULL THEN
    RAISE EXCEPTION 'Ese empleado ficticio ya está retirado' USING ERRCODE = 'object_not_in_prerequisite_state', HINT = 'public';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM group_memberships
                  WHERE group_id = ph.group_id AND user_id = p_user AND left_at IS NULL) THEN
    RAISE EXCEPTION 'Esa persona no pertenece al grupo' USING ERRCODE = 'check_violation', HINT = 'public';
  END IF;

  DELETE FROM roster_assignments
   WHERE group_id = ph.group_id AND user_id = p_user AND day >= p_from
     AND day IN (SELECT day FROM roster_assignments WHERE placeholder_id = p_placeholder AND day >= p_from);
  UPDATE roster_assignments SET user_id = p_user, placeholder_id = NULL
   WHERE placeholder_id = p_placeholder AND day >= p_from;
  GET DIAGNOSTICS moved = ROW_COUNT;
  UPDATE roster_placeholders SET archived_at = now(), replaced_by = p_user WHERE id = p_placeholder;
  RETURN moved;
END
$$;
REVOKE ALL ON FUNCTION app.replace_placeholder(uuid, uuid, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.replace_placeholder(uuid, uuid, date) TO turnos_app;
