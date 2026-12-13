-- Solicitud nueva (N1b, 2026-12-13; antes a quien aprueba no se le avisaba de
-- lo pendiente): a quien la tiene que aprobar, en la app y en el móvil (N2).
-- Son los administradores del grupo y el responsable delegado mientras dure
-- la delegación; si el grupo no tiene ninguno, los de la organización. No se
-- avisa a quien la pide, aunque también la apruebe. En cuanto se resuelve o se
-- anula, ese aviso se da por leído a todos: ya no hay nada que hacer.

ALTER TABLE notifications ADD COLUMN request_id uuid REFERENCES shift_requests (id) ON DELETE CASCADE;
CREATE FUNCTION app.notify_new_request() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$
DECLARE
  who uuid;
  t shift_types%ROWTYPE;
  asker text := (SELECT display_name FROM users WHERE id = NEW.user_id);
  days text := CASE WHEN NEW.start_day = NEW.end_day THEN 'el ' || app.spanish_date(NEW.start_day)
                    ELSE 'del ' || app.spanish_date(NEW.start_day) || ' al ' || app.spanish_date(NEW.end_day) END;
BEGIN
  IF NEW.status <> 'pending' THEN RETURN NULL; END IF;
  SELECT * INTO t FROM shift_types WHERE id = NEW.shift_type_id;
  FOR who IN
    WITH approvers AS (
      SELECT m.user_id FROM group_memberships m
       WHERE m.group_id = NEW.group_id AND m.role = 'admin' AND m.left_at IS NULL
      UNION
      SELECT g.approval_delegate_id FROM groups g
        JOIN group_memberships m ON m.group_id = g.id AND m.user_id = g.approval_delegate_id AND m.left_at IS NULL
       WHERE g.id = NEW.group_id AND g.delegation_enabled
    )
    SELECT user_id FROM approvers
    UNION
    SELECT o.user_id FROM organization_memberships o
     WHERE o.organization_id = NEW.organization_id AND o.role = 'org_admin' AND NOT EXISTS (SELECT 1 FROM approvers)
  LOOP
    -- La baja médica no dice el motivo en el aviso (sale en el móvil, con la pantalla bloqueada).
    CONTINUE WHEN who = NEW.user_id;
    INSERT INTO notifications (organization_id, group_id, user_id, kind, title, body, link, request_id)
    SELECT g.organization_id, g.id, who, 'request', g.name,
           coalesce(asker, 'Alguien') || ' ha pedido '
           || CASE WHEN t.is_health THEN 'una ausencia' ELSE coalesce(t.name, 'un día') END
           || ' ' || days || '. Está pendiente de aprobar.', 'solicitudes', NEW.id
      FROM groups g WHERE g.id = NEW.group_id;
  END LOOP;
  RETURN NULL;
END
$$;
CREATE TRIGGER shift_requests_notify_new AFTER INSERT ON shift_requests
  FOR EACH ROW EXECUTE FUNCTION app.notify_new_request();

CREATE FUNCTION app.close_request_notices() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$
BEGIN
  IF OLD.status = 'pending' AND NEW.status <> 'pending' THEN
    UPDATE notifications SET read_at = now() WHERE request_id = NEW.id AND read_at IS NULL;
  END IF;
  RETURN NULL;
END
$$;
CREATE TRIGGER shift_requests_close_notices AFTER UPDATE OF status ON shift_requests
  FOR EACH ROW EXECUTE FUNCTION app.close_request_notices();
