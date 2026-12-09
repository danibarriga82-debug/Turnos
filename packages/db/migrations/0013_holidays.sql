-- Festivos (F3, decisión H1).
--
--  - Ajuste del grupo, apagado al principio: «Marcar los festivos». Un festivo
--    no cambia el cuadrante: solo se marca el número del día.
--  - Los festivos nacionales y autonómicos los trae la API (relación anual del
--    BOE); el grupo elige su comunidad autónoma. Sin comunidad, solo los
--    festivos comunes a toda España.
--  - Los festivos locales (hasta dos al año por municipio) los añade a mano el
--    administrador del grupo; los ven todos los miembros.

ALTER TABLE groups
  ADD COLUMN holidays_visible boolean NOT NULL DEFAULT false,
  ADD COLUMN holiday_region   text CHECK (holiday_region IN
    ('AN','AR','AS','IB','CN','CB','CL','CM','CT','VC','EX','GA','MD','MC','NC','PV','RI','CE','ML'));

CREATE TABLE group_holidays (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id  uuid NOT NULL,
  group_id         uuid NOT NULL,
  day              date NOT NULL,
  name             text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 60),
  created_at       timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (group_id, organization_id) REFERENCES groups (id, organization_id) ON DELETE CASCADE,
  UNIQUE (group_id, day)
);

CREATE TRIGGER group_holidays_fixed_org BEFORE UPDATE ON group_holidays
  FOR EACH ROW EXECUTE FUNCTION app.forbid_org_change();
CREATE TRIGGER group_holidays_audit AFTER INSERT OR UPDATE OR DELETE ON group_holidays
  FOR EACH ROW EXECUTE FUNCTION app.audit_row('id');

ALTER TABLE group_holidays ENABLE ROW LEVEL SECURITY;
-- Los ven los miembros del grupo y sus administradores; los cambian los administradores.
CREATE POLICY group_holidays_select ON group_holidays FOR SELECT
  USING (app.is_admin_of_group(group_id) OR EXISTS (
    SELECT 1 FROM group_memberships gm
     WHERE gm.group_id = group_holidays.group_id AND gm.user_id = app.current_user_id() AND gm.left_at IS NULL));
CREATE POLICY group_holidays_insert ON group_holidays FOR INSERT WITH CHECK (app.is_admin_of_group(group_id));
CREATE POLICY group_holidays_delete ON group_holidays FOR DELETE USING (app.is_admin_of_group(group_id));
GRANT SELECT, DELETE ON group_holidays TO turnos_app;
GRANT INSERT (organization_id, group_id, day, name) ON group_holidays TO turnos_app;
