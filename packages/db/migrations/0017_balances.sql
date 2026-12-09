-- Saldos de ausencias (fase 4, decisiones R3 y R4).
--
--  - R3: cada ausencia puede tener unos días al año en el grupo
--    (shift_types.annual_days; sin valor, no lleva saldo). El administrador
--    puede poner otra cantidad a una persona un año concreto
--    (member_allowances).
--  - R4: cada grupo elige qué días descuenta una ausencia: los que a la
--    persona le tocaba trabajar ('work_days') o todos ('calendar_days').
--    Para saber si le tocaba trabajar, al poner una ausencia se anota si ese
--    día tenía turno, propio o el del grupo (roster_assignments.on_work_day).
--  - Lo usado sale del cuadrante, venga de una solicitud o de un cambio a mano.

ALTER TABLE shift_types ADD COLUMN annual_days smallint CHECK (annual_days BETWEEN 0 AND 366);
GRANT INSERT (annual_days), UPDATE (annual_days) ON shift_types TO turnos_app;

ALTER TABLE groups ADD COLUMN balance_counts text NOT NULL DEFAULT 'work_days'
  CHECK (balance_counts IN ('work_days', 'calendar_days'));
GRANT UPDATE (balance_counts) ON groups TO turnos_app;

ALTER TABLE roster_assignments ADD COLUMN on_work_day boolean NOT NULL DEFAULT false;
GRANT INSERT (on_work_day) ON roster_assignments TO turnos_app;

CREATE TABLE member_allowances (
  organization_id  uuid NOT NULL,
  group_id         uuid NOT NULL,
  user_id          uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  shift_type_id    uuid NOT NULL REFERENCES shift_types (id) ON DELETE CASCADE,
  year             smallint NOT NULL CHECK (year BETWEEN 2000 AND 2100),
  days             smallint NOT NULL CHECK (days BETWEEN 0 AND 366),
  PRIMARY KEY (group_id, user_id, shift_type_id, year),
  FOREIGN KEY (group_id, organization_id) REFERENCES groups (id, organization_id) ON DELETE CASCADE
);
CREATE TRIGGER member_allowances_fixed_org BEFORE UPDATE ON member_allowances
  FOR EACH ROW EXECUTE FUNCTION app.forbid_org_change();
CREATE TRIGGER member_allowances_audit AFTER INSERT OR UPDATE OR DELETE ON member_allowances
  FOR EACH ROW EXECUTE FUNCTION app.audit_row('group_id', 'user_id', 'shift_type_id', 'year');

ALTER TABLE member_allowances ENABLE ROW LEVEL SECURITY;
CREATE POLICY member_allowances_select ON member_allowances FOR SELECT
  USING (user_id = app.current_user_id() OR app.is_admin_of_group(group_id));
CREATE POLICY member_allowances_insert ON member_allowances FOR INSERT
  WITH CHECK (app.is_admin_of_group(group_id));
CREATE POLICY member_allowances_update ON member_allowances FOR UPDATE
  USING (app.is_admin_of_group(group_id)) WITH CHECK (app.is_admin_of_group(group_id));
CREATE POLICY member_allowances_delete ON member_allowances FOR DELETE
  USING (app.is_admin_of_group(group_id));
GRANT SELECT, INSERT, DELETE ON member_allowances TO turnos_app;
GRANT UPDATE (days) ON member_allowances TO turnos_app;

-- ¿Era día de trabajo para esa persona? Tenía turno, suyo o (en «mismo turno
-- para todos» y sin nada propio ese día) el del grupo, o ya tenía una
-- ausencia anotada como día de trabajo, para que volver a guardar el día no
-- lo pierda (R4).
CREATE FUNCTION app.had_shift(p_group uuid, p_user uuid, p_day date) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$
  SELECT EXISTS (SELECT 1 FROM roster_assignments
                  WHERE group_id = p_group AND user_id = p_user AND day = p_day AND (kind = 'shift' OR on_work_day))
      OR (NOT EXISTS (SELECT 1 FROM roster_assignments WHERE group_id = p_group AND user_id = p_user AND day = p_day)
          AND EXISTS (SELECT 1 FROM groups WHERE id = p_group AND roster_mode = 'shared')
          AND EXISTS (SELECT 1 FROM roster_assignments
                       WHERE group_id = p_group AND user_id IS NULL AND placeholder_id IS NULL
                         AND day = p_day AND kind = 'shift'))
$$;

-- Al aprobar una solicitud, se anota también si cada día le tocaba trabajar.
CREATE OR REPLACE FUNCTION app.resolve_shift_request(p_request uuid, p_approve boolean, p_note text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$
DECLARE
  uid   uuid := app.current_user_id();
  req   shift_requests%ROWTYPE;
  t     shift_types%ROWTYPE;
  both_allowed boolean;
  worked boolean;
  d     date;
BEGIN
  SELECT * INTO req FROM shift_requests WHERE id = p_request FOR UPDATE;
  IF NOT FOUND OR uid IS NULL OR NOT app.can_approve_requests(req.group_id) THEN
    RAISE EXCEPTION 'Solicitud no encontrada' USING ERRCODE = 'no_data_found', HINT = 'public';
  END IF;
  IF req.user_id = uid THEN
    RAISE EXCEPTION 'No puedes resolver tus propias solicitudes: lo hace otro administrador o el responsable delegado'
      USING ERRCODE = 'insufficient_privilege', HINT = 'public';
  END IF;
  IF req.status <> 'pending' THEN
    RAISE EXCEPTION 'La solicitud ya está resuelta' USING ERRCODE = 'object_not_in_prerequisite_state', HINT = 'public';
  END IF;

  IF p_approve THEN
    SELECT * INTO t FROM shift_types WHERE id = req.shift_type_id;
    IF t.archived_at IS NOT NULL THEN
      RAISE EXCEPTION 'Ese turno o ausencia está retirado: no se puede aprobar' USING ERRCODE = 'check_violation', HINT = 'public';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM group_memberships WHERE group_id = req.group_id AND user_id = req.user_id AND left_at IS NULL) THEN
      RAISE EXCEPTION 'Esa persona ya no está en el grupo' USING ERRCODE = 'check_violation', HINT = 'public';
    END IF;
    SELECT shift_and_absence_same_day INTO both_allowed FROM groups WHERE id = req.group_id;
    FOR d IN SELECT generate_series(req.start_day, req.end_day, interval '1 day')::date LOOP
      worked := app.had_shift(req.group_id, req.user_id, d);
      DELETE FROM roster_assignments
       WHERE group_id = req.group_id AND user_id = req.user_id AND day = d
         AND (kind = t.kind OR NOT both_allowed);
      INSERT INTO roster_assignments (organization_id, group_id, user_id, day, shift_type_id, origin, on_work_day)
      VALUES (req.organization_id, req.group_id, req.user_id, d, req.shift_type_id, 'request', worked AND t.kind = 'absence');
    END LOOP;
  END IF;

  UPDATE shift_requests
     SET status = CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END,
         resolved_at = now(), resolved_by = uid, resolution_note = nullif(btrim(p_note), '')
   WHERE id = p_request;
END
$$;

-- Saldos de un grupo un año: por persona y ausencia con días al año, lo que
-- tiene, lo gastado y lo pedido pendiente. Cada uno ve el suyo; los
-- administradores, el de todos.
CREATE FUNCTION app.group_balances(p_group uuid, p_year int)
RETURNS TABLE (user_id uuid, shift_type_id uuid, allowed int, adjusted boolean, used int, pending int)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$
  WITH g AS (
    SELECT balance_counts = 'work_days' AS work_only, make_date(p_year, 1, 1) AS y0, make_date(p_year, 12, 31) AS y1
      FROM groups WHERE id = p_group
  ), people AS (
    SELECT gm.user_id FROM group_memberships gm
     WHERE gm.group_id = p_group AND gm.left_at IS NULL
       AND (app.is_admin_of_group(p_group) OR gm.user_id = app.current_user_id())
  ), types AS (
    SELECT id, annual_days FROM shift_types
     WHERE group_id = p_group AND kind = 'absence' AND annual_days IS NOT NULL AND archived_at IS NULL
  )
  SELECT p.user_id, t.id,
         coalesce(ma.days, t.annual_days)::int,
         ma.days IS NOT NULL,
         (SELECT count(*) FROM roster_assignments a CROSS JOIN g
           WHERE a.group_id = p_group AND a.user_id = p.user_id AND a.shift_type_id = t.id
             AND a.day BETWEEN g.y0 AND g.y1 AND (a.on_work_day OR NOT g.work_only))::int,
         (SELECT count(*) FROM shift_requests r CROSS JOIN g
            CROSS JOIN LATERAL generate_series(greatest(r.start_day, g.y0), least(r.end_day, g.y1), interval '1 day') AS d(day)
           WHERE r.group_id = p_group AND r.user_id = p.user_id AND r.shift_type_id = t.id AND r.status = 'pending'
             AND (NOT g.work_only OR app.had_shift(p_group, p.user_id, d.day::date)))::int
    FROM people p CROSS JOIN types t
    LEFT JOIN member_allowances ma
      ON ma.group_id = p_group AND ma.user_id = p.user_id AND ma.shift_type_id = t.id AND ma.year = p_year
$$;

-- Cuántos días descontaría una solicitud (R4), para avisar si supera el saldo.
CREATE FUNCTION app.request_days(p_group uuid, p_user uuid, p_from date, p_to date) RETURNS int
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$
  SELECT count(*)::int FROM generate_series(p_from, p_to, interval '1 day') AS d(day)
   WHERE (SELECT balance_counts FROM groups WHERE id = p_group) = 'calendar_days'
      OR app.had_shift(p_group, p_user, d.day::date)
$$;

REVOKE ALL ON FUNCTION app.had_shift(uuid, uuid, date), app.group_balances(uuid, int), app.request_days(uuid, uuid, date, date),
  app.resolve_shift_request(uuid, boolean, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.had_shift(uuid, uuid, date), app.group_balances(uuid, int), app.request_days(uuid, uuid, date, date),
  app.resolve_shift_request(uuid, boolean, text) TO turnos_app;
