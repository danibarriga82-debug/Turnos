-- Empleados ficticios (2026-12-13):
--  - «Borrar del todo»: quien administra puede borrar un ficticio con todos sus
--    días, también los pasados (por ejemplo, uno creado por error). Sus días se
--    borran con él (ON DELETE CASCADE de roster_assignments).
--  - Al retirarlo, sus días de hoy en adelante se borran (lo hace la API); los
--    pasados se quedan como historial.

GRANT DELETE ON roster_placeholders TO turnos_app;
