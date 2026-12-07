-- 0003: Aislamiento entre organizaciones con Row-Level Security.
--
-- La API se conecta con el rol turnos_app, que NO es propietario de las
-- tablas ni tiene BYPASSRLS. En cada transacción fija app.user_id.
-- Sin ese valor no ve ninguna fila. Con él, solo ve las organizaciones
-- de las que esa persona es miembro.
--
-- Qué protege: errores de la API (una consulta sin filtro por organización
-- no devuelve datos ajenos). Qué no protege: una API comprometida, que
-- podría fijar cualquier app.user_id. Los permisos finos por rol se
-- comprueban además en la API (paquete @turnos/domain).

-- Funciones auxiliares. SECURITY DEFINER para leer las pertenencias sin
-- que las políticas se llamen a sí mismas en bucle.
CREATE FUNCTION app.user_organization_ids() RETURNS uuid[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$
  SELECT coalesce(array_agg(organization_id), '{}')
  FROM organization_memberships
  WHERE user_id = app.current_user_id()
$$;

CREATE FUNCTION app.is_org_admin(p_org uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$
  SELECT EXISTS (
    SELECT 1 FROM organization_memberships
    WHERE organization_id = p_org AND user_id = app.current_user_id() AND role = 'org_admin'
  )
$$;

CREATE FUNCTION app.is_group_admin(p_group uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$
  SELECT EXISTS (
    SELECT 1 FROM group_memberships
    WHERE group_id = p_group AND user_id = app.current_user_id()
      AND role = 'admin' AND left_at IS NULL
  )
$$;

-- Alta de organización en autoservicio (decisión A3): cualquier usuario
-- autenticado crea una organización y queda como su administrador.
-- Es una función porque, antes de existir la pertenencia, las políticas
-- no le dejarían insertar la organización.
CREATE FUNCTION app.create_organization(p_name text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$
DECLARE
  uid    uuid := app.current_user_id();
  org_id uuid;
BEGIN
  IF uid IS NULL OR NOT EXISTS (SELECT 1 FROM users WHERE id = uid) THEN
    RAISE EXCEPTION 'Se necesita un usuario autenticado' USING ERRCODE = 'insufficient_privilege';
  END IF;

  INSERT INTO organizations (name, created_by) VALUES (p_name, uid) RETURNING id INTO org_id;
  INSERT INTO organization_memberships (organization_id, user_id, role) VALUES (org_id, uid, 'org_admin');
  RETURN org_id;
END
$$;

-- Un grupo o una pertenencia nunca cambian de organización: impide que
-- un administrador de grupo "mueva" datos a otra organización.
CREATE FUNCTION app.forbid_org_change() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.organization_id IS DISTINCT FROM OLD.organization_id THEN
    RAISE EXCEPTION 'No se puede cambiar la organización de %', TG_TABLE_NAME
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER groups_fixed_org BEFORE UPDATE ON groups
  FOR EACH ROW EXECUTE FUNCTION app.forbid_org_change();
CREATE TRIGGER group_memberships_fixed_org BEFORE UPDATE ON group_memberships
  FOR EACH ROW EXECUTE FUNCTION app.forbid_org_change();
CREATE TRIGGER organization_memberships_fixed_org BEFORE UPDATE ON organization_memberships
  FOR EACH ROW EXECUTE FUNCTION app.forbid_org_change();

ALTER TABLE users                    ENABLE ROW LEVEL SECURITY;
ALTER TABLE organizations            ENABLE ROW LEVEL SECURITY;
ALTER TABLE organization_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE groups                   ENABLE ROW LEVEL SECURITY;
ALTER TABLE group_memberships        ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_events             ENABLE ROW LEVEL SECURITY;

-- users: cada persona se ve a sí misma y a quien comparte organización con ella.
CREATE POLICY users_select ON users FOR SELECT USING (
  id = app.current_user_id()
  OR id IN (SELECT m.user_id FROM organization_memberships m
            WHERE m.organization_id = ANY (app.user_organization_ids()))
);
CREATE POLICY users_insert ON users FOR INSERT WITH CHECK (id = app.current_user_id());
CREATE POLICY users_update ON users FOR UPDATE
  USING (id = app.current_user_id()) WITH CHECK (id = app.current_user_id());

-- organizations: se ve si eres miembro; solo la modifica su administrador.
-- El alta va por app.create_organization; no hay política de INSERT ni DELETE.
CREATE POLICY organizations_select ON organizations FOR SELECT
  USING (id = ANY (app.user_organization_ids()));
CREATE POLICY organizations_update ON organizations FOR UPDATE
  USING (app.is_org_admin(id)) WITH CHECK (app.is_org_admin(id));

-- organization_memberships: visibles para los miembros; las gestiona el administrador de organización.
CREATE POLICY org_memberships_select ON organization_memberships FOR SELECT
  USING (organization_id = ANY (app.user_organization_ids()));
CREATE POLICY org_memberships_insert ON organization_memberships FOR INSERT
  WITH CHECK (app.is_org_admin(organization_id));
CREATE POLICY org_memberships_update ON organization_memberships FOR UPDATE
  USING (app.is_org_admin(organization_id)) WITH CHECK (app.is_org_admin(organization_id));
CREATE POLICY org_memberships_delete ON organization_memberships FOR DELETE
  USING (app.is_org_admin(organization_id));

-- groups: visibles para los miembros de la organización; los crea y cambia el administrador de organización.
CREATE POLICY groups_select ON groups FOR SELECT
  USING (organization_id = ANY (app.user_organization_ids()));
CREATE POLICY groups_insert ON groups FOR INSERT
  WITH CHECK (app.is_org_admin(organization_id));
CREATE POLICY groups_update ON groups FOR UPDATE
  USING (app.is_org_admin(organization_id) OR app.is_group_admin(id))
  WITH CHECK (app.is_org_admin(organization_id) OR app.is_group_admin(id));
CREATE POLICY groups_delete ON groups FOR DELETE
  USING (app.is_org_admin(organization_id));

-- group_memberships: visibles dentro de la organización (la visibilidad
-- del calendario colectivo se decidirá en la fase 2); las gestiona el
-- administrador de organización o un administrador del propio grupo.
CREATE POLICY group_memberships_select ON group_memberships FOR SELECT
  USING (organization_id = ANY (app.user_organization_ids()));
CREATE POLICY group_memberships_insert ON group_memberships FOR INSERT
  WITH CHECK (app.is_org_admin(organization_id) OR app.is_group_admin(group_id));
CREATE POLICY group_memberships_update ON group_memberships FOR UPDATE
  USING (app.is_org_admin(organization_id) OR app.is_group_admin(group_id))
  WITH CHECK (app.is_org_admin(organization_id) OR app.is_group_admin(group_id));
CREATE POLICY group_memberships_delete ON group_memberships FOR DELETE
  USING (app.is_org_admin(organization_id) OR app.is_group_admin(group_id));

-- audit_events: solo lectura, y solo para administradores de esa organización.
CREATE POLICY audit_events_select ON audit_events FOR SELECT
  USING (organization_id IS NOT NULL AND app.is_org_admin(organization_id));

-- Permisos del rol de la aplicación.
GRANT USAGE ON SCHEMA public, app TO turnos_app;
GRANT SELECT, INSERT, UPDATE ON users TO turnos_app;
GRANT SELECT, UPDATE ON organizations TO turnos_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON organization_memberships, groups, group_memberships TO turnos_app;
GRANT SELECT ON audit_events TO turnos_app;
REVOKE ALL ON FUNCTION app.user_organization_ids(), app.is_org_admin(uuid),
  app.is_group_admin(uuid), app.create_organization(text), app.audit_row() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.current_user_id(), app.user_organization_ids(), app.is_org_admin(uuid),
  app.is_group_admin(uuid), app.create_organization(text) TO turnos_app;
