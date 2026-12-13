-- Histórico de los empleados ficticios (2026-12-12): quien administra ve
-- también el de cada ficticio, con la misma cuenta que el de las personas.
--
--  - Al ponerle una ausencia a un ficticio se anota, como con las personas,
--    si ese día tenía noche (on_night): suya o, en «mismo turno para todos»,
--    la del grupo.
--  - Las ausencias que ya tenían los ficticios en un cuadrante compartido se
--    marcan como noche si ese día el grupo tenía turno de noche.

CREATE FUNCTION app.placeholder_had_night(p_group uuid, p_placeholder uuid, p_day date) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$
  SELECT EXISTS (SELECT 1 FROM roster_assignments a JOIN shift_types t ON t.id = a.shift_type_id
                  WHERE a.group_id = p_group AND a.placeholder_id = p_placeholder AND a.day = p_day AND (t.is_night OR a.on_night))
      OR (NOT EXISTS (SELECT 1 FROM roster_assignments WHERE group_id = p_group AND placeholder_id = p_placeholder AND day = p_day)
          AND EXISTS (SELECT 1 FROM groups WHERE id = p_group AND roster_mode = 'shared')
          AND EXISTS (SELECT 1 FROM roster_assignments a JOIN shift_types t ON t.id = a.shift_type_id
                       WHERE a.group_id = p_group AND a.user_id IS NULL AND a.placeholder_id IS NULL
                         AND a.day = p_day AND t.is_night))
$$;

CREATE FUNCTION app.placeholder_days_off(p_group uuid, p_placeholder uuid, p_from date, p_to date)
RETURNS TABLE (day date, shift_type_id uuid, on_night boolean, counts boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$
BEGIN
  IF NOT app.is_admin_of_group(p_group)
     OR NOT EXISTS (SELECT 1 FROM roster_placeholders p WHERE p.id = p_placeholder AND p.group_id = p_group) THEN
    RAISE EXCEPTION 'Empleado no encontrado' USING ERRCODE = 'no_data_found', HINT = 'public';
  END IF;
  RETURN QUERY
  SELECT a.day, a.shift_type_id, a.on_night, app.counts_for_limit(t)
    FROM roster_assignments a JOIN shift_types t ON t.id = a.shift_type_id
   WHERE a.group_id = p_group AND a.placeholder_id = p_placeholder AND t.kind = 'absence'
     AND a.day BETWEEN p_from AND p_to;
END
$$;

UPDATE roster_assignments a SET on_night = true
  FROM shift_types t, groups g
 WHERE t.id = a.shift_type_id AND t.kind = 'absence' AND g.id = a.group_id AND g.roster_mode = 'shared'
   AND a.placeholder_id IS NOT NULL AND NOT a.on_night
   AND EXISTS (SELECT 1 FROM roster_assignments p JOIN shift_types pt ON pt.id = p.shift_type_id
                WHERE p.group_id = a.group_id AND p.user_id IS NULL AND p.placeholder_id IS NULL
                  AND p.day = a.day AND pt.is_night);

REVOKE ALL ON FUNCTION app.placeholder_had_night(uuid, uuid, date), app.placeholder_days_off(uuid, uuid, date, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.placeholder_had_night(uuid, uuid, date), app.placeholder_days_off(uuid, uuid, date, date) TO turnos_app;
