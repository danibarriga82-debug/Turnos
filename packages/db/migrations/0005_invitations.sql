-- 0005: Invitaciones a grupos (decisiones I1 a I8 de docs/decisiones-funcionales.md).
--
--   - Cada grupo tiene como máximo un enlace de invitación activo, válido
--     para varias personas y sin caducidad (I3, I5).
--   - Lo ven y lo comparten los administradores y quien tenga el permiso
--     de invitar (I1). Solo los administradores lo desactivan (I6).
--   - Quien usa el enlace no entra: crea una solicitud que un administrador
--     aprueba o rechaza (I4, I7). Al aprobarla entra como trabajador con
--     modalidad «con solicitudes» (I2).
--
-- La persona invitada aún no pertenece a la organización: RLS no le deja
-- ver nada. Por eso ver la invitación, pedir entrar y resolver la solicitud
-- son funciones SECURITY DEFINER con comprobaciones explícitas.
--
-- Los errores pensados para mostrarse al usuario llevan HINT = 'public'.

ALTER TABLE group_memberships ADD COLUMN can_invite boolean NOT NULL DEFAULT false;

CREATE TABLE group_invitations (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id  uuid NOT NULL,
  group_id         uuid NOT NULL,
  token            text NOT NULL UNIQUE CHECK (length(token) >= 20),
  created_by       uuid REFERENCES users (id) ON DELETE SET NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  revoked_at       timestamptz,
  revoked_by       uuid REFERENCES users (id) ON DELETE SET NULL,
  FOREIGN KEY (group_id, organization_id) REFERENCES groups (id, organization_id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX group_invitations_one_active_idx ON group_invitations (group_id) WHERE revoked_at IS NULL;

CREATE TABLE group_join_requests (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id  uuid NOT NULL,
  group_id         uuid NOT NULL,
  invitation_id    uuid NOT NULL REFERENCES group_invitations (id) ON DELETE CASCADE,
  user_id          uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  status           text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  created_at       timestamptz NOT NULL DEFAULT now(),
  resolved_at      timestamptz,
  resolved_by      uuid REFERENCES users (id) ON DELETE SET NULL,
  CHECK ((status = 'pending') = (resolved_at IS NULL)),
  FOREIGN KEY (group_id, organization_id) REFERENCES groups (id, organization_id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX group_join_requests_one_pending_idx ON group_join_requests (group_id, user_id) WHERE status = 'pending';
CREATE INDEX group_join_requests_group_idx ON group_join_requests (group_id, status);

CREATE TRIGGER group_invitations_fixed_org BEFORE UPDATE ON group_invitations
  FOR EACH ROW EXECUTE FUNCTION app.forbid_org_change();
CREATE TRIGGER group_join_requests_fixed_org BEFORE UPDATE ON group_join_requests
  FOR EACH ROW EXECUTE FUNCTION app.forbid_org_change();

CREATE TRIGGER group_invitations_audit AFTER INSERT OR UPDATE OR DELETE ON group_invitations
  FOR EACH ROW EXECUTE FUNCTION app.audit_row('id');
CREATE TRIGGER group_join_requests_audit AFTER INSERT OR UPDATE OR DELETE ON group_join_requests
  FOR EACH ROW EXECUTE FUNCTION app.audit_row('id');

-- ¿Es la persona actual administradora de este grupo (del grupo o de su organización)?
CREATE FUNCTION app.is_admin_of_group(p_group uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$
  SELECT app.is_group_admin(p_group)
      OR EXISTS (SELECT 1 FROM groups g WHERE g.id = p_group AND app.is_org_admin(g.organization_id))
$$;

-- ¿Puede invitar a este grupo? Administradores o miembros activos con el permiso (I1).
CREATE FUNCTION app.can_invite(p_group uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$
  SELECT app.is_admin_of_group(p_group)
      OR EXISTS (
        SELECT 1 FROM group_memberships
        WHERE group_id = p_group AND user_id = app.current_user_id()
          AND left_at IS NULL AND can_invite
      )
$$;

-- Lo que ve quien abre un enlace: a qué grupo y organización pediría entrar.
CREATE FUNCTION app.invitation_preview(p_token text)
RETURNS TABLE (group_id uuid, group_name text, organization_name text, already_member boolean, request_pending boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$
DECLARE
  uid uuid := app.current_user_id();
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Se necesita un usuario autenticado' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN QUERY
    SELECT g.id, g.name, o.name,
           EXISTS (SELECT 1 FROM group_memberships m WHERE m.group_id = g.id AND m.user_id = uid AND m.left_at IS NULL),
           EXISTS (SELECT 1 FROM group_join_requests r WHERE r.group_id = g.id AND r.user_id = uid AND r.status = 'pending')
      FROM group_invitations i
      JOIN groups g ON g.id = i.group_id
      JOIN organizations o ON o.id = i.organization_id
     WHERE i.token = p_token AND i.revoked_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'La invitación no existe o ya no está activa' USING ERRCODE = 'no_data_found', HINT = 'public';
  END IF;
END
$$;

-- Pedir entrar con un enlace (I4). Si ya hay una solicitud pendiente, devuelve esa.
CREATE FUNCTION app.request_to_join(p_token text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$
DECLARE
  uid     uuid := app.current_user_id();
  inv     group_invitations%ROWTYPE;
  req_id  uuid;
BEGIN
  IF uid IS NULL OR NOT EXISTS (SELECT 1 FROM users WHERE id = uid) THEN
    RAISE EXCEPTION 'Se necesita un usuario autenticado' USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT * INTO inv FROM group_invitations WHERE token = p_token AND revoked_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'La invitación no existe o ya no está activa' USING ERRCODE = 'no_data_found', HINT = 'public';
  END IF;

  IF EXISTS (SELECT 1 FROM group_memberships WHERE group_id = inv.group_id AND user_id = uid AND left_at IS NULL) THEN
    RAISE EXCEPTION 'Ya perteneces a este grupo' USING ERRCODE = 'unique_violation', HINT = 'public';
  END IF;

  SELECT id INTO req_id FROM group_join_requests
   WHERE group_id = inv.group_id AND user_id = uid AND status = 'pending';
  IF FOUND THEN
    RETURN req_id;
  END IF;

  INSERT INTO group_join_requests (organization_id, group_id, invitation_id, user_id)
  VALUES (inv.organization_id, inv.group_id, inv.id, uid)
  RETURNING id INTO req_id;
  RETURN req_id;
END
$$;

-- Aprobar o rechazar una solicitud (I7). Solo administradores del grupo o de la organización.
-- Al aprobar, la persona entra en la organización como miembro y en el grupo
-- como trabajador con modalidad «con solicitudes» (I2).
CREATE FUNCTION app.resolve_join_request(p_request uuid, p_approve boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$
DECLARE
  uid  uuid := app.current_user_id();
  req  group_join_requests%ROWTYPE;
BEGIN
  SELECT * INTO req FROM group_join_requests WHERE id = p_request FOR UPDATE;
  -- Sin permiso, la solicitud "no existe": no se revela nada de otros grupos.
  IF NOT FOUND OR uid IS NULL OR NOT app.is_admin_of_group(req.group_id) THEN
    RAISE EXCEPTION 'Solicitud no encontrada' USING ERRCODE = 'no_data_found', HINT = 'public';
  END IF;
  IF req.status <> 'pending' THEN
    RAISE EXCEPTION 'La solicitud ya está resuelta' USING ERRCODE = 'object_not_in_prerequisite_state', HINT = 'public';
  END IF;

  UPDATE group_join_requests
     SET status = CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END,
         resolved_at = now(), resolved_by = uid
   WHERE id = p_request;

  IF p_approve THEN
    INSERT INTO organization_memberships (organization_id, user_id, role)
    VALUES (req.organization_id, req.user_id, 'member')
    ON CONFLICT (organization_id, user_id) DO NOTHING;

    -- Si ya estuvo en el grupo y lo dejó (A4), vuelve con los permisos básicos.
    INSERT INTO group_memberships (group_id, organization_id, user_id, role, access_mode)
    VALUES (req.group_id, req.organization_id, req.user_id, 'worker', 'requests')
    ON CONFLICT (group_id, user_id) DO UPDATE
       SET left_at = NULL, role = 'worker', access_mode = 'requests', can_invite = false
     WHERE group_memberships.left_at IS NOT NULL;
  END IF;
END
$$;

-- Solicitudes pendientes de un grupo, con nombre y correo de quien pide entrar.
-- Hace falta una función: esa persona aún no comparte organización con el
-- administrador, así que RLS no le deja ver su fila de users.
CREATE FUNCTION app.pending_join_requests(p_group uuid)
RETURNS TABLE (id uuid, user_id uuid, display_name text, email text, created_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$
BEGIN
  IF NOT app.is_admin_of_group(p_group) THEN
    RAISE EXCEPTION 'Grupo no encontrado' USING ERRCODE = 'no_data_found', HINT = 'public';
  END IF;
  RETURN QUERY
    SELECT r.id, u.id, u.display_name, u.email::text, r.created_at
      FROM group_join_requests r JOIN users u ON u.id = r.user_id
     WHERE r.group_id = p_group AND r.status = 'pending'
     ORDER BY r.created_at;
END
$$;

ALTER TABLE group_invitations   ENABLE ROW LEVEL SECURITY;
ALTER TABLE group_join_requests ENABLE ROW LEVEL SECURITY;

-- Enlace: lo ve y lo crea quien puede invitar; solo lo desactivan los administradores.
CREATE POLICY group_invitations_select ON group_invitations FOR SELECT
  USING (app.can_invite(group_id));
CREATE POLICY group_invitations_insert ON group_invitations FOR INSERT
  WITH CHECK (app.can_invite(group_id) AND created_by = app.current_user_id());
CREATE POLICY group_invitations_update ON group_invitations FOR UPDATE
  USING (app.is_admin_of_group(group_id)) WITH CHECK (app.is_admin_of_group(group_id));

-- Solicitudes: las ve quien la hizo y los administradores del grupo.
-- Se crean y resuelven solo con las funciones de arriba.
CREATE POLICY group_join_requests_select ON group_join_requests FOR SELECT
  USING (user_id = app.current_user_id() OR app.is_admin_of_group(group_id));

GRANT SELECT, INSERT ON group_invitations TO turnos_app;
GRANT UPDATE (revoked_at, revoked_by) ON group_invitations TO turnos_app;
GRANT SELECT ON group_join_requests TO turnos_app;

REVOKE ALL ON FUNCTION app.is_admin_of_group(uuid), app.can_invite(uuid), app.invitation_preview(text),
  app.request_to_join(text), app.resolve_join_request(uuid, boolean), app.pending_join_requests(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.is_admin_of_group(uuid), app.can_invite(uuid), app.invitation_preview(text),
  app.request_to_join(text), app.resolve_join_request(uuid, boolean), app.pending_join_requests(uuid) TO turnos_app;
