-- Avisos dentro de la app (decisión N1).
--
-- Se avisa a cada persona de:
--  - sus solicitudes de días libres aprobadas o rechazadas;
--  - los intercambios de turno: que se lo proponen, que se acepta, se aprueba,
--    se rechaza o se retira;
--  - los cambios en su cuadrante de hoy en adelante que hace otra persona.
--    Los cambios seguidos se juntan en un solo aviso mientras no lo lea, y no
--    se avisa de lo que ya cuenta el aviso de una solicitud o un intercambio.
--
-- Los avisos los crean disparadores, así salen se cambie lo que se cambie y
-- desde donde sea. Cada uno ve y marca como leídos solo los suyos.

CREATE TABLE notifications (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id  uuid NOT NULL,
  group_id         uuid NOT NULL,
  user_id          uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  kind             text NOT NULL CHECK (kind IN ('request', 'swap', 'roster')),
  title            text NOT NULL,
  body             text NOT NULL,
  -- Pantalla del grupo que abre: 'solicitudes', 'intercambios' o 'cuadrante'.
  link             text NOT NULL CHECK (link IN ('solicitudes', 'intercambios', 'cuadrante')),
  -- Para juntar los cambios de cuadrante: los días que han cambiado.
  days             date[],
  read_at          timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (group_id, organization_id) REFERENCES groups (id, organization_id) ON DELETE CASCADE
);
CREATE INDEX notifications_user_idx ON notifications (user_id, created_at DESC);

ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
CREATE POLICY notifications_select ON notifications FOR SELECT USING (user_id = app.current_user_id());
CREATE POLICY notifications_update ON notifications FOR UPDATE
  USING (user_id = app.current_user_id()) WITH CHECK (user_id = app.current_user_id());
GRANT SELECT ON notifications TO turnos_app;
GRANT UPDATE (read_at) ON notifications TO turnos_app;

-- Interna: crea un aviso. No se avisa a quien hace el cambio.
CREATE FUNCTION app.notify(p_group uuid, p_user uuid, p_kind text, p_link text, p_body text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$
  INSERT INTO notifications (organization_id, group_id, user_id, kind, title, body, link)
  SELECT g.organization_id, g.id, p_user, p_kind, g.name, p_body, p_link
    FROM groups g
   WHERE g.id = p_group AND p_user IS DISTINCT FROM app.current_user_id()
$$;

CREATE FUNCTION app.spanish_date(d date) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog
AS $$ SELECT to_char(d, 'DD/MM/YYYY') $$;

-- Solicitudes resueltas: a quien las pidió.
CREATE FUNCTION app.notify_request() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$
DECLARE
  what text := (SELECT name FROM shift_types WHERE id = NEW.shift_type_id);
  days text := CASE WHEN NEW.start_day = NEW.end_day THEN 'el ' || app.spanish_date(NEW.start_day)
                    ELSE 'del ' || app.spanish_date(NEW.start_day) || ' al ' || app.spanish_date(NEW.end_day) END;
BEGIN
  IF OLD.status = 'pending' AND NEW.status IN ('approved', 'rejected') THEN
    PERFORM app.notify(NEW.group_id, NEW.user_id, 'request', 'solicitudes',
      CASE NEW.status WHEN 'approved' THEN 'Te han aprobado ' ELSE 'Te han rechazado ' END
      || coalesce(what, 'la solicitud') || ' ' || days
      || coalesce(': «' || NEW.resolution_note || '»', '') || '.');
  END IF;
  RETURN NULL;
END
$$;
CREATE TRIGGER shift_requests_notify AFTER UPDATE OF status ON shift_requests
  FOR EACH ROW EXECUTE FUNCTION app.notify_request();

-- Intercambios: a quien le toca saberlo en cada paso.
CREATE FUNCTION app.notify_swap() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$
DECLARE
  requester text := (SELECT display_name FROM users WHERE id = NEW.requester_id);
  partner   text := (SELECT display_name FROM users WHERE id = NEW.partner_id);
  days text := CASE WHEN NEW.day_a = NEW.day_b THEN 'del ' || app.spanish_date(NEW.day_a)
                    ELSE 'del ' || app.spanish_date(NEW.day_a) || ' por el ' || app.spanish_date(NEW.day_b) END;
  note text := coalesce(': «' || NEW.resolution_note || '»', '');
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM app.notify(NEW.group_id, NEW.partner_id, 'swap', 'intercambios',
      requester || ' te propone un intercambio de turno ' || days || '.');
    RETURN NULL;
  END IF;
  IF OLD.status = NEW.status THEN RETURN NULL; END IF;
  CASE NEW.status
    WHEN 'accepted' THEN
      PERFORM app.notify(NEW.group_id, NEW.requester_id, 'swap', 'intercambios',
        partner || ' ha aceptado tu intercambio ' || days || '. Falta que lo apruebe un administrador.');
    WHEN 'done' THEN
      IF NEW.resolved_by = NEW.partner_id THEN
        PERFORM app.notify(NEW.group_id, NEW.requester_id, 'swap', 'intercambios',
          partner || ' ha aceptado tu intercambio ' || days || '. Ya está en el cuadrante.');
      ELSE
        PERFORM app.notify(NEW.group_id, NEW.requester_id, 'swap', 'intercambios',
          'Han aprobado tu intercambio con ' || partner || ' ' || days || note || '. Ya está en el cuadrante.');
        PERFORM app.notify(NEW.group_id, NEW.partner_id, 'swap', 'intercambios',
          'Han aprobado tu intercambio con ' || requester || ' ' || days || note || '. Ya está en el cuadrante.');
      END IF;
    WHEN 'declined' THEN
      PERFORM app.notify(NEW.group_id, NEW.requester_id, 'swap', 'intercambios',
        partner || ' no ha aceptado tu intercambio ' || days || '.');
    WHEN 'rejected' THEN
      PERFORM app.notify(NEW.group_id, NEW.requester_id, 'swap', 'intercambios',
        'Han rechazado tu intercambio con ' || partner || ' ' || days || note || '.');
      PERFORM app.notify(NEW.group_id, NEW.partner_id, 'swap', 'intercambios',
        'Han rechazado tu intercambio con ' || requester || ' ' || days || note || '.');
    WHEN 'cancelled' THEN
      PERFORM app.notify(NEW.group_id, NEW.partner_id, 'swap', 'intercambios',
        requester || ' ha retirado el intercambio ' || days || ' que te propuso.');
    ELSE NULL;
  END CASE;
  RETURN NULL;
END
$$;
CREATE TRIGGER shift_swaps_notify AFTER INSERT OR UPDATE OF status ON shift_swaps
  FOR EACH ROW EXECUTE FUNCTION app.notify_swap();

-- Interna: ha cambiado un día del cuadrante (de una persona, o del grupo en
-- 'shared'). Se añade al aviso sin leer de cada afectado, o se crea uno.
CREATE FUNCTION app.roster_day_changed(p_group uuid, p_user uuid, p_placeholder uuid, p_day date) RETURNS void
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

-- Se mira al terminar la transacción: así se sabe si el cambio venía de una
-- solicitud o un intercambio, y si el grupo sigue existiendo.
CREATE FUNCTION app.notify_roster() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    PERFORM app.roster_day_changed(OLD.group_id, OLD.user_id, OLD.placeholder_id, OLD.day);
  END IF;
  IF TG_OP <> 'DELETE' AND (TG_OP = 'INSERT' OR NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.day <> OLD.day
                            OR NEW.placeholder_id IS DISTINCT FROM OLD.placeholder_id) THEN
    PERFORM app.roster_day_changed(NEW.group_id, NEW.user_id, NEW.placeholder_id, NEW.day);
  END IF;
  RETURN NULL;
END
$$;
CREATE CONSTRAINT TRIGGER roster_assignments_notify AFTER INSERT OR UPDATE OR DELETE ON roster_assignments
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.notify_roster();

REVOKE ALL ON FUNCTION app.notify(uuid, uuid, text, text, text), app.roster_day_changed(uuid, uuid, uuid, date),
  app.notify_request(), app.notify_swap(), app.notify_roster() FROM PUBLIC;
