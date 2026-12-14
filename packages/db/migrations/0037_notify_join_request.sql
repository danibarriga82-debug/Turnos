-- Solicitudes para entrar en un grupo (N1c, 2026-12-14): quien las puede
-- aceptar (los administradores del grupo y los de su organización) recibe un
-- aviso, en la app y en el móvil (N2). Cuando se acepta o se rechaza, ese aviso
-- se da por leído a todos: ya no hay nada que hacer.

ALTER TABLE notifications DROP CONSTRAINT notifications_kind_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_kind_check CHECK (kind IN ('request', 'swap', 'roster', 'join'));
ALTER TABLE notifications DROP CONSTRAINT notifications_link_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_link_check CHECK (link IN ('solicitudes', 'intercambios', 'cuadrante', 'requests'));
ALTER TABLE notifications ADD COLUMN join_request_id uuid REFERENCES group_join_requests (id) ON DELETE CASCADE;

CREATE FUNCTION app.notify_join_request() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$
DECLARE
  who uuid;
  asker text := (SELECT display_name FROM users WHERE id = NEW.user_id);
BEGIN
  IF NEW.status <> 'pending' THEN RETURN NULL; END IF;
  FOR who IN
    SELECT m.user_id FROM group_memberships m
     WHERE m.group_id = NEW.group_id AND m.role = 'admin' AND m.left_at IS NULL
    UNION
    SELECT o.user_id FROM organization_memberships o
     WHERE o.organization_id = NEW.organization_id AND o.role = 'org_admin'
  LOOP
    CONTINUE WHEN who = NEW.user_id;
    INSERT INTO notifications (organization_id, group_id, user_id, kind, title, body, link, join_request_id)
    SELECT g.organization_id, g.id, who, 'join', g.name,
           coalesce(asker, 'Alguien') || ' ha pedido entrar en el grupo. Acéptalo o recházalo en «Solicitudes para entrar».',
           'requests', NEW.id
      FROM groups g WHERE g.id = NEW.group_id;
  END LOOP;
  RETURN NULL;
END
$$;
CREATE TRIGGER group_join_requests_notify AFTER INSERT ON group_join_requests
  FOR EACH ROW EXECUTE FUNCTION app.notify_join_request();

CREATE FUNCTION app.close_join_notices() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$
BEGIN
  IF OLD.status = 'pending' AND NEW.status <> 'pending' THEN
    UPDATE notifications SET read_at = now() WHERE join_request_id = NEW.id AND read_at IS NULL;
  END IF;
  RETURN NULL;
END
$$;
CREATE TRIGGER group_join_requests_close_notices AFTER UPDATE OF status ON group_join_requests
  FOR EACH ROW EXECUTE FUNCTION app.close_join_notices();
