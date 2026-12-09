-- «Saliente» entra en la lista fija de ausencias (decisión T3): el día
-- después de las noches, de descanso. Como las demás de la lista fija, se
-- puede renombrar y cambiar de color, pero no retirar.

ALTER TABLE shift_types DROP CONSTRAINT shift_types_system_key_check;
ALTER TABLE shift_types ADD CONSTRAINT shift_types_system_key_check
  CHECK (system_key IN ('free', 'post_night', 'vacation', 'personal', 'sick_leave'));

-- Los grupos nuevos nacen con él.
CREATE OR REPLACE FUNCTION app.add_default_shift_types(p_group uuid, p_org uuid) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$
  INSERT INTO shift_types (organization_id, group_id, kind, name, color, is_health, system_key, sort_order)
  VALUES
    (p_org, p_group, 'shift',   'Mañana',          '#f9a825', false, NULL,         10),
    (p_org, p_group, 'shift',   'Tarde',           '#1e88e5', false, NULL,         20),
    (p_org, p_group, 'shift',   'Noche',           '#5e35b1', false, NULL,         30),
    (p_org, p_group, 'absence', 'Libre',           '#9e9e9e', false, 'free',       10),
    (p_org, p_group, 'absence', 'Saliente',        '#546e7a', false, 'post_night', 15),
    (p_org, p_group, 'absence', 'Vacaciones',      '#43a047', false, 'vacation',   20),
    (p_org, p_group, 'absence', 'Asuntos propios', '#00897b', false, 'personal',   30),
    (p_org, p_group, 'absence', 'Baja médica',     '#e53935', true,  'sick_leave', 40)
$$;

-- Grupos que ya existían: si ya tenían una ausencia llamada «Saliente», esa
-- pasa a ser la de la lista fija; si no, se añade.
UPDATE shift_types t SET system_key = 'post_night'
 WHERE t.kind = 'absence' AND t.archived_at IS NULL AND lower(btrim(t.name)) = 'saliente'
   AND NOT EXISTS (SELECT 1 FROM shift_types o WHERE o.group_id = t.group_id AND o.system_key = 'post_night');

INSERT INTO shift_types (organization_id, group_id, kind, name, color, is_health, system_key, sort_order)
SELECT g.organization_id, g.id, 'absence', 'Saliente', '#546e7a', false, 'post_night', 15
  FROM groups g
 WHERE NOT EXISTS (SELECT 1 FROM shift_types t WHERE t.group_id = g.id AND t.system_key = 'post_night')
   -- Si el nombre ya lo usa un turno del grupo, no se añade (evita el choque de nombres).
   AND NOT EXISTS (SELECT 1 FROM shift_types t WHERE t.group_id = g.id AND t.archived_at IS NULL
                     AND lower(btrim(t.name)) = 'saliente');
