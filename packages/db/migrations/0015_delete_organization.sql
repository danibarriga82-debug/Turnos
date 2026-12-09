-- Borrar una organización (decisión A6).
--
--  - Solo su administrador. Se borra con todo lo suyo: miembros, grupos y,
--    con ellos, cuadrantes, turnos, ciclos, festivos e invitaciones (todas
--    las tablas cuelgan de la organización con ON DELETE CASCADE).
--  - El registro de auditoría se conserva: no tiene clave ajena y no se
--    puede borrar.

GRANT DELETE ON organizations TO turnos_app;

CREATE POLICY organizations_delete ON organizations FOR DELETE
  USING (app.is_org_admin(id));
