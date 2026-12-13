-- Funciones del grupo (A11, 2026-12-13): el administrador apaga lo que su
-- grupo no usa, y desaparece del menú. Los intercambios ya se podían apagar
-- (swaps_enabled, R10); ahora también pedir días libres y los saldos.
ALTER TABLE groups
  ADD COLUMN requests_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN balances_enabled boolean NOT NULL DEFAULT true;
GRANT UPDATE (requests_enabled, balances_enabled) ON groups TO turnos_app;

-- Con «Pedir días libres» apagado no se pueden hacer solicitudes nuevas. Las
-- que ya estaban pendientes se pueden seguir aprobando, rechazando o anulando.
CREATE FUNCTION app.check_requests_enabled() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$
BEGIN
  IF NOT (SELECT requests_enabled FROM groups WHERE id = NEW.group_id) THEN
    RAISE EXCEPTION 'En este grupo no se piden días libres por la app'
      USING ERRCODE = 'object_not_in_prerequisite_state', HINT = 'public';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER shift_requests_enabled BEFORE INSERT ON shift_requests
  FOR EACH ROW EXECUTE FUNCTION app.check_requests_enabled();
