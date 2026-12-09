-- Tipos de turno y de ausencia de cada grupo (decisiones B1, T1 y T2).
--
--  - Cada grupo tiene los suyos (B1). Un tipo es un turno (Mañana, Noche...)
--    o una ausencia (Libre, Vacaciones...).
--  - Las horas son opcionales y solo para turnos (B1). Si la hora de fin es
--    igual o anterior a la de inicio, el turno termina al día siguiente
--    (Noche 22:00–07:00; 08:00–08:00 es una guardia de 24 horas).
--  - Un grupo nuevo nace con Mañana, Tarde y Noche, que su administrador
--    puede cambiar o retirar (T1), y con la lista fija de ausencias: Libre,
--    Vacaciones, Asuntos propios y Baja médica (T2). Esas cuatro llevan
--    system_key: se pueden modificar, pero no retirar, y Baja médica es
--    siempre de salud (F1).
--  - Los tipos no se borran: se retiran (archived_at), para que el cuadrante
--    pasado no pierda a qué turno se refería.

CREATE TABLE shift_types (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id  uuid NOT NULL,
  group_id         uuid NOT NULL,
  kind             text NOT NULL CHECK (kind IN ('shift', 'absence')),
  name             text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 40),
  color            text NOT NULL CHECK (color ~ '^#[0-9a-f]{6}$'),
  starts_at        time,
  ends_at          time,
  -- Ausencia de salud: los compañeros siempre la ven como «Libre» (F1).
  is_health        boolean NOT NULL DEFAULT false,
  -- Ausencias de la lista fija (T2); NULL en todo lo demás.
  system_key       text CHECK (system_key IN ('free', 'vacation', 'personal', 'sick_leave')),
  sort_order       integer NOT NULL DEFAULT 0,
  archived_at      timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (group_id, organization_id) REFERENCES groups (id, organization_id) ON DELETE CASCADE,
  -- Las dos horas, o ninguna; y solo en los turnos.
  CHECK ((starts_at IS NULL) = (ends_at IS NULL)),
  CHECK (kind = 'shift' OR starts_at IS NULL),
  CHECK (kind = 'absence' OR NOT is_health),
  CHECK (system_key IS NULL OR kind = 'absence'),
  UNIQUE (group_id, system_key)
);
-- Dos tipos en uso no pueden llamarse igual dentro del grupo.
CREATE UNIQUE INDEX shift_types_name_idx ON shift_types (group_id, lower(btrim(name))) WHERE archived_at IS NULL;
CREATE INDEX shift_types_group_idx ON shift_types (group_id, kind, sort_order);

CREATE TRIGGER shift_types_fixed_org BEFORE UPDATE ON shift_types
  FOR EACH ROW EXECUTE FUNCTION app.forbid_org_change();
CREATE TRIGGER shift_types_audit AFTER INSERT OR UPDATE OR DELETE ON shift_types
  FOR EACH ROW EXECUTE FUNCTION app.audit_row('id');

-- Reglas de la lista fija de ausencias (T2, F1).
CREATE FUNCTION app.protect_fixed_absences() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.system_key IS NULL THEN
    RETURN NEW;
  END IF;
  IF NEW.archived_at IS NOT NULL THEN
    RAISE EXCEPTION 'Las ausencias de la lista fija no se pueden retirar'
      USING ERRCODE = 'check_violation', HINT = 'public';
  END IF;
  IF OLD.system_key = 'sick_leave' AND NOT NEW.is_health THEN
    RAISE EXCEPTION 'La baja médica es siempre una ausencia de salud'
      USING ERRCODE = 'check_violation', HINT = 'public';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER shift_types_protect_fixed BEFORE UPDATE ON shift_types
  FOR EACH ROW EXECUTE FUNCTION app.protect_fixed_absences();

-- Tipos con los que nace un grupo (T1, T2).
CREATE FUNCTION app.add_default_shift_types(p_group uuid, p_org uuid) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$
  INSERT INTO shift_types (organization_id, group_id, kind, name, color, is_health, system_key, sort_order)
  VALUES
    (p_org, p_group, 'shift',   'Mañana',          '#f9a825', false, NULL,         10),
    (p_org, p_group, 'shift',   'Tarde',           '#1e88e5', false, NULL,         20),
    (p_org, p_group, 'shift',   'Noche',           '#5e35b1', false, NULL,         30),
    (p_org, p_group, 'absence', 'Libre',           '#9e9e9e', false, 'free',       10),
    (p_org, p_group, 'absence', 'Vacaciones',      '#43a047', false, 'vacation',   20),
    (p_org, p_group, 'absence', 'Asuntos propios', '#00897b', false, 'personal',   30),
    (p_org, p_group, 'absence', 'Baja médica',     '#e53935', true,  'sick_leave', 40)
$$;

CREATE FUNCTION app.on_group_created() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$
BEGIN
  PERFORM app.add_default_shift_types(NEW.id, NEW.organization_id);
  RETURN NULL;
END
$$;

CREATE TRIGGER groups_default_shift_types AFTER INSERT ON groups
  FOR EACH ROW EXECUTE FUNCTION app.on_group_created();

-- Los grupos que ya existían reciben también los tipos iniciales.
SELECT app.add_default_shift_types(id, organization_id) FROM groups;

ALTER TABLE shift_types ENABLE ROW LEVEL SECURITY;

-- Los ven los miembros de la organización (hacen falta para leer cualquier
-- cuadrante); los crean y cambian los administradores del grupo o de la organización.
CREATE POLICY shift_types_select ON shift_types FOR SELECT
  USING (organization_id = ANY (app.user_organization_ids()));
CREATE POLICY shift_types_insert ON shift_types FOR INSERT
  WITH CHECK (app.is_admin_of_group(group_id));
CREATE POLICY shift_types_update ON shift_types FOR UPDATE
  USING (app.is_admin_of_group(group_id)) WITH CHECK (app.is_admin_of_group(group_id));

-- Sin DELETE: los tipos se retiran. kind y system_key no se pueden cambiar.
GRANT SELECT ON shift_types TO turnos_app;
GRANT INSERT (organization_id, group_id, kind, name, color, starts_at, ends_at, is_health, sort_order) ON shift_types TO turnos_app;
GRANT UPDATE (name, color, starts_at, ends_at, is_health, sort_order, archived_at) ON shift_types TO turnos_app;

REVOKE ALL ON FUNCTION app.protect_fixed_absences(), app.add_default_shift_types(uuid, uuid), app.on_group_created() FROM PUBLIC;
