# Decisiones funcionales

Reglas de negocio confirmadas por el propietario del producto. Nada que no esté aquí o en la especificación se implementa sin consultarlo antes.

| Id | Decisión | Fecha |
| --- | --- | --- |
| A1 | Un trabajador puede pertenecer a varios grupos. | 2026-12-07 |
| A2 | Varios administradores por grupo. Existe un administrador de organización por encima de los administradores de grupo. | 2026-12-07 |
| A3 | Cualquiera puede dar de alta una organización desde la app (autoservicio) y queda como su administrador. | 2026-12-07 |
| A4 | Quien deja un grupo conserva su historial personal. El grupo conserva turnos y adjudicaciones. Al borrar la cuenta se eliminan sus datos personales. El plazo legal de conservación está pendiente de asesoría jurídica. | 2026-12-07 |
| G1 | Dos formas de quitar la publicidad: suscripción individual dentro de la app, y plan de empresa (contratado fuera de la app) para toda la plantilla. | 2026-12-07 |
| G2 | Pagar solo quita la publicidad. Todas las funciones son gratuitas para todos. | 2026-12-07 |
| G5 | Habrá panel web para administradores, generado con la misma base de código (Expo para web). | 2026-12-07 |
| G7 | Si una empresa supera los empleados de su plan, nunca se bloquea la entrada. Se avisa al administrador; si en 15 días no sube de plan, los últimos en incorporarse por encima del tramo ven anuncios. No hay subida de plan automática. | 2026-12-07 |
| I1 | Pueden invitar el administrador (jefe) del grupo y las personas a las que el administrador dé ese poder. | 2026-12-08 |
| I2 | Se invita a un grupo, con los permisos básicos de trabajador: ver el calendario, solicitar días y demás acciones propias. Nunca aceptar ni denegar solicitudes. | 2026-12-08 |
| I3 | Los enlaces y códigos QR de invitación no caducan. | 2026-12-08 |
| I4 | Quien entra con una invitación necesita la aprobación de un administrador. | 2026-12-08 |
| I5 | Un mismo enlace de invitación sirve para varias personas (se puede compartir, por ejemplo, en un chat del equipo). Cada grupo tiene un enlace activo. | 2026-12-08 |
| I6 | El administrador puede desactivar el enlace; el siguiente que se pida es uno nuevo. Las solicitudes ya hechas siguen pendientes de aprobación. | 2026-12-08 |
| I7 | Solo los administradores (del grupo y de la organización) aprueban o rechazan a quien pide entrar. Quien solo tiene permiso para invitar no aprueba. | 2026-12-08 |
| I8 | Dan y quitan el permiso de invitar los administradores del grupo y el administrador de la organización. | 2026-12-08 |
| S1 | No se exige verificar el correo para usar la app. | 2026-12-08 |
| S2 | La contraseña tiene entre 8 y 128 caracteres. | 2026-12-08 |
| S3 | La sesión dura 7 días y se renueva con el uso. | 2026-12-08 |

## Supuestos de implementación pendientes de confirmar

| Supuesto | Dónde | Por qué |
| --- | --- | --- |
| Un administrador de grupo tiene también las acciones de trabajador según su modalidad de acceso (puede pedir días si su modalidad es «con solicitudes»). | `packages/domain/src/permissions.ts` | La especificación no dice si el jefe de grupo hace solicitudes ni quién se las aprueba. |
| Solo el administrador de organización crea grupos. | `0003_rls.sql`, `permissions.ts` | En autoservicio, quien crea la organización es el jefe que crea sus grupos. |
| Solo el administrador de organización consulta la auditoría. | `0003_rls.sql` | Se ampliará a administradores de grupo si se decide. |
| Quien vuelve a un grupo que había dejado (A4) entra de nuevo con los permisos básicos de I2, sin el permiso de invitar. | `0005_invitations.sql` | No está decidido qué pasa al volver. |
| A quien se rechaza puede volver a pedir entrar con un enlace activo. | `0005_invitations.sql` | No está decidido si un rechazo es definitivo. |
| Los administradores ven el nombre y el correo de quien pide entrar. | `0005_invitations.sql` | Hace falta para saber a quién aprueban. |
| Solo los administradores ven la lista de miembros del grupo. | `apps/api/src/groups.controller.ts` | La necesitan para dar el permiso de invitar; quién más la ve depende de la visibilidad del calendario colectivo (fase 2). |

## Preguntas abiertas

| Pregunta | Estado |
| --- | --- |
| Recuperar la contraseña e invitar por correo: hace falta un servicio de envío de correo | Sin construir |
