-- Intercambio de turnos entre compañeros (decisiones R1 y R10).
--
--  - El administrador activa los intercambios en su grupo y elige si, cuando
--    el compañero acepta, hace falta además su visto bueno.
--  - Una persona propone a un compañero concreto: «te doy mi turno del día A
--    por el tuyo del día B». Si A y B son el mismo día, se cambia un turno por
--    otro; si no, un día por otro.
--  - Al hacerse, cada uno de esos días las dos personas se intercambian lo
--    que tenían en el cuadrante (origen 'swap').
--  - Se guarda qué turno tenía cada uno al proponerlo. Si el cuadrante cambia
--    antes de hacerse, el intercambio ya no vale.
--  - No se cambian días con vacaciones, bajas u otros permisos. Que el
--    compañero tenga uno solo se le dice a él, al aceptar: quien propone ve
--    ese día como «Libre» (F1).

ALTER TABLE groups
  ADD COLUMN swaps_enabled        boolean NOT NULL DEFAULT false,
  ADD COLUMN swaps_need_approval  boolean NOT NULL DEFAULT true;
GRANT UPDATE (swaps_enabled, swaps_need_approval) ON groups TO turnos_app;

ALTER TABLE roster_assignments DROP CONSTRAINT roster_assignments_origin_check;
ALTER TABLE roster_assignments ADD CONSTRAINT roster_assignments_origin_check
  CHECK (origin IN ('manual', 'generated', 'request', 'swap'));

CREATE TABLE shift_swaps (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id  uuid NOT NULL,
  group_id         uuid NOT NULL,
  requester_id     uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  partner_id       uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  -- Día del turno que da quien propone y día del turno que da el compañero.
  day_a            date NOT NULL,
  day_b            date NOT NULL,
  -- Turno que tenía cada uno cada día al proponerlo (null, ninguno).
  requester_a      uuid REFERENCES shift_types (id),
  partner_a        uuid REFERENCES shift_types (id),
  requester_b      uuid REFERENCES shift_types (id),
  partner_b        uuid REFERENCES shift_types (id),
  note             text CHECK (char_length(note) BETWEEN 1 AND 200),
  -- proposed: espera al compañero; accepted: espera al administrador.
  status           text NOT NULL DEFAULT 'proposed'
                   CHECK (status IN ('proposed', 'accepted', 'done', 'declined', 'rejected', 'cancelled')),
  resolved_by      uuid REFERENCES users (id) ON DELETE SET NULL,
  resolved_at      timestamptz,
  resolution_note  text CHECK (char_length(resolution_note) BETWEEN 1 AND 200),
  created_at       timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (group_id, organization_id) REFERENCES groups (id, organization_id) ON DELETE CASCADE,
  CHECK (requester_id <> partner_id)
);
CREATE INDEX shift_swaps_group_idx ON shift_swaps (group_id, status, created_at DESC);
CREATE INDEX shift_swaps_requester_idx ON shift_swaps (requester_id);
CREATE INDEX shift_swaps_partner_idx ON shift_swaps (partner_id);

CREATE TRIGGER shift_swaps_fixed_org BEFORE UPDATE ON shift_swaps
  FOR EACH ROW EXECUTE FUNCTION app.forbid_org_change();
CREATE TRIGGER shift_swaps_audit AFTER INSERT OR UPDATE OR DELETE ON shift_swaps
  FOR EACH ROW EXECUTE FUNCTION app.audit_row('id');

ALTER TABLE shift_swaps ENABLE ROW LEVEL SECURITY;
CREATE POLICY shift_swaps_select ON shift_swaps FOR SELECT
  USING (app.current_user_id() IN (requester_id, partner_id) OR app.can_approve_requests(group_id));
GRANT SELECT ON shift_swaps TO turnos_app;

-- Lo que tiene una persona un día: lo suyo o, en modo 'shared' y sin nada
-- propio, el turno del grupo.
CREATE FUNCTION app.person_day(p_group uuid, p_user uuid, p_day date) RETURNS SETOF shift_types
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$
  SELECT t.* FROM roster_assignments a JOIN shift_types t ON t.id = a.shift_type_id
   WHERE a.group_id = p_group AND a.day = p_day AND (
     a.user_id = p_user
     OR (a.user_id IS NULL AND a.placeholder_id IS NULL
         AND (SELECT roster_mode FROM groups WHERE id = p_group) = 'shared'
         AND NOT EXISTS (SELECT 1 FROM roster_assignments o
                          WHERE o.group_id = p_group AND o.user_id = p_user AND o.day = p_day)))
$$;

CREATE FUNCTION app.person_shift(p_group uuid, p_user uuid, p_day date) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$ SELECT id FROM app.person_day(p_group, p_user, p_day) WHERE kind = 'shift' $$;

-- ¿Tiene la persona ese día un permiso (vacaciones, baja...)? Libre y Saliente no lo son.
CREATE FUNCTION app.has_leave(p_group uuid, p_user uuid, p_day date) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$
  SELECT EXISTS (SELECT 1 FROM app.person_day(p_group, p_user, p_day)
                  WHERE kind = 'absence' AND coalesce(system_key, '') NOT IN ('free', 'post_night'))
$$;

-- ¿Puede la persona intercambiar turnos en el grupo?
CREATE FUNCTION app.can_swap(p_group uuid, p_user uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$
  SELECT EXISTS (SELECT 1 FROM group_memberships
                  WHERE group_id = p_group AND user_id = p_user AND left_at IS NULL AND access_mode = 'requests')
$$;

-- Proponer un intercambio a un compañero.
CREATE FUNCTION app.propose_swap(p_group uuid, p_partner uuid, p_day_a date, p_day_b date, p_note text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$
DECLARE
  uid uuid := app.current_user_id();
  g   groups%ROWTYPE;
  ra  uuid; pa uuid; rb uuid; pb uuid;
  new_id uuid;
BEGIN
  IF uid IS NULL OR NOT EXISTS (SELECT 1 FROM group_memberships
                                 WHERE group_id = p_group AND user_id = uid AND left_at IS NULL) THEN
    RAISE EXCEPTION 'Grupo no encontrado' USING ERRCODE = 'no_data_found', HINT = 'public';
  END IF;
  SELECT * INTO g FROM groups WHERE id = p_group;
  IF NOT g.swaps_enabled THEN
    RAISE EXCEPTION 'En este grupo no se pueden intercambiar turnos'
      USING ERRCODE = 'object_not_in_prerequisite_state', HINT = 'public';
  END IF;
  IF NOT g.collective_roster_visible THEN
    RAISE EXCEPTION 'No se pueden proponer intercambios porque el cuadrante del grupo está oculto'
      USING ERRCODE = 'object_not_in_prerequisite_state', HINT = 'public';
  END IF;
  IF NOT app.can_swap(p_group, uid) THEN
    RAISE EXCEPTION 'En este grupo solo puedes consultar el cuadrante: no puedes proponer intercambios'
      USING ERRCODE = 'insufficient_privilege', HINT = 'public';
  END IF;
  IF p_partner = uid OR NOT app.can_swap(p_group, p_partner) THEN
    RAISE EXCEPTION 'Con esa persona no se pueden intercambiar turnos' USING ERRCODE = 'check_violation', HINT = 'public';
  END IF;
  IF least(p_day_a, p_day_b) < current_date THEN
    RAISE EXCEPTION 'No se pueden cambiar días que ya han pasado' USING ERRCODE = 'check_violation', HINT = 'public';
  END IF;

  ra := app.person_shift(p_group, uid, p_day_a);
  pa := app.person_shift(p_group, p_partner, p_day_a);
  rb := app.person_shift(p_group, uid, p_day_b);
  pb := app.person_shift(p_group, p_partner, p_day_b);
  IF ra IS NULL THEN
    RAISE EXCEPTION 'Ese día no tienes ningún turno que dar' USING ERRCODE = 'check_violation', HINT = 'public';
  END IF;
  IF pb IS NULL THEN
    RAISE EXCEPTION 'Ese día tu compañero no tiene ningún turno' USING ERRCODE = 'check_violation', HINT = 'public';
  END IF;
  IF ra IS NOT DISTINCT FROM pa AND rb IS NOT DISTINCT FROM pb THEN
    RAISE EXCEPTION 'Los dos tenéis lo mismo: el intercambio no cambiaría nada' USING ERRCODE = 'check_violation', HINT = 'public';
  END IF;
  IF app.has_leave(p_group, uid, p_day_a) OR app.has_leave(p_group, uid, p_day_b) THEN
    RAISE EXCEPTION 'Uno de esos días tienes vacaciones u otro permiso: no se puede cambiar'
      USING ERRCODE = 'check_violation', HINT = 'public';
  END IF;
  IF EXISTS (SELECT 1 FROM shift_swaps
              WHERE group_id = p_group AND requester_id = uid AND status IN ('proposed', 'accepted')
                AND partner_id = p_partner AND day_a = p_day_a AND day_b = p_day_b) THEN
    RAISE EXCEPTION 'Ya le has propuesto ese intercambio' USING ERRCODE = 'object_not_in_prerequisite_state', HINT = 'public';
  END IF;

  INSERT INTO shift_swaps (organization_id, group_id, requester_id, partner_id, day_a, day_b,
                           requester_a, partner_a, requester_b, partner_b, note)
  VALUES (g.organization_id, p_group, uid, p_partner, p_day_a, p_day_b, ra, pa, rb, pb, nullif(btrim(p_note), ''))
  RETURNING id INTO new_id;
  RETURN new_id;
END
$$;

-- Interna: comprueba que el intercambio sigue valiendo. Lanza el motivo si no.
CREATE FUNCTION app.check_swap(s shift_swaps) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$
BEGIN
  IF NOT (SELECT swaps_enabled FROM groups WHERE id = s.group_id) THEN
    RAISE EXCEPTION 'En este grupo ya no se pueden intercambiar turnos'
      USING ERRCODE = 'object_not_in_prerequisite_state', HINT = 'public';
  END IF;
  IF NOT app.can_swap(s.group_id, s.requester_id) OR NOT app.can_swap(s.group_id, s.partner_id) THEN
    RAISE EXCEPTION 'Una de las dos personas ya no puede intercambiar turnos en el grupo'
      USING ERRCODE = 'object_not_in_prerequisite_state', HINT = 'public';
  END IF;
  IF least(s.day_a, s.day_b) < current_date THEN
    RAISE EXCEPTION 'Alguno de esos días ya ha pasado' USING ERRCODE = 'object_not_in_prerequisite_state', HINT = 'public';
  END IF;
  IF app.person_shift(s.group_id, s.requester_id, s.day_a) IS DISTINCT FROM s.requester_a
     OR app.person_shift(s.group_id, s.partner_id, s.day_a) IS DISTINCT FROM s.partner_a
     OR app.person_shift(s.group_id, s.requester_id, s.day_b) IS DISTINCT FROM s.requester_b
     OR app.person_shift(s.group_id, s.partner_id, s.day_b) IS DISTINCT FROM s.partner_b THEN
    RAISE EXCEPTION 'El cuadrante ha cambiado desde que se propuso: hay que proponerlo de nuevo'
      USING ERRCODE = 'object_not_in_prerequisite_state', HINT = 'public';
  END IF;
  IF app.has_leave(s.group_id, s.requester_id, s.day_a) OR app.has_leave(s.group_id, s.requester_id, s.day_b)
     OR app.has_leave(s.group_id, s.partner_id, s.day_a) OR app.has_leave(s.group_id, s.partner_id, s.day_b) THEN
    -- A cada uno se le dice lo suyo; del otro no se cuenta nada (F1).
    IF app.current_user_id() = s.partner_id
       AND (app.has_leave(s.group_id, s.partner_id, s.day_a) OR app.has_leave(s.group_id, s.partner_id, s.day_b)) THEN
      RAISE EXCEPTION 'Uno de esos días tienes vacaciones u otro permiso: no se puede cambiar'
        USING ERRCODE = 'object_not_in_prerequisite_state', HINT = 'public';
    END IF;
    RAISE EXCEPTION 'Uno de esos días ya no se puede cambiar' USING ERRCODE = 'object_not_in_prerequisite_state', HINT = 'public';
  END IF;
END
$$;

-- Interna: hace el intercambio en el cuadrante.
CREATE FUNCTION app.apply_swap(s shift_swaps) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$
DECLARE
  d date;
  from_requester uuid[];
  from_partner   uuid[];
BEGIN
  -- Dos intercambios del mismo grupo no se hacen a la vez.
  PERFORM 1 FROM groups WHERE id = s.group_id FOR UPDATE;
  PERFORM app.check_swap(s);
  FOR d IN SELECT DISTINCT unnest(ARRAY[s.day_a, s.day_b]) LOOP
    from_requester := ARRAY(SELECT id FROM app.person_day(s.group_id, s.requester_id, d));
    from_partner   := ARRAY(SELECT id FROM app.person_day(s.group_id, s.partner_id, d));
    DELETE FROM roster_assignments WHERE group_id = s.group_id AND day = d AND user_id IN (s.requester_id, s.partner_id);
    INSERT INTO roster_assignments (organization_id, group_id, user_id, day, shift_type_id, origin)
    SELECT s.organization_id, s.group_id, s.requester_id, d, t, 'swap' FROM unnest(from_partner) t
    UNION ALL
    SELECT s.organization_id, s.group_id, s.partner_id, d, t, 'swap' FROM unnest(from_requester) t;
  END LOOP;
END
$$;

-- El compañero acepta o no. Si el grupo no pide visto bueno, se hace ya.
CREATE FUNCTION app.respond_swap(p_swap uuid, p_accept boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$
DECLARE
  s shift_swaps%ROWTYPE;
  needs boolean;
BEGIN
  SELECT * INTO s FROM shift_swaps WHERE id = p_swap AND partner_id = app.current_user_id() FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Intercambio no encontrado' USING ERRCODE = 'no_data_found', HINT = 'public';
  END IF;
  -- Aceptado pero aún sin el visto bueno, todavía se puede echar atrás.
  IF s.status <> 'proposed' AND NOT (s.status = 'accepted' AND NOT p_accept) THEN
    RAISE EXCEPTION 'Este intercambio ya está contestado' USING ERRCODE = 'object_not_in_prerequisite_state', HINT = 'public';
  END IF;
  IF NOT p_accept THEN
    UPDATE shift_swaps SET status = 'declined', resolved_at = now(), resolved_by = s.partner_id WHERE id = p_swap;
    RETURN;
  END IF;
  PERFORM app.check_swap(s);
  SELECT swaps_need_approval INTO needs FROM groups WHERE id = s.group_id;
  IF needs THEN
    UPDATE shift_swaps SET status = 'accepted' WHERE id = p_swap;
  ELSE
    PERFORM app.apply_swap(s);
    UPDATE shift_swaps SET status = 'done', resolved_at = now(), resolved_by = s.partner_id WHERE id = p_swap;
  END IF;
END
$$;

-- Quien lo propuso lo retira, mientras no se haya hecho.
CREATE FUNCTION app.cancel_swap(p_swap uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$
DECLARE s shift_swaps%ROWTYPE;
BEGIN
  SELECT * INTO s FROM shift_swaps WHERE id = p_swap AND requester_id = app.current_user_id() FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Intercambio no encontrado' USING ERRCODE = 'no_data_found', HINT = 'public';
  END IF;
  IF s.status NOT IN ('proposed', 'accepted') THEN
    RAISE EXCEPTION 'Este intercambio ya no se puede retirar' USING ERRCODE = 'object_not_in_prerequisite_state', HINT = 'public';
  END IF;
  UPDATE shift_swaps SET status = 'cancelled', resolved_at = now(), resolved_by = s.requester_id WHERE id = p_swap;
END
$$;

-- Quien aprueba da o no el visto bueno. Nadie resuelve los suyos (R2).
CREATE FUNCTION app.resolve_swap(p_swap uuid, p_approve boolean, p_note text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$
DECLARE
  uid uuid := app.current_user_id();
  s shift_swaps%ROWTYPE;
BEGIN
  SELECT * INTO s FROM shift_swaps WHERE id = p_swap FOR UPDATE;
  IF NOT FOUND OR uid IS NULL OR NOT app.can_approve_requests(s.group_id) THEN
    RAISE EXCEPTION 'Intercambio no encontrado' USING ERRCODE = 'no_data_found', HINT = 'public';
  END IF;
  IF uid IN (s.requester_id, s.partner_id) THEN
    RAISE EXCEPTION 'No puedes resolver tus propios intercambios: lo hace otro administrador o el responsable delegado'
      USING ERRCODE = 'insufficient_privilege', HINT = 'public';
  END IF;
  IF s.status <> 'accepted' THEN
    RAISE EXCEPTION 'Este intercambio no está pendiente de aprobar' USING ERRCODE = 'object_not_in_prerequisite_state', HINT = 'public';
  END IF;
  IF p_approve THEN
    PERFORM app.apply_swap(s);
  END IF;
  UPDATE shift_swaps
     SET status = CASE WHEN p_approve THEN 'done' ELSE 'rejected' END,
         resolved_at = now(), resolved_by = uid, resolution_note = nullif(btrim(p_note), '')
   WHERE id = p_swap;
END
$$;

REVOKE ALL ON FUNCTION app.person_day(uuid, uuid, date), app.person_shift(uuid, uuid, date), app.has_leave(uuid, uuid, date),
  app.can_swap(uuid, uuid), app.check_swap(shift_swaps), app.apply_swap(shift_swaps),
  app.propose_swap(uuid, uuid, date, date, text), app.respond_swap(uuid, boolean), app.cancel_swap(uuid),
  app.resolve_swap(uuid, boolean, text) FROM PUBLIC;
-- Las internas no se conceden: darían datos de compañeros sin comprobar permisos.
GRANT EXECUTE ON FUNCTION app.propose_swap(uuid, uuid, date, date, text), app.respond_swap(uuid, boolean),
  app.cancel_swap(uuid), app.resolve_swap(uuid, boolean, text) TO turnos_app;
