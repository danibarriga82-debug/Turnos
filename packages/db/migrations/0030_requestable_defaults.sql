-- Qué se puede pedir al empezar (2026-12-13): en los grupos nuevos,
-- Vacaciones y Asuntos propios se pueden pedir desde el principio. Libre,
-- Saliente y Baja médica no se piden. Los grupos que ya existen se quedan
-- como estaban: lo decide su administrador.

CREATE OR REPLACE FUNCTION app.add_default_shift_types(p_group uuid, p_org uuid) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public, app
AS $$
  INSERT INTO shift_types (organization_id, group_id, kind, name, color, is_health, system_key, sort_order, is_night, requestable)
  VALUES
    (p_org, p_group, 'shift',   'Mañana',          '#f9a825', false, NULL,         10, false, false),
    (p_org, p_group, 'shift',   'Tarde',           '#1e88e5', false, NULL,         20, false, false),
    (p_org, p_group, 'shift',   'Noche',           '#5e35b1', false, NULL,         30, true,  false),
    (p_org, p_group, 'absence', 'Libre',           '#9e9e9e', false, 'free',       10, false, false),
    (p_org, p_group, 'absence', 'Saliente',        '#546e7a', false, 'post_night', 15, false, false),
    (p_org, p_group, 'absence', 'Vacaciones',      '#43a047', false, 'vacation',   20, false, true),
    (p_org, p_group, 'absence', 'Asuntos propios', '#00897b', false, 'personal',   30, false, true),
    (p_org, p_group, 'absence', 'Baja médica',     '#e53935', true,  'sick_leave', 40, false, false)
$$;
