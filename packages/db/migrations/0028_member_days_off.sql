-- Histórico de una persona (2026-12-12): sus ausencias de un periodo, para
-- contar las noches, las noches de fin de semana y los fines de semana que ha
-- librado, y los días de cada permiso. Lo ve la propia persona y quien
-- administra el grupo; nadie más.

CREATE FUNCTION app.member_days_off(p_group uuid, p_user uuid, p_from date, p_to date)
RETURNS TABLE (day date, shift_type_id uuid, on_night boolean, counts boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$
BEGIN
  IF NOT (app.is_admin_of_group(p_group)
          OR (p_user = app.current_user_id() AND EXISTS (
                SELECT 1 FROM group_memberships m WHERE m.group_id = p_group AND m.user_id = p_user AND m.left_at IS NULL))) THEN
    RAISE EXCEPTION 'Persona no encontrada' USING ERRCODE = 'no_data_found', HINT = 'public';
  END IF;
  RETURN QUERY
  SELECT a.day, a.shift_type_id, a.on_night, app.counts_for_limit(t)
    FROM roster_assignments a JOIN shift_types t ON t.id = a.shift_type_id
   WHERE a.group_id = p_group AND a.user_id = p_user AND t.kind = 'absence'
     AND a.day BETWEEN p_from AND p_to;
END
$$;

REVOKE ALL ON FUNCTION app.member_days_off(uuid, uuid, date, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.member_days_off(uuid, uuid, date, date) TO turnos_app;
