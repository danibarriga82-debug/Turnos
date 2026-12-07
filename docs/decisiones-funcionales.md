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

## Supuestos de implementación pendientes de confirmar

| Supuesto | Dónde | Por qué |
| --- | --- | --- |
| Un administrador de grupo tiene también las acciones de trabajador según su modalidad de acceso (puede pedir días si su modalidad es «con solicitudes»). | `packages/domain/src/permissions.ts` | La especificación no dice si el jefe de grupo hace solicitudes ni quién se las aprueba. |
| Solo el administrador de organización crea grupos. | `0003_rls.sql`, `permissions.ts` | En autoservicio, quien crea la organización es el jefe que crea sus grupos. |
| Solo el administrador de organización consulta la auditoría. | `0003_rls.sql` | Se ampliará a administradores de grupo si se decide. |

## Preguntas abiertas de autenticación

La fase 0 usa los valores por defecto de Better Auth en estos puntos. No son decisiones del producto: hay que confirmarlas o cambiarlas.

| Pregunta | Valor actual | Dónde |
| --- | --- | --- |
| ¿Hay que verificar el correo antes de usar la app? | No se exige | `apps/api/src/auth/auth.ts` |
| Longitud de la contraseña | De 8 a 128 caracteres | `apps/api/src/auth/auth.ts` |
| ¿Cuánto dura una sesión sin volver a entrar? | 7 días, renovada con el uso | `apps/api/src/auth/auth.ts` |
| Enlaces de invitación: quién invita, a qué (organización o grupo), con qué papel y cuánto caducan | Sin construir | Pendiente |
| Recuperar la contraseña: hace falta un servicio de envío de correo | Sin construir | Pendiente |
