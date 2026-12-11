-- Normas de reparto: cada parámetro lo activa el administrador (R9, 2026-12-11).
-- Al principio no hay ninguno activo, y lo que no está activo no cuenta.
--
--  - reason: el orden de los permisos (las vacaciones van delante siempre).
--  - weekend, night, weekend_night, other: días librados de cada tipo.
--  - seniority: la antigüedad.
--  - allocation_seniority_first: con días librados y antigüedad a la vez,
--    cuál se mira antes.
--
-- Sustituyen a allocation_rule. Los grupos que ya usaban las normas conservan
-- lo que tenían.

ALTER TABLE groups
  ADD COLUMN allocation_criteria text[] NOT NULL DEFAULT '{}'
    CHECK (allocation_criteria <@ ARRAY['reason', 'weekend', 'night', 'weekend_night', 'other', 'seniority']),
  ADD COLUMN allocation_seniority_first boolean NOT NULL DEFAULT false;

UPDATE groups SET
  allocation_criteria = ARRAY['reason']
    || CASE WHEN allocation_rule <> 'seniority' THEN ARRAY['weekend', 'night', 'weekend_night', 'other'] ELSE '{}'::text[] END
    || CASE WHEN allocation_rule <> 'days_off' THEN ARRAY['seniority'] ELSE '{}'::text[] END,
  allocation_seniority_first = allocation_rule = 'seniority_then_days_off'
 WHERE allocation_enabled;

ALTER TABLE groups DROP COLUMN allocation_rule;
GRANT UPDATE (allocation_criteria, allocation_seniority_first) ON groups TO turnos_app;
