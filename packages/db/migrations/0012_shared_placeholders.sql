-- En «mismo turno para todos» (O2), los empleados ficticios también reciben el
-- turno del grupo, igual que los miembros reales: así el administrador ve a
-- cada uno con el ciclo mientras prepara el cuadrante (O1, O4). Lo que se le
-- pone a uno un día concreto manda sobre el turno del grupo ese día (O3).
--
-- Solo los ficticios en uso: uno retirado o sustituido conserva únicamente sus
-- días propios como historial.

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
  -- Ficticios en uso, en modo 'shared': el turno del grupo los días que no tienen nada propio.
  SELECT NULL, ph.id, p.day, p.shift_type_id, 'group'
    FROM roster_placeholders ph CROSS JOIN plan p CROSS JOIN g CROSS JOIN me
   WHERE me.admin AND g.roster_mode = 'shared' AND ph.group_id = p_group AND ph.archived_at IS NULL
     AND NOT EXISTS (SELECT 1 FROM roster_assignments o
                      WHERE o.group_id = p_group AND o.placeholder_id = ph.id AND o.day = p.day)
  UNION ALL
  SELECT NULL, NULL, p.day, p.shift_type_id, 'plan'
    FROM plan p CROSS JOIN me
   WHERE me.admin
$$;
REVOKE ALL ON FUNCTION app.group_roster(uuid, date, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.group_roster(uuid, date, date) TO turnos_app;
