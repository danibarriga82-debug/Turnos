-- Solicitudes de los trabajadores (fase 4, decisiones R1 y R2).
--
--  - R1: el administrador elige qué turnos y ausencias se pueden pedir en su
--    grupo (shift_types.requestable). Pedir una ausencia es pedir días
--    libres (uno o varios seguidos); pedir un turno es pedir ese turno.
--    Solo piden los miembros activos con la modalidad «con solicitudes».
--  - R2: aprueban los administradores del grupo (y el de la organización).
--    El administrador puede activar una delegación y elegir a un miembro del
--    grupo que apruebe en su lugar. Nadie aprueba sus propias solicitudes.
--  - Al aprobar, el cuadrante de esa persona cambia esos días (origen
--    'request'). Se sustituye lo del mismo tipo (turno o ausencia) y, si el
--    grupo no permite turno y ausencia el mismo día (C4), también lo otro.
--  - Las solicitudes se crean y resuelven solo con las funciones de abajo.

ALTER TABLE shift_types ADD COLUMN requestable boolean NOT NULL DEFAULT false;
GRANT INSERT (requestable), UPDATE (requestable) ON shift_types TO turnos_app;

ALTER TABLE groups
  ADD COLUMN delegation_enabled    boolean NOT NULL DEFAULT false,
  ADD COLUMN approval_delegate_id  uuid REFERENCES users (id) ON DELETE SET NULL;
GRANT UPDATE (delegation_enabled, approval_delegate_id) ON groups TO turnos_app;

CREATE TABLE shift_requests (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id  uuid NOT NULL,
  group_id         uuid NOT NULL,
  user_id          uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  shift_type_id    uuid NOT NULL REFERENCES shift_types (id),
  start_day        date NOT NULL,
  end_day          date NOT NULL,
  note             text CHECK (char_length(note) BETWEEN 1 AND 200),
  status           text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
  resolved_by      uuid REFERENCES users (id) ON DELETE SET NULL,
  resolved_at      timestamptz,
  resolution_note  text CHECK (char_length(resolution_note) BETWEEN 1 AND 200),
  created_at       timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (group_id, organization_id) REFERENCES groups (id, organization_id) ON DELETE CASCADE,
  CHECK (end_day >= start_day AND end_day - start_day < 366)
);
CREATE INDEX shift_requests_group_status_idx ON shift_requests (group_id, status, start_day);
CREATE INDEX shift_requests_user_idx ON shift_requests (user_id, created_at DESC);

CREATE TRIGGER shift_requests_fixed_org BEFORE UPDATE ON shift_requests
  FOR EACH ROW EXECUTE FUNCTION app.forbid_org_change();
CREATE TRIGGER shift_requests_audit AFTER INSERT OR UPDATE OR DELETE ON shift_requests
  FOR EACH ROW EXECUTE FUNCTION app.audit_row('id');

-- ¿Puede la persona actual aprobar las solicitudes del grupo? Administradores
-- del grupo o de la organización, y el responsable delegado mientras la
-- delegación esté activa y siga en el grupo (R2).
CREATE FUNCTION app.can_approve_requests(p_group uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$
  SELECT app.is_admin_of_group(p_group)
      OR EXISTS (SELECT 1 FROM groups g
                   JOIN group_memberships m ON m.group_id = g.id AND m.user_id = g.approval_delegate_id AND m.left_at IS NULL
                  WHERE g.id = p_group AND g.delegation_enabled AND g.approval_delegate_id = app.current_user_id())
$$;

ALTER TABLE shift_requests ENABLE ROW LEVEL SECURITY;
CREATE POLICY shift_requests_select ON shift_requests FOR SELECT
  USING (user_id = app.current_user_id() OR app.can_approve_requests(group_id));
GRANT SELECT ON shift_requests TO turnos_app;

-- Pedir un turno o una ausencia de un día a otro (R1).
CREATE FUNCTION app.create_shift_request(p_group uuid, p_type uuid, p_start date, p_end date, p_note text)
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
  IF NOT FOUND OR t.group_id <> p_group OR t.archived_at IS NOT NULL OR NOT t.requestable THEN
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

-- Anular una solicitud propia que aún está pendiente.
CREATE FUNCTION app.cancel_shift_request(p_request uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$
DECLARE
  req shift_requests%ROWTYPE;
BEGIN
  SELECT * INTO req FROM shift_requests WHERE id = p_request FOR UPDATE;
  IF NOT FOUND OR req.user_id IS DISTINCT FROM app.current_user_id() THEN
    RAISE EXCEPTION 'Solicitud no encontrada' USING ERRCODE = 'no_data_found', HINT = 'public';
  END IF;
  IF req.status <> 'pending' THEN
    RAISE EXCEPTION 'La solicitud ya está resuelta' USING ERRCODE = 'object_not_in_prerequisite_state', HINT = 'public';
  END IF;
  UPDATE shift_requests SET status = 'cancelled', resolved_at = now(), resolved_by = req.user_id WHERE id = p_request;
END
$$;

-- Aprobar o rechazar (R2). Al aprobar, se aplica al cuadrante.
CREATE FUNCTION app.resolve_shift_request(p_request uuid, p_approve boolean, p_note text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$
DECLARE
  uid   uuid := app.current_user_id();
  req   shift_requests%ROWTYPE;
  t     shift_types%ROWTYPE;
  both_allowed boolean;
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
      DELETE FROM roster_assignments
       WHERE group_id = req.group_id AND user_id = req.user_id AND day = d
         AND (kind = t.kind OR NOT both_allowed);
      INSERT INTO roster_assignments (organization_id, group_id, user_id, day, shift_type_id, origin)
      VALUES (req.organization_id, req.group_id, req.user_id, d, req.shift_type_id, 'request');
    END LOOP;
  END IF;

  UPDATE shift_requests
     SET status = CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END,
         resolved_at = now(), resolved_by = uid, resolution_note = nullif(btrim(p_note), '')
   WHERE id = p_request;
END
$$;

REVOKE ALL ON FUNCTION app.can_approve_requests(uuid), app.create_shift_request(uuid, uuid, date, date, text),
  app.cancel_shift_request(uuid), app.resolve_shift_request(uuid, boolean, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.can_approve_requests(uuid), app.create_shift_request(uuid, uuid, date, date, text),
  app.cancel_shift_request(uuid), app.resolve_shift_request(uuid, boolean, text) TO turnos_app;
