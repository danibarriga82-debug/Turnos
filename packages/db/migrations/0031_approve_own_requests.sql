-- Quien aprueba, aprueba las de todos (2026-12-13): el administrador acepta o
-- rechaza todas las solicitudes del grupo, también las suyas; y si delega en
-- otra persona, esa persona también, incluidas las suyas. Antes nadie podía
-- resolver sus propias solicitudes.

CREATE OR REPLACE FUNCTION app.resolve_shift_request(p_request uuid, p_approve boolean, p_note text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$
DECLARE
  uid   uuid := app.current_user_id();
  req   shift_requests%ROWTYPE;
  t     shift_types%ROWTYPE;
  both_allowed boolean;
  worked boolean;
  night  boolean;
  d     date;
BEGIN
  SELECT * INTO req FROM shift_requests WHERE id = p_request FOR UPDATE;
  IF NOT FOUND OR uid IS NULL OR NOT app.can_approve_requests(req.group_id) THEN
    RAISE EXCEPTION 'Solicitud no encontrada' USING ERRCODE = 'no_data_found', HINT = 'public';
  END IF;
  IF req.status <> 'pending' THEN
    RAISE EXCEPTION 'La solicitud ya está resuelta' USING ERRCODE = 'object_not_in_prerequisite_state', HINT = 'public';
  END IF;

  IF p_approve THEN
    SELECT * INTO t FROM shift_types WHERE id = req.shift_type_id;
    IF t.archived_at IS NOT NULL THEN
      RAISE EXCEPTION 'Ese turno o ausencia está retirado: no se puede aprobar' USING ERRCODE = 'check_violation', HINT = 'public';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM group_memberships WHERE group_id = req.group_id AND user_id = req.user_id AND left_at IS NULL) THEN
      RAISE EXCEPTION 'Esa persona ya no está en el grupo' USING ERRCODE = 'check_violation', HINT = 'public';
    END IF;
    SELECT shift_and_absence_same_day INTO both_allowed FROM groups WHERE id = req.group_id;
    FOR d IN SELECT generate_series(req.start_day, req.end_day, interval '1 day')::date LOOP
      worked := app.had_shift(req.group_id, req.user_id, d);
      night := app.had_night(req.group_id, req.user_id, d);
      DELETE FROM roster_assignments
       WHERE group_id = req.group_id AND user_id = req.user_id AND day = d
         AND (kind = t.kind OR NOT both_allowed);
      INSERT INTO roster_assignments (organization_id, group_id, user_id, day, shift_type_id, origin, on_work_day, on_night)
      VALUES (req.organization_id, req.group_id, req.user_id, d, req.shift_type_id, 'request',
              worked AND t.kind = 'absence', night AND t.kind = 'absence');
    END LOOP;
  END IF;

  UPDATE shift_requests
     SET status = CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END,
         resolved_at = now(), resolved_by = uid, resolution_note = nullif(btrim(p_note), '')
   WHERE id = p_request;
END
$$;
