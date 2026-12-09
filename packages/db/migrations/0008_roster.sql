-- Cuadrante del grupo (decisiones C1 a C5 y F1).
--
--  - Una asignación es: un miembro, un día, un tipo (turno o ausencia) y su
--    origen (manual, generada por un patrón o por una solicitud aprobada).
--  - Por día, como mucho un turno y una ausencia. Las dos a la vez solo si el
--    administrador lo activa en su grupo (C4). El horario partido no son dos
--    turnos: es un turno con dos tramos (C1).
--  - Un día sin nada asignado cuenta como Libre (C2): no se guarda nada.
--  - Los cambios se ven al momento (C3): no hay borradores.
--  - Los trabajadores ven el cuadrante de todo el grupo salvo que el
--    administrador lo oculte (C5). Los compañeros ven las ausencias como
--    «Libre», salvo que el administrador permita ver el motivo; las de salud,
--    siempre «Libre» (F1). Por eso el cuadrante colectivo se lee con
--    app.group_roster(), que ya devuelve las ausencias enmascaradas.

-- Horario partido (C1): segundo tramo opcional de un turno con horas.
ALTER TABLE shift_types
  ADD COLUMN starts_at2 time,
  ADD COLUMN ends_at2   time,
  ADD CHECK ((starts_at2 IS NULL) = (ends_at2 IS NULL)),
  ADD CHECK (starts_at2 IS NULL OR starts_at IS NOT NULL);
GRANT INSERT (starts_at2, ends_at2), UPDATE (starts_at2, ends_at2) ON shift_types TO turnos_app;

-- Ajustes del grupo.
ALTER TABLE groups
  ADD COLUMN collective_roster_visible  boolean NOT NULL DEFAULT true,   -- C5
  ADD COLUMN absence_reason_visible     boolean NOT NULL DEFAULT false,  -- F1
  ADD COLUMN shift_and_absence_same_day boolean NOT NULL DEFAULT false;  -- C4

CREATE TABLE roster_assignments (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id  uuid NOT NULL,
  group_id         uuid NOT NULL,
  user_id          uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  day              date NOT NULL,
  shift_type_id    uuid NOT NULL REFERENCES shift_types (id),
  -- Copia del tipo (turno o ausencia), para la regla de uno de cada por día.
  kind             text NOT NULL CHECK (kind IN ('shift', 'absence')),
  origin           text NOT NULL DEFAULT 'manual' CHECK (origin IN ('manual', 'generated', 'request')),
  created_by       uuid REFERENCES users (id) ON DELETE SET NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (group_id, organization_id) REFERENCES groups (id, organization_id) ON DELETE CASCADE,
  CONSTRAINT roster_one_per_kind UNIQUE (group_id, user_id, day, kind)
);
CREATE INDEX roster_assignments_group_day_idx ON roster_assignments (group_id, day);

-- Comprueba cada asignación: tipo del mismo grupo y en uso, persona que
-- pertenece al grupo, y la regla de turno y ausencia el mismo día (C4).
CREATE FUNCTION app.check_roster_assignment() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$
DECLARE
  t shift_types;
BEGIN
  SELECT * INTO t FROM shift_types WHERE id = NEW.shift_type_id;
  IF t.group_id IS DISTINCT FROM NEW.group_id THEN
    RAISE EXCEPTION 'Ese turno o ausencia no es de este grupo' USING ERRCODE = 'check_violation', HINT = 'public';
  END IF;
  IF t.archived_at IS NOT NULL THEN
    RAISE EXCEPTION 'Ese turno o ausencia está retirado' USING ERRCODE = 'check_violation', HINT = 'public';
  END IF;
  NEW.kind := t.kind;
  NEW.created_by := app.current_user_id();

  IF NOT EXISTS (SELECT 1 FROM group_memberships
                 WHERE group_id = NEW.group_id AND user_id = NEW.user_id AND left_at IS NULL) THEN
    RAISE EXCEPTION 'Esa persona no pertenece al grupo' USING ERRCODE = 'check_violation', HINT = 'public';
  END IF;

  IF EXISTS (SELECT 1 FROM roster_assignments a
             WHERE a.group_id = NEW.group_id AND a.user_id = NEW.user_id AND a.day = NEW.day
               AND a.kind <> NEW.kind AND a.id <> NEW.id)
     AND NOT (SELECT shift_and_absence_same_day FROM groups WHERE id = NEW.group_id) THEN
    RAISE EXCEPTION 'En este grupo un día no puede tener a la vez un turno y una ausencia'
      USING ERRCODE = 'check_violation', HINT = 'public';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER roster_assignments_check BEFORE INSERT OR UPDATE ON roster_assignments
  FOR EACH ROW EXECUTE FUNCTION app.check_roster_assignment();
CREATE TRIGGER roster_assignments_fixed_org BEFORE UPDATE ON roster_assignments
  FOR EACH ROW EXECUTE FUNCTION app.forbid_org_change();
CREATE TRIGGER roster_assignments_audit AFTER INSERT OR UPDATE OR DELETE ON roster_assignments
  FOR EACH ROW EXECUTE FUNCTION app.audit_row('id');

ALTER TABLE roster_assignments ENABLE ROW LEVEL SECURITY;

-- Directamente en la tabla: los administradores ven todo su grupo y cada
-- persona sus propias filas. Lo de los compañeros pasa por app.group_roster().
CREATE POLICY roster_select ON roster_assignments FOR SELECT
  USING (user_id = app.current_user_id() OR app.is_admin_of_group(group_id));
CREATE POLICY roster_insert ON roster_assignments FOR INSERT
  WITH CHECK (app.is_admin_of_group(group_id));
CREATE POLICY roster_update ON roster_assignments FOR UPDATE
  USING (app.is_admin_of_group(group_id)) WITH CHECK (app.is_admin_of_group(group_id));
CREATE POLICY roster_delete ON roster_assignments FOR DELETE
  USING (app.is_admin_of_group(group_id));

GRANT SELECT, DELETE ON roster_assignments TO turnos_app;
GRANT INSERT (organization_id, group_id, user_id, day, shift_type_id, origin) ON roster_assignments TO turnos_app;
GRANT UPDATE (shift_type_id) ON roster_assignments TO turnos_app;

-- Cuadrante del grupo entre dos fechas, tal como lo puede ver la persona actual.
--  - Administradores: todo, con el tipo real.
--  - Miembros activos: lo suyo con el tipo real; lo de los compañeros solo si
--    el grupo muestra el cuadrante colectivo (C5), y sus ausencias como el
--    «Libre» del grupo salvo que se permita ver el motivo y no sea de salud (F1).
--  - Nadie más: nada.
CREATE FUNCTION app.group_roster(p_group uuid, p_from date, p_to date)
RETURNS TABLE (user_id uuid, day date, shift_type_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$
  WITH me AS (
    SELECT app.current_user_id() AS id, app.is_admin_of_group(p_group) AS admin,
           EXISTS (SELECT 1 FROM group_memberships
                   WHERE group_id = p_group AND user_id = app.current_user_id() AND left_at IS NULL) AS member
  ), g AS (
    SELECT collective_roster_visible, absence_reason_visible,
           (SELECT id FROM shift_types WHERE group_id = p_group AND system_key = 'free') AS free_id
    FROM groups WHERE id = p_group
  )
  SELECT a.user_id, a.day,
         CASE
           WHEN me.admin OR a.user_id = me.id OR a.kind = 'shift' THEN a.shift_type_id
           WHEN g.absence_reason_visible AND NOT t.is_health THEN a.shift_type_id
           ELSE g.free_id
         END
  FROM roster_assignments a
  JOIN shift_types t ON t.id = a.shift_type_id
  CROSS JOIN me CROSS JOIN g
  WHERE a.group_id = p_group AND a.day BETWEEN p_from AND p_to
    AND (me.admin OR (me.member AND (a.user_id = me.id OR g.collective_roster_visible)))
$$;

REVOKE ALL ON FUNCTION app.check_roster_assignment(), app.group_roster(uuid, date, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.group_roster(uuid, date, date) TO turnos_app;
