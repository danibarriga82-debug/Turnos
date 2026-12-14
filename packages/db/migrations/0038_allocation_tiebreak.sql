-- Normas de reparto (R9b, 2026-12-14): si con lo activado siguen empatados,
-- el administrador elige cómo desempatar:
--   total : va antes quien menos días ha librado en total ese año;
--   reason: quien menos ha librado por el motivo que pide (los del mismo nivel
--           cuentan como uno; si empatan, se miran los niveles de debajo);
--   none  : nadie, decide el administrador.
-- Las vacaciones y las bajas no cuentan para desempatar.

ALTER TABLE groups ADD COLUMN allocation_tiebreak text NOT NULL DEFAULT 'total'
  CHECK (allocation_tiebreak IN ('total', 'reason', 'none'));
GRANT UPDATE (allocation_tiebreak) ON groups TO turnos_app;

DROP FUNCTION app.allocation_candidates(uuid, date);
-- taken_days y taken_types, emparejados: los permisos que ha librado ese año
-- (sin vacaciones ni bajas, ni el día disputado), para desempatar.
CREATE FUNCTION app.allocation_candidates(p_group uuid, p_day date)
RETURNS TABLE (request_id uuid, user_id uuid, user_name text, shift_type_id uuid, seniority date, night boolean,
               off_days date[], off_nights date[], taken_days date[], taken_types uuid[])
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
         coalesce(array_agg(DISTINCT o.day) FILTER (WHERE o.on_night), '{}'),
         coalesce(array_agg(o.day ORDER BY o.day, o.type_id) FILTER (WHERE o.permit), '{}'),
         coalesce(array_agg(o.type_id ORDER BY o.day, o.type_id) FILTER (WHERE o.permit), '{}')
    FROM shift_requests r
    JOIN users u ON u.id = r.user_id
    JOIN group_memberships m ON m.group_id = r.group_id AND m.user_id = r.user_id
    LEFT JOIN profiles p ON p.user_id = r.user_id
    LEFT JOIN LATERAL (
      SELECT a.day, a.on_night, t.id AS type_id, t.system_key IS DISTINCT FROM 'vacation' AS permit
        FROM roster_assignments a JOIN shift_types t ON t.id = a.shift_type_id
       WHERE a.group_id = p_group AND a.user_id = r.user_id AND app.counts_for_limit(t) AND a.day <> p_day
         AND a.day BETWEEN date_trunc('year', p_day)::date AND (date_trunc('year', p_day) + interval '1 year - 1 day')::date
    ) o ON true
   WHERE r.group_id = p_group AND r.status = 'pending' AND p_day BETWEEN r.start_day AND r.end_day
   GROUP BY r.id, r.user_id, u.display_name, r.shift_type_id, m.seniority_date, p.start_date, m.joined_at;
END
$$;
REVOKE ALL ON FUNCTION app.allocation_candidates(uuid, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.allocation_candidates(uuid, date) TO turnos_app;
