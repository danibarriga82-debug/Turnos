-- Control de descansos y horas trabajadas (decisión B2).
--
--  - Opcional por grupo y apagado al principio. Solo cuenta los turnos con
--    horas.
--  - Si el cuadrante no deja el descanso mínimo entre dos turnos o pasa del
--    máximo de horas de una semana (de lunes a domingo), la app avisa al
--    administrador, pero le deja guardarlo. Los avisos los calcula la API.
--  - Valores propuestos: 12 horas de descanso y 40 horas por semana (Estatuto
--    de los Trabajadores, art. 34); cada grupo puede cambiarlos.

ALTER TABLE groups
  ADD COLUMN rest_check_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN min_rest_hours     numeric(4, 1) NOT NULL DEFAULT 12 CHECK (min_rest_hours BETWEEN 0 AND 48),
  ADD COLUMN max_week_hours     numeric(4, 1) NOT NULL DEFAULT 40 CHECK (max_week_hours BETWEEN 1 AND 168);
