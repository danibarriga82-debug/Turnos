-- Borrar la cuenta (decisión A7, que desarrolla A4).
--
--  - Lo hace la propia persona, desde «Mi perfil» y tras un aviso.
--  - Se borran sus datos personales: nombre, correo, foto, perfil, contraseña
--    y formas de entrar, sesiones y avisos. No se puede deshacer.
--  - Lo que hizo en los grupos se queda, sin nombre («Persona eliminada»):
--    sus días del cuadrante, solicitudes, intercambios y saldos. Así el grupo
--    no pierde el histórico ni cambian sus recuentos.
--  - Deja todos sus grupos y organizaciones. Lo que tenía pendiente se anula:
--    sus solicitudes e intercambios, sus peticiones para entrar en un grupo y
--    la aprobación delegada en ella.
--  - Si es el único administrador de una organización, antes tiene que
--    nombrar a otro o borrar la organización: ninguna se queda sin dueño.
--  - El registro de auditoría se conserva (plazo legal pendiente, A4).

CREATE FUNCTION app.delete_my_account() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$
DECLARE
  uid uuid := app.current_user_id();
  orphan text;
BEGIN
  IF uid IS NULL OR NOT EXISTS (SELECT 1 FROM users WHERE id = uid) THEN
    RAISE EXCEPTION 'No has iniciado sesión' USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT o.name INTO orphan
    FROM organization_memberships m JOIN organizations o ON o.id = m.organization_id
   WHERE m.user_id = uid AND m.role = 'org_admin'
     AND NOT EXISTS (SELECT 1 FROM organization_memberships x
                      WHERE x.organization_id = m.organization_id AND x.user_id <> uid AND x.role = 'org_admin')
   ORDER BY o.name LIMIT 1;
  IF orphan IS NOT NULL THEN
    RAISE EXCEPTION 'Eres el único administrador de «%». Antes de borrar tu cuenta, nombra a otro administrador de la organización o bórrala.', orphan
      USING ERRCODE = 'object_not_in_prerequisite_state', HINT = 'public';
  END IF;

  -- Lo pendiente se anula (los avisos a los demás salen como siempre).
  UPDATE shift_requests SET status = 'cancelled', resolved_at = now(), resolved_by = uid
   WHERE user_id = uid AND status = 'pending';
  UPDATE shift_swaps SET status = 'cancelled', resolved_at = now(), resolved_by = uid
   WHERE (requester_id = uid OR partner_id = uid) AND status IN ('proposed', 'accepted');
  DELETE FROM group_join_requests WHERE user_id = uid AND status = 'pending';
  UPDATE groups SET approval_delegate_id = NULL WHERE approval_delegate_id = uid;

  -- Deja sus grupos y organizaciones (las filas se quedan para el histórico).
  UPDATE group_memberships SET left_at = now(), role = 'worker' WHERE user_id = uid AND left_at IS NULL;
  UPDATE group_memberships SET role = 'worker' WHERE user_id = uid AND role <> 'worker';
  UPDATE organization_memberships SET role = 'member' WHERE user_id = uid AND role <> 'member';

  -- Datos personales.
  DELETE FROM profiles WHERE user_id = uid;
  DELETE FROM user_photos WHERE user_id = uid;
  DELETE FROM notifications WHERE user_id = uid;
  DELETE FROM auth_verifications
   WHERE identifier IN (SELECT email::text FROM users WHERE id = uid)
      OR identifier LIKE '%' || (SELECT email::text FROM users WHERE id = uid);
  DELETE FROM auth_sessions WHERE user_id = uid;
  DELETE FROM auth_accounts WHERE user_id = uid;
  UPDATE users SET display_name = 'Persona eliminada', email = 'eliminada-' || uid || '@turnos.invalid',
                   email_verified = false, image = NULL, updated_at = now()
   WHERE id = uid;
END
$$;

REVOKE ALL ON FUNCTION app.delete_my_account() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.delete_my_account() TO turnos_app;
