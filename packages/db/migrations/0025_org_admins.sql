-- Nombrar administradores de la organización (decisión A8).
--
--  - Un administrador de la organización nombra a otro entre sus miembros, o
--    le quita el papel, desde el perfil de esa persona.
--  - Siempre queda al menos uno: no se puede quitar al último.
--  - Hace falta para que el único administrador pueda borrar su cuenta (A7).

CREATE FUNCTION app.set_org_admin(p_org uuid, p_user uuid, p_admin boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$
BEGIN
  IF NOT app.is_org_admin(p_org) THEN
    RAISE EXCEPTION 'Solo un administrador de la organización nombra a otros'
      USING ERRCODE = 'insufficient_privilege', HINT = 'public';
  END IF;
  PERFORM 1 FROM organization_memberships WHERE organization_id = p_org FOR UPDATE;
  -- Cualquier miembro de la organización, salvo quien ha borrado su cuenta (A7).
  IF NOT EXISTS (SELECT 1 FROM organization_memberships m
                  WHERE m.organization_id = p_org AND m.user_id = p_user
                    AND EXISTS (SELECT 1 FROM auth_accounts a WHERE a.user_id = p_user)) THEN
    RAISE EXCEPTION 'Esa persona no está en la organización' USING ERRCODE = 'no_data_found', HINT = 'public';
  END IF;
  IF NOT p_admin AND NOT EXISTS (SELECT 1 FROM organization_memberships
                                  WHERE organization_id = p_org AND user_id <> p_user AND role = 'org_admin') THEN
    RAISE EXCEPTION 'La organización tiene que tener al menos un administrador'
      USING ERRCODE = 'object_not_in_prerequisite_state', HINT = 'public';
  END IF;
  UPDATE organization_memberships SET role = CASE WHEN p_admin THEN 'org_admin' ELSE 'member' END
   WHERE organization_id = p_org AND user_id = p_user;
END
$$;

REVOKE ALL ON FUNCTION app.set_org_admin(uuid, uuid, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.set_org_admin(uuid, uuid, boolean) TO turnos_app;
