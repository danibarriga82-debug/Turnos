-- Normas de reparto (R8, R9): cuando un día hay más solicitudes que plazas,
-- la app propone a quién le toca.
--
--  - Turnos de noche: el administrador marca qué turnos son de noche
--    («Noche» lo es al principio). Al poner una ausencia se anota si ese día
--    la persona tenía noche (on_night), igual que on_work_day (R4), para
--    saber después qué tipo de día libró.
--  - Orden de los permisos: lo pone el administrador (allocation_order). Las
--    vacaciones siempre van delante, sea cual sea su orden.
--  - Antigüedad: una fecha por persona y grupo; sin ella, la de entrada.
--  - Cada grupo activa las normas y elige el criterio (allocation_rule).

ALTER TABLE shift_types
  ADD COLUMN is_night boolean NOT NULL DEFAULT false,
  ADD COLUMN allocation_order smallint,
  ADD CONSTRAINT shift_types_night_is_shift CHECK (kind = 'shift' OR NOT is_night);
UPDATE shift_types SET is_night = true WHERE kind = 'shift' AND lower(btrim(name)) = 'noche';

CREATE OR REPLACE FUNCTION app.add_default_shift_types(p_group uuid, p_org uuid) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$
  INSERT INTO shift_types (organization_id, group_id, kind, name, color, is_health, system_key, sort_order, is_night)
  VALUES
    (p_org, p_group, 'shift',   'Mañana',          '#f9a825', false, NULL,         10, false),
    (p_org, p_group, 'shift',   'Tarde',           '#1e88e5', false, NULL,         20, false),
    (p_org, p_group, 'shift',   'Noche',           '#5e35b1', false, NULL,         30, true),
    (p_org, p_group, 'absence', 'Libre',           '#9e9e9e', false, 'free',       10, false),
    (p_org, p_group, 'absence', 'Saliente',        '#546e7a', false, 'post_night', 15, false),
    (p_org, p_group, 'absence', 'Vacaciones',      '#43a047', false, 'vacation',   20, false),
    (p_org, p_group, 'absence', 'Asuntos propios', '#00897b', false, 'personal',   30, false),
    (p_org, p_group, 'absence', 'Baja médica',     '#e53935', true,  'sick_leave', 40, false)
$$;

ALTER TABLE roster_assignments ADD COLUMN on_night boolean NOT NULL DEFAULT false;

ALTER TABLE group_memberships ADD COLUMN seniority_date date;

ALTER TABLE groups
  ADD COLUMN allocation_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN allocation_rule text NOT NULL DEFAULT 'days_off_then_seniority'
    CHECK (allocation_rule IN ('days_off', 'days_off_then_seniority', 'seniority_then_days_off', 'seniority'));
GRANT UPDATE (allocation_enabled, allocation_rule) ON groups TO turnos_app;

-- ¿Tenía la persona turno de noche ese día? Igual que app.had_shift (R4):
-- su propio turno de noche, una ausencia ya anotada como noche o, si no tiene
-- nada suyo y el cuadrante es compartido, un turno de noche del grupo.
CREATE FUNCTION app.had_night(p_group uuid, p_user uuid, p_day date) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$
  SELECT EXISTS (SELECT 1 FROM roster_assignments a JOIN shift_types t ON t.id = a.shift_type_id
                  WHERE a.group_id = p_group AND a.user_id = p_user AND a.day = p_day AND (t.is_night OR a.on_night))
      OR (NOT EXISTS (SELECT 1 FROM roster_assignments WHERE group_id = p_group AND user_id = p_user AND day = p_day)
          AND EXISTS (SELECT 1 FROM groups WHERE id = p_group AND roster_mode = 'shared')
          AND EXISTS (SELECT 1 FROM roster_assignments a JOIN shift_types t ON t.id = a.shift_type_id
                       WHERE a.group_id = p_group AND a.user_id IS NULL AND a.placeholder_id IS NULL
                         AND a.day = p_day AND t.is_night))
$$;

-- Al aprobar una solicitud se anota también si ese día tenía noche.
CREATE OR REPLACE FUNCTION app.resolve_shift_request(p_request uuid, p_approve boolean, p_note text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$
DECLARE
  uid   uuid := app.current_user_id();
  req   shift_requests%ROWTYPE;
  t     shift_types%ROWTYPE;
  both_allowed boolean;
  worked boolean;
  night  boolean;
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
      night := app.had_night(req.group_id, req.user_id, d);
      DELETE FROM roster_assignments
       WHERE group_id = req.group_id AND user_id = req.user_id AND day = d
         AND (kind = t.kind OR NOT both_allowed);
      INSERT INTO roster_assignments (organization_id, group_id, user_id, day, shift_type_id, origin, on_work_day, on_night)
      VALUES (req.organization_id, req.group_id, req.user_id, d, req.shift_type_id, 'request',
              worked AND t.kind = 'absence', night AND t.kind = 'absence');
    END LOOP;
  END IF;

  UPDATE shift_requests
     SET status = CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END,
         resolved_at = now(), resolved_by = uid, resolution_note = nullif(btrim(p_note), '')
   WHERE id = p_request;
END
$$;

-- Datos para el reparto de un día (R9), solo para quien aprueba: por cada
-- persona con una solicitud pendiente ese día, su antigüedad, si ese día
-- tenía noche, y los días que ha librado ese año (ausencias que cuentan para
-- el límite), cada uno con si era noche. Los fines de semana y festivos los
-- calcula la API, que conoce los festivos.
CREATE FUNCTION app.allocation_candidates(p_group uuid, p_day date)
RETURNS TABLE (request_id uuid, user_id uuid, user_name text, shift_type_id uuid, seniority date, night boolean, off_days date[], off_nights date[])
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$
BEGIN
  IF NOT app.can_approve_requests(p_group) THEN
    RAISE EXCEPTION 'Grupo no encontrado' USING ERRCODE = 'no_data_found', HINT = 'public';
  END IF;
  RETURN QUERY
  SELECT r.id, r.user_id, u.display_name, r.shift_type_id,
         coalesce(m.seniority_date, m.joined_at::date),
         app.had_night(p_group, r.user_id, p_day),
         coalesce(array_agg(DISTINCT o.day) FILTER (WHERE o.day IS NOT NULL), '{}'),
         coalesce(array_agg(DISTINCT o.day) FILTER (WHERE o.on_night), '{}')
    FROM shift_requests r
    JOIN users u ON u.id = r.user_id
    JOIN group_memberships m ON m.group_id = r.group_id AND m.user_id = r.user_id
    LEFT JOIN LATERAL (
      SELECT a.day, a.on_night FROM roster_assignments a JOIN shift_types t ON t.id = a.shift_type_id
       WHERE a.group_id = p_group AND a.user_id = r.user_id AND app.counts_for_limit(t) AND a.day <> p_day
         AND a.day BETWEEN date_trunc('year', p_day)::date AND (date_trunc('year', p_day) + interval '1 year - 1 day')::date
    ) o ON true
   WHERE r.group_id = p_group AND r.status = 'pending' AND p_day BETWEEN r.start_day AND r.end_day
   GROUP BY r.id, r.user_id, u.display_name, r.shift_type_id, m.seniority_date, m.joined_at;
END
$$;

REVOKE ALL ON FUNCTION app.had_night(uuid, uuid, date), app.allocation_candidates(uuid, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.had_night(uuid, uuid, date), app.allocation_candidates(uuid, date),
  app.resolve_shift_request(uuid, boolean, text) TO turnos_app;

GRANT INSERT (is_night), UPDATE (is_night, allocation_order) ON shift_types TO turnos_app;
GRANT INSERT (on_night) ON roster_assignments TO turnos_app;
