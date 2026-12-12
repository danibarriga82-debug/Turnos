-- Quitar a una persona de un grupo (decisión A9, que desarrolla A4).
--
--  - Lo hacen los administradores del grupo y los de la organización, desde
--    el perfil de la persona. Nadie se quita a sí mismo por aquí.
--  - Un administrador del grupo quita a trabajadores y a otros
--    administradores del grupo; a un administrador de la organización solo lo
--    quita otro administrador de la organización.
--  - Deja de ver el grupo al momento. Sus días del cuadrante, solicitudes
--    resueltas, intercambios y saldos se quedan (A4). Lo pendiente en ese
--    grupo se anula: sus solicitudes, sus intercambios y la aprobación
--    delegada en ella.
--  - Puede volver a entrar con una invitación, si un administrador la aprueba.

CREATE FUNCTION app.remove_group_member(p_group uuid, p_user uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$
DECLARE
  uid uuid := app.current_user_id();
  org uuid;
BEGIN
  SELECT organization_id INTO org FROM groups WHERE id = p_group;
  IF org IS NULL OR uid IS NULL OR NOT app.is_admin_of_group(p_group) THEN
    RAISE EXCEPTION 'Solo un administrador quita a personas del grupo'
      USING ERRCODE = 'insufficient_privilege', HINT = 'public';
  END IF;
  IF p_user = uid THEN
    RAISE EXCEPTION 'No puedes quitarte a ti mismo del grupo'
      USING ERRCODE = 'object_not_in_prerequisite_state', HINT = 'public';
  END IF;
  PERFORM 1 FROM group_memberships WHERE group_id = p_group AND user_id = p_user AND left_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Esa persona no está en el grupo' USING ERRCODE = 'no_data_found', HINT = 'public';
  END IF;
  IF NOT app.is_org_admin(org) AND EXISTS (SELECT 1 FROM organization_memberships
                                            WHERE organization_id = org AND user_id = p_user AND role = 'org_admin') THEN
    RAISE EXCEPTION 'A un administrador de la organización solo lo quita otro administrador de la organización'
      USING ERRCODE = 'insufficient_privilege', HINT = 'public';
  END IF;

  UPDATE shift_requests SET status = 'cancelled', resolved_at = now(), resolved_by = uid
   WHERE group_id = p_group AND user_id = p_user AND status = 'pending';
  UPDATE shift_swaps SET status = 'cancelled', resolved_at = now(), resolved_by = uid
   WHERE group_id = p_group AND (requester_id = p_user OR partner_id = p_user) AND status IN ('proposed', 'accepted');
  UPDATE groups SET approval_delegate_id = NULL WHERE id = p_group AND approval_delegate_id = p_user;
  UPDATE group_memberships SET left_at = now(), role = 'worker', can_invite = false
   WHERE group_id = p_group AND user_id = p_user;
END
$$;

REVOKE ALL ON FUNCTION app.remove_group_member(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.remove_group_member(uuid, uuid) TO turnos_app;
