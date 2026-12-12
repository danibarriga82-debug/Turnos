-- Organizador y trabajador, o solo organizador (decisión A10).
--
--  - Quien administra un grupo, por norma general, también trabaja en él:
--    tiene su propio cuadrante, pide días y hace intercambios. Al crear un
--    grupo, quien lo crea entra en él como administrador que trabaja.
--  - Si solo organiza los turnos, lo indica con un interruptor y deja de
--    aparecer en el cuadrante, en los saldos, en el reparto y en los
--    intercambios; sigue administrando el grupo. Sus días anteriores se quedan.
--  - El administrador de la organización que no estaba en el grupo puede
--    activarlo para entrar como administrador que trabaja.
--  - Los trabajadores siempre trabajan: el interruptor es solo para quien
--    administra.

ALTER TABLE group_memberships ADD COLUMN works boolean NOT NULL DEFAULT true;

CREATE FUNCTION app.set_i_work(p_group uuid, p_works boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$
DECLARE
  uid uuid := app.current_user_id();
  org uuid;
BEGIN
  SELECT organization_id INTO org FROM groups WHERE id = p_group;
  IF org IS NULL OR uid IS NULL OR NOT app.is_admin_of_group(p_group) THEN
    RAISE EXCEPTION 'Solo quien administra el grupo elige si también trabaja en él'
      USING ERRCODE = 'insufficient_privilege', HINT = 'public';
  END IF;
  IF EXISTS (SELECT 1 FROM group_memberships WHERE group_id = p_group AND user_id = uid AND left_at IS NULL) THEN
    UPDATE group_memberships SET works = p_works WHERE group_id = p_group AND user_id = uid;
  ELSIF p_works THEN
    -- Administrador de la organización que no estaba en el grupo: entra como administrador.
    INSERT INTO group_memberships (group_id, organization_id, user_id, role, works)
    VALUES (p_group, org, uid, 'admin', true)
    ON CONFLICT (group_id, user_id) DO UPDATE
       SET left_at = NULL, role = 'admin', works = true, access_mode = 'requests', can_invite = false;
  END IF;
END
$$;
REVOKE ALL ON FUNCTION app.set_i_work(uuid, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.set_i_work(uuid, boolean) TO turnos_app;

-- Quien solo organiza no pide días ni hace intercambios.
CREATE FUNCTION app.check_works() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM group_memberships m
              WHERE m.group_id = NEW.group_id AND NOT m.works
                AND m.user_id IN (CASE TG_TABLE_NAME WHEN 'shift_requests' THEN (to_jsonb(NEW) ->> 'user_id')::uuid
                                                     ELSE (to_jsonb(NEW) ->> 'requester_id')::uuid END,
                                  (to_jsonb(NEW) ->> 'partner_id')::uuid)) THEN
    RAISE EXCEPTION 'Quien solo organiza el grupo no tiene cuadrante propio'
      USING ERRCODE = 'object_not_in_prerequisite_state', HINT = 'public';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER shift_requests_works BEFORE INSERT ON shift_requests
  FOR EACH ROW EXECUTE FUNCTION app.check_works();
CREATE TRIGGER shift_swaps_works BEFORE INSERT ON shift_swaps
  FOR EACH ROW EXECUTE FUNCTION app.check_works();

-- El turno del grupo («mismo turno para todos») solo se aplica a quien trabaja.
CREATE OR REPLACE FUNCTION app.group_roster(p_group uuid, p_from date, p_to date)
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
     WHERE g.roster_mode = 'shared' AND gm.group_id = p_group AND gm.left_at IS NULL AND gm.works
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

-- Los avisos de cambios del turno del grupo, tampoco a quien solo organiza.
CREATE OR REPLACE FUNCTION app.roster_day_changed(p_group uuid, p_user uuid, p_placeholder uuid, p_day date) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$
DECLARE
  who uuid;
  n   notifications%ROWTYPE;
  all_days date[];
  me  uuid := app.current_user_id();
  -- Lo escrito en esta misma transacción.
  now_xid xid := pg_current_xact_id()::xid;
BEGIN
  IF p_day < current_date OR p_placeholder IS NOT NULL OR NOT EXISTS (SELECT 1 FROM groups WHERE id = p_group) THEN
    RETURN;
  END IF;
  FOR who IN
    SELECT m.user_id FROM group_memberships m
     WHERE m.group_id = p_group AND m.left_at IS NULL AND m.user_id IS DISTINCT FROM me
       AND (m.works OR m.user_id = p_user)
       AND (m.user_id = p_user
            OR (p_user IS NULL AND (SELECT roster_mode FROM groups WHERE id = p_group) = 'shared'
                AND NOT EXISTS (SELECT 1 FROM roster_assignments o
                                 WHERE o.group_id = p_group AND o.user_id = m.user_id AND o.day = p_day)))
  LOOP
    -- Ya lo cuenta el aviso de la solicitud aprobada o del intercambio hecho.
    CONTINUE WHEN EXISTS (SELECT 1 FROM shift_requests r
                           WHERE r.xmin = now_xid AND r.group_id = p_group AND r.user_id = who
                             AND r.status = 'approved' AND p_day BETWEEN r.start_day AND r.end_day);
    CONTINUE WHEN EXISTS (SELECT 1 FROM shift_swaps s
                           WHERE s.xmin = now_xid AND s.group_id = p_group AND s.status = 'done'
                             AND who IN (s.requester_id, s.partner_id) AND p_day IN (s.day_a, s.day_b));
    SELECT * INTO n FROM notifications
     WHERE user_id = who AND group_id = p_group AND kind = 'roster' AND read_at IS NULL
     ORDER BY created_at DESC LIMIT 1 FOR UPDATE;
    all_days := ARRAY(SELECT DISTINCT d FROM unnest(coalesce(n.days, '{}') || p_day) d ORDER BY d);
    IF n.id IS NULL THEN
      INSERT INTO notifications (organization_id, group_id, user_id, kind, title, body, link, days)
      SELECT organization_id, id, who, 'roster', name, '', 'cuadrante', all_days FROM groups WHERE id = p_group
      RETURNING * INTO n;
    END IF;
    UPDATE notifications
       SET days = all_days, created_at = now(),
           body = CASE WHEN cardinality(all_days) = 1
                       THEN 'Han cambiado tus turnos del ' || app.spanish_date(all_days[1]) || '.'
                       ELSE 'Han cambiado tus turnos de ' || cardinality(all_days) || ' días, entre el '
                            || app.spanish_date(all_days[1]) || ' y el ' || app.spanish_date(all_days[cardinality(all_days)]) || '.'
                  END
     WHERE id = n.id;
  END LOOP;
END
$$;
