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
| I9 | Todos los miembros del grupo ven quiénes son los demás miembros. Un administrador del grupo o de la organización puede ocultar la lista a los trabajadores; entonces solo la ven los administradores. | 2026-12-08 |
| I10 | Quien deja un grupo solo vuelve como cualquier persona nueva: pide entrar con un enlace activo (le sirve el mismo que ya tenía) y un administrador tiene que aprobarlo. Vuelve con los permisos básicos de I2, sin el permiso de invitar. | 2026-12-08 |
| I11 | A quien se rechaza puede volver a pedir entrar mientras el enlace siga activo. | 2026-12-08 |
| I12 | Los administradores ven el nombre y el correo de quien pide entrar. | 2026-12-08 |
| S1 | No se exige verificar el correo para usar la app. | 2026-12-08 |
| S2 | La contraseña tiene entre 8 y 128 caracteres. | 2026-12-08 |
| S3 | La sesión dura 7 días y se renueva con el uso. | 2026-12-08 |
| S4 | Quien olvida la contraseña la recupera con un correo enviado desde una cuenta de Gmail de la app. | 2026-12-08 |
| I13 | No hay invitaciones por correo: el enlace y el QR se comparten por el medio que se quiera (WhatsApp, correo...). | 2026-12-08 |

## Supuestos de implementación pendientes de confirmar

| Supuesto | Dónde | Por qué |
| --- | --- | --- |
| Un administrador de grupo tiene también las acciones de trabajador según su modalidad de acceso (puede pedir días si su modalidad es «con solicitudes»). | `packages/domain/src/permissions.ts` | La especificación no dice si el jefe de grupo hace solicitudes ni quién se las aprueba. |
| Solo el administrador de organización crea grupos. | `0003_rls.sql`, `permissions.ts` | En autoservicio, quien crea la organización es el jefe que crea sus grupos. |
| Solo el administrador de organización consulta la auditoría. | `0003_rls.sql` | Se ampliará a administradores de grupo si se decide. |
| En la lista de miembros (I9), los trabajadores ven el nombre y el papel (administrador o trabajador) de cada miembro; el correo solo lo ven los administradores. | `apps/api/src/groups.controller.ts` | Mostrar el correo de cada compañero a todos no está decidido; es un dato personal. |
| El administrador de la organización gestiona todos los grupos sin aparecer en su lista de miembros, salvo que también sea miembro del grupo. | `apps/api/src/groups.controller.ts` | La lista muestra a quienes pertenecen al grupo. |
| Recuperar la contraseña (S4): el correo lleva un código de 6 cifras que caduca a los 10 minutos y admite 3 intentos. | `apps/api/src/auth/auth.ts` | Un código se escribe en la app; un enlace necesitaría un dominio propio para abrirla. |
| Al cambiar la contraseña con el código se cierran las sesiones abiertas en todos los teléfonos. | `apps/api/src/auth/auth.ts` | Si alguien conocía la contraseña antigua, deja de tener acceso. |
| Pedir el código con un correo sin cuenta responde lo mismo que con uno que la tiene, sin enviar nada. | Better Auth | No revela quién está registrado. |

## Preguntas abiertas

| Pregunta | Estado |
| --- | --- |
| Correo para recuperar la contraseña (S4): crear la cuenta de Gmail de la app y su contraseña de aplicación | Pendiente del propietario. Mientras no esté, en desarrollo el código se escribe en la consola de la API |
