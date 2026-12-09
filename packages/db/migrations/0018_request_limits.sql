-- Solicitudes: solo días libres, límite diario y quién ha pedido (R5, R6, R7).
--
--  - R5: solo se piden ausencias. Ningún turno queda como «se puede pedir».
--  - R6: límite de personas que pueden librar el mismo día (sin valor, sin
--    límite). Cuentan las ausencias ya puestas en el cuadrante y las
--    solicitudes pendientes, salvo las de salud y los días de descanso
--    (Libre y Saliente), que no son permisos. El límite no bloquea: avisa.
--  - R7: el administrador elige si los miembros ven quién ha pedido días.

UPDATE shift_types SET requestable = false WHERE kind = 'shift' AND requestable;
ALTER TABLE shift_types ADD CONSTRAINT shift_types_only_absences_requestable CHECK (kind = 'absence' OR NOT requestable);

ALTER TABLE groups
  ADD COLUMN daily_off_limit             smallint CHECK (daily_off_limit BETWEEN 1 AND 999),
  ADD COLUMN requests_visible_to_members boolean NOT NULL DEFAULT false;
GRANT UPDATE (daily_off_limit, requests_visible_to_members) ON groups TO turnos_app;

-- ¿Cuenta esta ausencia para el límite diario? Los permisos sí; las de salud
-- y los días de descanso, no.
CREATE FUNCTION app.counts_for_limit(t shift_types) RETURNS boolean
LANGUAGE sql IMMUTABLE
AS $$
  SELECT t.kind = 'absence' AND NOT t.is_health AND t.system_key IS DISTINCT FROM 'free'
     AND t.system_key IS DISTINCT FROM 'post_night'
$$;

-- R5: pedir un turno ya no se permite.
CREATE OR REPLACE FUNCTION app.create_shift_request(p_group uuid, p_type uuid, p_start date, p_end date, p_note text)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$
DECLARE
  uid  uuid := app.current_user_id();
  t    shift_types%ROWTYPE;
  org  uuid;
  new_id uuid;
BEGIN
  SELECT organization_id INTO org FROM group_memberships
   WHERE group_id = p_group AND user_id = uid AND left_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Grupo no encontrado' USING ERRCODE = 'no_data_found', HINT = 'public';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM group_memberships
                  WHERE group_id = p_group AND user_id = uid AND left_at IS NULL AND access_mode = 'requests') THEN
    RAISE EXCEPTION 'En este grupo solo puedes consultar el cuadrante: no puedes hacer solicitudes'
      USING ERRCODE = 'insufficient_privilege', HINT = 'public';
  END IF;
  SELECT * INTO t FROM shift_types WHERE id = p_type;
  IF NOT FOUND OR t.group_id <> p_group OR t.archived_at IS NOT NULL OR NOT t.requestable OR t.kind <> 'absence' THEN
    RAISE EXCEPTION 'Eso no se puede pedir en este grupo' USING ERRCODE = 'check_violation', HINT = 'public';
  END IF;
  IF p_end < p_start THEN
    RAISE EXCEPTION 'El último día no puede ser anterior al primero' USING ERRCODE = 'check_violation', HINT = 'public';
  END IF;
  IF p_end - p_start >= 366 THEN
    RAISE EXCEPTION 'Una solicitud puede abarcar como mucho un año' USING ERRCODE = 'check_violation', HINT = 'public';
  END IF;
  IF p_start < current_date THEN
    RAISE EXCEPTION 'No se pueden pedir días que ya han pasado' USING ERRCODE = 'check_violation', HINT = 'public';
  END IF;
  IF EXISTS (SELECT 1 FROM shift_requests
              WHERE group_id = p_group AND user_id = uid AND status = 'pending'
                AND start_day <= p_end AND end_day >= p_start) THEN
    RAISE EXCEPTION 'Ya tienes una solicitud pendiente para alguno de esos días'
      USING ERRCODE = 'object_not_in_prerequisite_state', HINT = 'public';
  END IF;

  INSERT INTO shift_requests (organization_id, group_id, user_id, shift_type_id, start_day, end_day, note)
  VALUES (org, p_group, uid, p_type, p_start, p_end, nullif(btrim(p_note), ''))
  RETURNING id INTO new_id;
  RETURN new_id;
END
$$;

-- Ocupación de cada día (R6), para quien aprueba: cuántas personas libran ya
-- (ausencias que cuentan, en el cuadrante) y cuántas más lo han pedido y
-- esperan respuesta. Una persona cuenta una vez por día.
CREATE FUNCTION app.day_off_load(p_group uuid, p_from date, p_to date)
RETURNS TABLE (day date, approved int, pending int)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$
BEGIN
  IF NOT app.can_approve_requests(p_group) THEN
    RAISE EXCEPTION 'Grupo no encontrado' USING ERRCODE = 'no_data_found', HINT = 'public';
  END IF;
  RETURN QUERY
  WITH days AS (
    SELECT d::date AS day FROM generate_series(p_from, p_to, interval '1 day') AS d
  ), off AS (
    SELECT DISTINCT a.day, a.user_id FROM roster_assignments a JOIN shift_types t ON t.id = a.shift_type_id
     WHERE a.group_id = p_group AND a.user_id IS NOT NULL AND a.day BETWEEN p_from AND p_to AND app.counts_for_limit(t)
  ), asked AS (
    SELECT DISTINCT d.day, r.user_id FROM shift_requests r JOIN days d ON d.day BETWEEN r.start_day AND r.end_day
     WHERE r.group_id = p_group AND r.status = 'pending'
  )
  SELECT d.day,
         (SELECT count(*) FROM off o WHERE o.day = d.day)::int,
         (SELECT count(*) FROM asked k WHERE k.day = d.day
             AND NOT EXISTS (SELECT 1 FROM off o WHERE o.day = k.day AND o.user_id = k.user_id))::int
    FROM days d;
END
$$;

-- Quién ha pedido días (R7): solicitudes pendientes o aprobadas que aún no
-- han terminado, de los demás miembros. Las ven quienes aprueban y, si el
-- administrador lo permite, los miembros. El motivo de las ausencias de salud
-- no se muestra a los compañeros.
CREATE FUNCTION app.group_requests_board(p_group uuid)
RETURNS TABLE (id uuid, user_id uuid, user_name text, shift_type_id uuid, start_day date, end_day date, status text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$
  WITH me AS (
    SELECT app.can_approve_requests(p_group) AS approver,
           EXISTS (SELECT 1 FROM group_memberships
                    WHERE group_id = p_group AND user_id = app.current_user_id() AND left_at IS NULL) AS member,
           (SELECT requests_visible_to_members FROM groups WHERE id = p_group) AS visible
  )
  SELECT r.id, r.user_id, u.display_name,
         CASE WHEN me.approver OR NOT t.is_health THEN r.shift_type_id END,
         r.start_day, r.end_day, r.status
    FROM shift_requests r
    JOIN users u ON u.id = r.user_id
    JOIN shift_types t ON t.id = r.shift_type_id
   CROSS JOIN me
   WHERE r.group_id = p_group AND r.status IN ('pending', 'approved') AND r.end_day >= current_date
     AND r.user_id <> app.current_user_id()
     AND (me.approver OR (me.member AND me.visible))
   ORDER BY r.start_day, u.display_name
$$;

REVOKE ALL ON FUNCTION app.counts_for_limit(shift_types), app.create_shift_request(uuid, uuid, date, date, text),
  app.day_off_load(uuid, date, date), app.group_requests_board(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.counts_for_limit(shift_types), app.create_shift_request(uuid, uuid, date, date, text),
  app.day_off_load(uuid, date, date), app.group_requests_board(uuid) TO turnos_app;
