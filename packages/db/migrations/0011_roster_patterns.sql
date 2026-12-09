-- Ciclos que se repiten en bucle (decisiones P1 a P4).
--
--  - Un ciclo es una secuencia de turnos y ausencias del grupo, guardada con un
--    nombre para reutilizarla (P4). Ejemplo, 6x6: Mañana, Mañana, Tarde,
--    Tarde, Noche, Noche, Saliente, Libre, Libre, Libre, Libre, Libre.
--  - Se aplica desde un día de inicio hasta un día final (P1) al «Turno del
--    grupo», a una persona o a un empleado ficticio (P3). El día de inicio es
--    el primer paso de la secuencia.
--  - Lo que pone un ciclo queda marcado con origin = 'generated'. Si al
--    aplicarlo hay días cambiados a mano (o puestos por una solicitud), la app
--    avisa de cuántos son y el administrador elige si se respetan o se
--    sustituyen (P2). Lo que había puesto un ciclo anterior se sustituye siempre.

CREATE TABLE roster_patterns (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id  uuid NOT NULL,
  group_id         uuid NOT NULL,
  name             text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 40),
  -- Tipos de turno o ausencia del grupo, en orden. Un día sin nada se indica con «Libre».
  steps            uuid[] NOT NULL CHECK (cardinality(steps) BETWEEN 1 AND 366 AND array_position(steps, NULL) IS NULL),
  created_at       timestamptz NOT NULL DEFAULT now(),
  archived_at      timestamptz,
  FOREIGN KEY (group_id, organization_id) REFERENCES groups (id, organization_id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX roster_patterns_name_idx ON roster_patterns (group_id, lower(btrim(name))) WHERE archived_at IS NULL;

-- Cada paso debe ser un tipo del mismo grupo y en uso.
CREATE FUNCTION app.check_roster_pattern() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM unnest(NEW.steps) AS s(id)
             LEFT JOIN shift_types t ON t.id = s.id
             WHERE t.id IS NULL OR t.group_id <> NEW.group_id OR t.archived_at IS NOT NULL) THEN
    RAISE EXCEPTION 'Algún paso del ciclo no es un turno o ausencia en uso de este grupo'
      USING ERRCODE = 'check_violation', HINT = 'public';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER roster_patterns_check BEFORE INSERT OR UPDATE OF steps ON roster_patterns
  FOR EACH ROW EXECUTE FUNCTION app.check_roster_pattern();
CREATE TRIGGER roster_patterns_fixed_org BEFORE UPDATE ON roster_patterns
  FOR EACH ROW EXECUTE FUNCTION app.forbid_org_change();
CREATE TRIGGER roster_patterns_audit AFTER INSERT OR UPDATE OR DELETE ON roster_patterns
  FOR EACH ROW EXECUTE FUNCTION app.audit_row('id');

ALTER TABLE roster_patterns ENABLE ROW LEVEL SECURITY;
CREATE POLICY roster_patterns_admin ON roster_patterns FOR ALL
  USING (app.is_admin_of_group(group_id)) WITH CHECK (app.is_admin_of_group(group_id));
GRANT SELECT ON roster_patterns TO turnos_app;
GRANT INSERT (organization_id, group_id, name, steps) ON roster_patterns TO turnos_app;
GRANT UPDATE (name, steps, archived_at) ON roster_patterns TO turnos_app;

-- Comprueba a quién se aplica y devuelve el ciclo. Destino: persona
-- (p_user), ficticio (p_placeholder) o, sin ninguno, el «Turno del grupo».
CREATE FUNCTION app.pattern_target(p_pattern uuid, p_user uuid, p_placeholder uuid, p_from date, p_to date)
RETURNS roster_patterns
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$
DECLARE
  pat roster_patterns;
BEGIN
  SELECT * INTO pat FROM roster_patterns WHERE id = p_pattern;
  IF pat.id IS NULL OR NOT app.is_admin_of_group(pat.group_id) THEN
    RAISE EXCEPTION 'Ciclo no encontrado' USING ERRCODE = 'no_data_found', HINT = 'public';
  END IF;
  IF pat.archived_at IS NOT NULL THEN
    RAISE EXCEPTION 'Ese ciclo está retirado' USING ERRCODE = 'object_not_in_prerequisite_state', HINT = 'public';
  END IF;
  IF p_user IS NOT NULL AND p_placeholder IS NOT NULL THEN
    RAISE EXCEPTION 'Elige una persona o un empleado ficticio, no los dos' USING ERRCODE = 'check_violation', HINT = 'public';
  END IF;
  -- Hasta unos tres años de una vez.
  IF p_to < p_from OR p_to - p_from > 1100 THEN
    RAISE EXCEPTION 'El periodo va del día de inicio al final, como mucho unos tres años'
      USING ERRCODE = 'check_violation', HINT = 'public';
  END IF;
  IF p_user IS NOT NULL AND NOT EXISTS (SELECT 1 FROM group_memberships
       WHERE group_id = pat.group_id AND user_id = p_user AND left_at IS NULL) THEN
    RAISE EXCEPTION 'Esa persona no pertenece al grupo' USING ERRCODE = 'check_violation', HINT = 'public';
  END IF;
  IF p_placeholder IS NOT NULL AND NOT EXISTS (SELECT 1 FROM roster_placeholders
       WHERE id = p_placeholder AND group_id = pat.group_id AND archived_at IS NULL) THEN
    RAISE EXCEPTION 'Ese empleado ficticio no es de este grupo o ya está retirado' USING ERRCODE = 'check_violation', HINT = 'public';
  END IF;
  RETURN pat;
END
$$;

-- Días del periodo que ya tienen algo puesto a mano (o por una solicitud) para ese destino (P2).
CREATE FUNCTION app.pattern_conflicts(p_pattern uuid, p_user uuid, p_placeholder uuid, p_from date, p_to date)
RETURNS integer
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$
DECLARE
  pat roster_patterns := app.pattern_target(p_pattern, p_user, p_placeholder, p_from, p_to);
BEGIN
  RETURN (SELECT count(DISTINCT day) FROM roster_assignments
           WHERE group_id = pat.group_id AND day BETWEEN p_from AND p_to AND origin <> 'generated'
             AND user_id IS NOT DISTINCT FROM p_user AND placeholder_id IS NOT DISTINCT FROM p_placeholder);
END
$$;

-- Aplica el ciclo: cada día del periodo recibe el paso que le toca. Devuelve
-- cuántos días se han rellenado. Con p_keep_manual, los días cambiados a mano no se tocan.
CREATE FUNCTION app.apply_pattern(p_pattern uuid, p_user uuid, p_placeholder uuid, p_from date, p_to date, p_keep_manual boolean)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$
DECLARE
  pat roster_patterns := app.pattern_target(p_pattern, p_user, p_placeholder, p_from, p_to);
  filled integer;
BEGIN
  -- Días que se rellenan: todos, o (con p_keep_manual) los que no tienen nada puesto a mano.
  DELETE FROM roster_assignments a
   WHERE a.group_id = pat.group_id AND a.day BETWEEN p_from AND p_to
     AND a.user_id IS NOT DISTINCT FROM p_user AND a.placeholder_id IS NOT DISTINCT FROM p_placeholder
     AND (NOT p_keep_manual OR NOT EXISTS (
       SELECT 1 FROM roster_assignments m
        WHERE m.group_id = pat.group_id AND m.day = a.day AND m.origin <> 'generated'
          AND m.user_id IS NOT DISTINCT FROM p_user AND m.placeholder_id IS NOT DISTINCT FROM p_placeholder));
  -- Tras borrar, los días que siguen ocupados son justo los respetados.
  INSERT INTO roster_assignments (organization_id, group_id, user_id, placeholder_id, day, shift_type_id, origin)
  SELECT pat.organization_id, pat.group_id, p_user, p_placeholder, d::date,
         pat.steps[1 + ((d::date - p_from) % cardinality(pat.steps))], 'generated'
    FROM generate_series(p_from, p_to, interval '1 day') AS d
   WHERE NOT EXISTS (
     SELECT 1 FROM roster_assignments m
      WHERE m.group_id = pat.group_id AND m.day = d::date
        AND m.user_id IS NOT DISTINCT FROM p_user AND m.placeholder_id IS NOT DISTINCT FROM p_placeholder);
  GET DIAGNOSTICS filled = ROW_COUNT;
  RETURN filled;
END
$$;

REVOKE ALL ON FUNCTION app.check_roster_pattern(), app.pattern_target(uuid, uuid, uuid, date, date),
  app.pattern_conflicts(uuid, uuid, uuid, date, date), app.apply_pattern(uuid, uuid, uuid, date, date, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.pattern_conflicts(uuid, uuid, uuid, date, date),
  app.apply_pattern(uuid, uuid, uuid, date, date, boolean) TO turnos_app;
