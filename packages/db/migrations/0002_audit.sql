-- 0002: Registro de auditoría inmutable.
-- Cada alta, cambio o baja en las tablas auditadas deja una fila con
-- quién lo hizo, cuándo, el valor anterior y el nuevo.
-- Las filas no se pueden modificar ni borrar, ni siquiera el propietario.

-- Usuario autenticado de la petición en curso. Lo fija la API en cada
-- transacción con: SELECT set_config('app.user_id', '<uuid>', true);
CREATE FUNCTION app.current_user_id() RETURNS uuid
LANGUAGE sql STABLE
AS $$
  SELECT nullif(current_setting('app.user_id', true), '')::uuid
$$;

CREATE TABLE audit_events (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  organization_id  uuid,
  actor_user_id    uuid,
  action           text NOT NULL CHECK (action IN ('insert', 'update', 'delete')),
  entity_type      text NOT NULL,
  entity_id        text NOT NULL,
  before           jsonb,
  after            jsonb,
  occurred_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_events_org_time_idx ON audit_events (organization_id, occurred_at DESC);

CREATE FUNCTION app.forbid_audit_change() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'audit_events es de solo inserción (% bloqueado)', TG_OP
    USING ERRCODE = 'insufficient_privilege';
END
$$;

CREATE TRIGGER audit_events_immutable_rows
  BEFORE UPDATE OR DELETE ON audit_events
  FOR EACH ROW EXECUTE FUNCTION app.forbid_audit_change();

CREATE TRIGGER audit_events_immutable_truncate
  BEFORE TRUNCATE ON audit_events
  FOR EACH STATEMENT EXECUTE FUNCTION app.forbid_audit_change();

-- Disparador genérico. Argumentos: columnas que forman la clave de la fila.
-- Se ejecuta con los permisos del propietario (SECURITY DEFINER) para que
-- el rol de la aplicación no necesite permiso de escritura en audit_events.
CREATE FUNCTION app.audit_row() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$
DECLARE
  old_row  jsonb := CASE WHEN TG_OP IN ('UPDATE', 'DELETE') THEN to_jsonb(OLD) END;
  new_row  jsonb := CASE WHEN TG_OP IN ('INSERT', 'UPDATE') THEN to_jsonb(NEW) END;
  ref_row  jsonb := coalesce(new_row, old_row);
  key_col  text;
  key_parts text[] := '{}';
  org_id   uuid;
BEGIN
  FOREACH key_col IN ARRAY TG_ARGV LOOP
    key_parts := key_parts || (ref_row ->> key_col);
  END LOOP;

  IF TG_TABLE_NAME = 'organizations' THEN
    org_id := (ref_row ->> 'id')::uuid;
  ELSE
    org_id := (ref_row ->> 'organization_id')::uuid;
  END IF;

  INSERT INTO audit_events (organization_id, actor_user_id, action, entity_type, entity_id, before, after)
  VALUES (org_id, app.current_user_id(), lower(TG_OP), TG_TABLE_NAME,
          array_to_string(key_parts, ':'), old_row, new_row);

  RETURN NULL;
END
$$;

CREATE TRIGGER organizations_audit AFTER INSERT OR UPDATE OR DELETE ON organizations
  FOR EACH ROW EXECUTE FUNCTION app.audit_row('id');
CREATE TRIGGER organization_memberships_audit AFTER INSERT OR UPDATE OR DELETE ON organization_memberships
  FOR EACH ROW EXECUTE FUNCTION app.audit_row('organization_id', 'user_id');
CREATE TRIGGER groups_audit AFTER INSERT OR UPDATE OR DELETE ON groups
  FOR EACH ROW EXECUTE FUNCTION app.audit_row('id');
CREATE TRIGGER group_memberships_audit AFTER INSERT OR UPDATE OR DELETE ON group_memberships
  FOR EACH ROW EXECUTE FUNCTION app.audit_row('group_id', 'user_id');
