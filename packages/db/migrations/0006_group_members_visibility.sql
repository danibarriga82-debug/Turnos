-- Lista de miembros del grupo (decisión I9).
-- Por defecto todos los miembros del grupo ven quién más está en él; un
-- administrador del grupo o de la organización puede ocultarla a los
-- trabajadores. Cambiar groups ya queda en la auditoría (0002) y solo lo
-- pueden hacer esos administradores (política groups_update de 0003).

ALTER TABLE groups
  ADD COLUMN members_visible_to_workers boolean NOT NULL DEFAULT true;
