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
| B1 | Cada turno tiene un nombre (Mañana, Tarde, Noche...). Las horas de inicio y fin son opcionales: cada grupo decide si sus turnos las llevan. Con horas, un turno puede terminar al día siguiente (Noche 22:00–7:00). Cada grupo define sus propios tipos de turno; no hay una lista común de la organización. | 2026-12-09 |
| B2 | Control de descansos y horas trabajadas, opcional por grupo y solo para turnos con horas. Si el cuadrante lo incumple, la app avisa al administrador pero le deja guardarlo. Valores propuestos: 12 horas de descanso mínimo entre turnos y 40 horas como máximo por semana (Estatuto de los Trabajadores, art. 34); cada grupo puede cambiarlos. | 2026-12-09 |
| T1 | Un grupo nuevo empieza con los turnos típicos Mañana, Tarde y Noche (sin horas). Su administrador puede cambiarlos, quitarlos y añadir otros. | 2026-12-09 |
| T2 | La app trae una lista fija de ausencias: Libre, Vacaciones, Asuntos propios y Baja médica. Cada grupo puede modificarla y ampliarla. Cada tipo de ausencia indica si es de salud (Baja médica lo es), para cumplir F1. | 2026-12-09 |
| C1 | En el cuadrante, normalmente cada persona tiene un turno al día, pero debe poder tener horario partido algunos días (por ejemplo, 4 h de mañana y 4 h de tarde con 2 o 3 h de descanso entre medias) y otros no. Se resuelve con un tipo de turno de dos tramos (por ejemplo, Partido 08:00–12:00 y 15:00–19:00): cada día sigue teniendo un solo turno. | 2026-12-09 |
| C2 | Un día sin nada asignado cuenta como Libre. | 2026-12-09 |
| C3 | Los cambios del cuadrante los ven los trabajadores al momento; no hay borrador ni publicación. | 2026-12-09 |
| C4 | Por norma, un día es de trabajo o de ausencia. El administrador del grupo puede activar un ajuste (apagado al principio) para que en su grupo un día tenga a la vez un turno y una ausencia (por ejemplo, asuntos propios por la mañana y trabajo de tarde). | 2026-12-09 |
| C5 | Al crear un grupo, los trabajadores ven el cuadrante de todo el grupo (con lo que permita F1). El administrador puede ocultarlo para que cada uno vea solo el suyo. | 2026-12-09 |
| V1 | El cuadrante se puede ver por semana, por mes y por año, tanto «Mi cuadrante» como el del grupo. (Petición añadida; la especificación solo pedía la vista mensual.) | 2026-12-09 |
| V2 | La semana del grupo se ve como una tabla: una fila por persona y 7 columnas anchas (L a D con su fecha), con el color y la abreviatura del turno en cada casilla. | 2026-12-09 |
| T3 | «Saliente» (el día después de las noches) se añade a la lista fija de ausencias de la app, como día de descanso. | 2026-12-09 |
| P1 | Ciclos (fase 3): el administrador define una secuencia de turnos y ausencias que se repite (por ejemplo, 6x6: Mañana, Mañana, Tarde, Tarde, Noche, Noche, Saliente y 5 Libres), elige el día de inicio y hasta cuándo se aplica, y la app rellena el cuadrante. El ciclo y su día de inicio son los mismos para todo el grupo. Lo generado se puede cambiar a mano después. (Pregunta B4.) | 2026-12-09 |
| P2 | Si al volver a aplicar un ciclo hay días cambiados a mano, la app avisa de cuántos son y el administrador elige si se respetan o se sustituyen. (Pregunta B5.) | 2026-12-09 |
| P3 | En «mismo turno para todos» el ciclo se aplica al «Turno del grupo». En «turnos distintos» se puede aplicar a una persona o a un empleado ficticio concreto, cada uno con su propio día de inicio (por ejemplo, el 6x6 a «Empleado 1» desde el día 1 y a «Empleado 2» desde el día 4). Amplía P1. | 2026-12-09 |
| P4 | Los ciclos se guardan en el grupo con un nombre («6x6», «5x2»...) para reutilizarlos. | 2026-12-09 |
| O1 | El administrador puede organizar el cuadrante aunque el grupo aún no tenga miembros, para que esté en marcha cuando entren los empleados. | 2026-12-09 |
| O2 | Cada grupo elige cómo se organiza: «mismo turno para todos» (el administrador pone el turno de cada día del grupo y se aplica automáticamente a todos los miembros, también a los que entren después) o «turnos distintos» (el administrador asigna a cada persona). | 2026-12-09 |
| O3 | En «mismo turno para todos», a una persona se le puede poner algo distinto un día concreto (vacaciones, otro turno...): ese día pasa a ser suyo y el resto sigue con el turno del grupo. | 2026-12-09 |
| O4 | El administrador puede simular el cuadrante con los empleados ficticios que quiera. Cuando entra un empleado real, sustituye a uno ficticio y hereda sus turnos desde la fecha que elija el administrador. | 2026-12-09 |
| O5 | Los empleados ficticios solo los ve el administrador; los trabajadores no los ven en el cuadrante. | 2026-12-09 |
| F1 | Cuando alguien no trabaja un día, los compañeros ven «Libre». El administrador puede cambiarlo para que vean el motivo (vacaciones, asuntos propios...), salvo las bajas médicas, que siempre salen como «Libre» para los compañeros. | 2026-12-09 |
| F3 | Para empezar, solo España y en español: fechas en formato español y festivos de España. La app se prepara para añadir idiomas y países más adelante. | 2026-12-09 |
| H1 | Festivos: ajuste del grupo «Marcar los festivos», apagado al principio (en ciclos fijos se trabaja igual). Si se activa, el festivo no cambia el cuadrante ni hace libre el día: solo se marca el número del día en rojo y se ve su nombre. El grupo elige su comunidad autónoma (festivos nacionales y autonómicos) y el administrador añade a mano los locales. Amplía F3. | 2026-12-09 |
| V3 | En las casillas del cuadrante, cada turno o ausencia lleva una abreviatura de dos letras. Si dos coinciden dentro del grupo, esas pasan a tres letras para distinguirlas sin depender del color (por ejemplo, «Mañ» y «Man»; «APr» y «APe»). | 2026-12-09 |
| H2 | Panel web: la misma app se abre en el navegador del ordenador (Expo para web), con las mismas pantallas adaptadas a pantalla grande. Lo que se añada sale a la vez en el móvil y en la web. | 2026-12-10 |
| A5 | Borrar un grupo: solo el administrador de la organización, desde la pantalla del grupo y tras un aviso. Se borra todo lo del grupo (cuadrante, turnos y ausencias, ciclos, festivos e invitaciones) y no se puede deshacer; queda el registro de auditoría. | 2026-12-09 |
| A6 | Borrar una organización: solo su administrador, desde la pantalla de la organización y tras un aviso. Se borra con sus miembros, sus grupos y todo lo de ellos, y no se puede deshacer; queda el registro de auditoría. | 2026-12-09 |
| R1 | Solicitudes (fase 4): los trabajadores piden días libres por los motivos que el administrador permite en su grupo, entre las ausencias generales (vacaciones, asuntos propios, bajas...) y las que añada él. No se piden cambios de turno (ver R5). El intercambio de turno con un compañero es otra opción que el administrador activa o no. | 2026-12-09 |
| R2 | Aprueban las solicitudes los administradores del grupo. El administrador puede activar una delegación y elegir a un responsable que apruebe en su lugar (bajas, vacaciones...). Nadie aprueba sus propias solicitudes: las de un administrador las aprueba otro administrador, el responsable delegado o el administrador de la organización. | 2026-12-09 |
| R3 | Saldos: cada grupo fija los días al año de cada ausencia (por ejemplo, 22 de vacaciones y 3 de asuntos propios) y puede ajustarlos a una persona concreta. La app descuenta lo aprobado y muestra lo que queda. | 2026-12-09 |
| R4 | Qué días descuenta una ausencia: cada grupo elige entre solo los días que a la persona le tocaba trabajar o todos los días naturales. | 2026-12-09 |
| R5 | Las solicitudes son solo de días libres (ausencias). Se quita pedir un turno concreto. | 2026-12-10 |
| R6 | Cada grupo tiene un límite de personas que pueden librar el mismo día. Si las solicitudes de un día lo superan, se avisa al administrador. El límite no bloquea: el administrador puede aceptar a más personas aunque se pase. | 2026-12-10 |
| R7 | El administrador elige si los miembros del grupo ven quién ha pedido cada día. | 2026-12-10 |
| R8 | Reparto: cuando un día tiene más solicitudes que plazas, el administrador puede activar las normas de reparto para ver a quién le correspondería. La app ordena a quienes lo pidieron y marca a quién le tocaría, pero decide el administrador. | 2026-12-10 |
| R9 | Normas de reparto: primero el motivo, y las vacaciones anuales siempre van por delante del resto de permisos. El orden de los demás permisos lo pone el administrador, que puede igualar varios para que valgan lo mismo (2026-12-11). Entre quienes piden por el mismo motivo o por motivos igualados, tiene preferencia quien ha librado menos días del mismo tipo que el pedido: fin de semana, noche, noche de fin de semana o resto de días. La antigüedad es otro criterio: se puede añadir a los anteriores o usarse sola. Cada parámetro (orden de permisos, cada tipo de día librado y antigüedad) lo activa el administrador; lo que no está activo no cuenta (2026-12-11). | 2026-12-10 |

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
| Los turnos y ausencias no se borran: se retiran. Dejan de ofrecerse, pero los días que ya los tienen no cambian, y se pueden volver a activar. | `0007_shift_types.sql` | Borrarlos dejaría huecos en cuadrantes pasados. |
| Las cuatro ausencias de la lista fija (T2) se pueden renombrar y cambiar de color, pero no retirar. | `0007_shift_types.sql` | Son la base común que trae la app. |
| Dentro de un grupo, dos turnos o ausencias en uso no pueden llamarse igual. | `0007_shift_types.sql` | Evita confundirlos en el cuadrante. |
| Los turnos y ausencias los configuran los administradores del grupo o de la organización; todos los miembros del grupo los ven. | `0007_shift_types.sql`, `shift-types.controller.ts` | Hacen falta para leer el cuadrante. |
| Cada turno o ausencia tiene un color, elegido de una paleta de 24. | app móvil | Diferenciación visual del cuadrante (especificación, módulo Cuadrante). |
| En el cuadrante, cada casilla muestra una abreviatura automática del nombre: las dos primeras letras (Mañana → «Ma») o las iniciales si son dos palabras (Asuntos propios → «AP»). | app móvil | Las casillas son pequeñas; no se pide escribir una abreviatura. |
| Si el cuadrante colectivo está visible (C5), se ven los nombres de los compañeros aunque el administrador haya ocultado la lista de miembros (I9). | `apps/api/src/roster.controller.ts` | Un cuadrante colectivo sin nombres no sirve. |
| El cuadrante lo cambian los administradores del grupo y de la organización. Quien deja el grupo ya no aparece en el cuadrante, pero sus días pasados se conservan. | `0008_roster.sql` | Mismo criterio que el resto de la configuración del grupo. |
| El horario partido tiene como máximo dos tramos. | `0008_roster.sql` | Cubre el caso descrito en C1 (mañana y tarde con descanso). |
| La semana va de lunes a domingo. En la vista anual, las casillas son demasiado pequeñas para tocarlas: se toca un mes para abrirlo en grande y editarlo allí. | app móvil | Formato español (F3) y tamaño de la pantalla del móvil. |
| Si un grupo ya tenía una ausencia llamada «Saliente», esa pasa a ser la de la lista fija (T3); si el nombre lo usaba un turno, no se añade otra. | `0009_post_night.sql` | Evita duplicados y choques de nombre. |
| Un grupo nuevo empieza en «turnos distintos» (O2); el administrador lo cambia cuando quiera. Al cambiar de modo no se borra nada: el turno del grupo y lo puesto a cada persona se conservan. | `0010_roster_planning.sql` | Es como funcionaba el cuadrante hasta ahora. |
| Al sustituir a un ficticio, lo que tuviera el empleado real en esos días se cambia por lo del ficticio; los días anteriores a la fecha se quedan en el ficticio como historial, y el ficticio queda retirado. | `0010_roster_planning.sql` | «Hereda sus turnos» (O4) sin perder el historial. |
| Un ficticio retirado a mano conserva sus días ya puestos como historial y ya no se le pueden poner más. | `0010_roster_planning.sql` | Nunca se borra el pasado del cuadrante. |
| En «mismo turno para todos», los empleados ficticios en uso también reciben el turno del grupo (como los miembros reales); lo que se le pone a uno un día manda ese día. | `0012_shared_placeholders.sql` | Petición del propietario (2026-12-09): ver el ciclo en cada empleado mientras se prepara el cuadrante. |
| Los festivos nacionales y autonómicos salen de la relación anual del BOE (2026: BOE-A-2025-21667; 2027: BOE-A-2026-21254), guardada en la API. Hay que añadir cada año el siguiente, que el BOE publica en octubre. | `apps/api/src/holidays-es.ts` | Es la fuente oficial; las comunidades cambian sus festivos cada año. |
| Sin comunidad elegida, solo se marcan los festivos comunes a toda España. | `apps/api/src/holidays-es.ts` | No se adivina la comunidad. |
| Los festivos insulares de Canarias y el del Valle de Arán no vienen en la tabla del BOE: se añaden como festivos locales. | `apps/api/src/holidays-es.ts` | Dependen de la isla o del territorio, como los locales. |
| Los festivos los configuran los administradores del grupo; los ven todos sus miembros. Un día tiene como mucho un festivo local. | `0013_holidays.sql` | Mismo criterio que el resto de la configuración del grupo. |
| Las abreviaturas se calculan con todos los tipos del grupo, también los retirados (siguen en cuadrantes pasados). Si chocan, la de tres letras se busca en este orden: iniciales y la siguiente letra de la segunda palabra («APr»), o las tres primeras letras («Mañ»); si no queda ninguna libre, un número («Ma2»). El orden de la lista de tipos decide quién se queda la primera opción. | `apps/api/src/abbreviations.ts` | Que se entiendan y se lean igual en todas las pantallas. |
| B2: el control está apagado al principio en cada grupo, y los avisos solo los ve quien cambia el cuadrante. | `0014_rest_check.sql`, `roster.controller.ts` | Es una ayuda para planificar. |
| B2: cada turno cuenta entero en la semana del día en que empieza (una noche de domingo cuenta en esa semana). El horario partido suma sus dos tramos, y el descanso entre los dos tramos no se avisa. Las ausencias y los turnos sin horas ni suman ni cortan el descanso. | `apps/api/src/rest-check.ts` | Criterio sencillo y predecible. |
| B2: los límites admiten medias horas (por ejemplo, 7,5): descanso de 0 a 48 h y de 1 a 168 h por semana. | `0014_rest_check.sql` | Margen suficiente para cualquier convenio. |
| B2: al guardar un día, si queda un aviso, la app lo muestra en ese momento; además, en el cuadrante se marcan los días con un «!» naranja y debajo sale la lista de avisos del periodo. También se avisa del «Turno del grupo» y de los empleados ficticios. | app móvil | El administrador lo ve al planificar, no después. |
| H2: en el navegador la sesión es una cookie que guarda el propio navegador y que la página no puede leer; en el teléfono sigue en el llavero. | `apps/mobile/src/auth-client.web.ts` | Es lo seguro en web: un script de la página no puede robar la sesión. |
| H2: la API solo acepta llamadas con sesión desde las direcciones del panel web (`WEB_ORIGINS`; en desarrollo, el puerto 8081 de este ordenador). Las demás webs no pueden usarla ni iniciar sesión. | `apps/api/src/app.ts`, `apps/api/src/config.ts` | Evita que otra web actúe con la sesión de alguien. |
| H2: en el navegador, los avisos y las preguntas usan las ventanas del propio navegador; con varias opciones, se pregunta por cada una por orden. «Compartir enlace» copia el mensaje si el ordenador no puede compartir. | `apps/mobile/src/alert.ts`, `invite.tsx` | En web, `Alert` de React Native no muestra nada. |
| H2: en pantallas grandes el contenido no pasa de 960 px de ancho y va centrado. | `apps/mobile/src/styles.ts` | Que se lea bien sin estirarse de lado a lado. |
| R1: al principio no se puede pedir nada; el administrador activa «Los trabajadores lo pueden pedir» en cada turno o ausencia. No se pueden pedir días pasados, ni más de un año de una vez, ni días que ya están en otra solicitud pendiente propia. Quien pide puede anular su solicitud mientras está pendiente. | `packages/db/migrations/0016_shift_requests.sql` | Que nadie pida nada que el grupo no ofrece; evitar solicitudes duplicadas. |
| R1: al aprobar, el cuadrante de esa persona cambia esos días. Se sustituye lo del mismo tipo (turno o ausencia) y, si el grupo no permite turno y ausencia el mismo día (C4), también lo otro. Con «mismo turno para todos», ese día deja de heredar el turno del grupo solo esa persona. | `0016_shift_requests.sql` | Lo aprobado manda sobre lo planificado, y solo para quien lo pidió. |
| R2: el responsable delegado se elige entre los trabajadores del grupo; aprueba mientras la delegación esté activada y siga en el grupo. Al aprobar o rechazar se puede dejar un comentario. | `apps/api/src/requests.controller.ts` | Lo que pidió el propietario: cubrir al administrador cuando no está. |
| R6: el límite cuenta las ausencias ya puestas en el cuadrante y las solicitudes pendientes. Las ausencias de salud, Libre y Saliente no cuentan. | `packages/db/migrations/0018_request_limits.sql` | No son permisos que se elijan. |
| R7: la visibilidad empieza apagada. A los compañeros no se les muestra el motivo de una baja médica. | `0018_request_limits.sql` | Es un dato de salud. |
| R9: un día es «de noche» si la persona tenía ese día un turno marcado como de noche («Noche» lo está al principio). Los festivos cuentan como fin de semana. Lo librado se cuenta en el año del día pedido, por tipo de día. Sin fecha de antigüedad cuenta la de entrada en el grupo. Sin activar el orden de permisos, las vacaciones siguen delante. Un tipo de día solo se compara si está activo para todos los que empatan en el motivo; si las noches de fin de semana no están activas, cuentan como fin de semana o, si no, como noche. Si todo empata, la app lo dice y no elige. | `packages/db/migrations/0019_allocation.sql`, `0020_allocation_criteria.sql`, `apps/api/src/allocation.ts` | Es lo más sencillo de explicar. |
| R3: los saldos van por año natural (de enero a diciembre). Lo usado sale del cuadrante, tanto lo aprobado en solicitudes como lo puesto a mano. Lo pedido y aún pendiente también se resta, para que no se pida dos veces lo mismo. Si una solicitud supera el saldo, se avisa a quien pide y a quien aprueba, pero no se bloquea. | `packages/db/migrations/0017_balances.sql`, `apps/api/src/balances.controller.ts` | El propietario no pidió bloquear; quien aprueba decide. |
| R3: el ajuste de días a una persona es para un año concreto (por ejemplo, alguien que entra a mitad de año). | `0017_balances.sql` | Cada año puede ser distinto. |
| R4: en «días de trabajo», un día cuenta si al ponerle la ausencia la persona tenía turno ese día, suyo o el del grupo. Al principio se cuentan días de trabajo. | `0017_balances.sql` | Es lo que pidió el propietario: los días libres no gastan saldo. |
| H2: la página web se marca en español y «no traducir». | `apps/mobile/src/app/_layout.tsx` | Si no, el navegador la cree en inglés y la traduce: «Ta» (Tarde) salía como «thank». |
| En el mes, el número de un festivo va en blanco sobre rojo para que se lea sobre el color de cualquier turno; en la semana y en las tablas, en rojo. Debajo del cuadrante se listan los festivos del periodo. | app móvil | El día ya está pintado del color del turno. |
| Un ciclo se aplica como mucho a unos tres años de una vez; por defecto, del día de hoy a un año después. El primer día elegido empieza por el primer paso del ciclo. | `0011_roster_patterns.sql` | Límite técnico razonable; se puede volver a aplicar para seguir. |
| Lo que puso un ciclo anterior se sustituye siempre al aplicar otro; solo se pregunta por los días puestos a mano (o por una solicitud). | `0011_roster_patterns.sql` | P2 habla de los cambios a mano. |
| Los ciclos solo los ven y gestionan los administradores. Retirar un ciclo no cambia lo que ya puso en el cuadrante. | `0011_roster_patterns.sql` | Nunca se borra el pasado del cuadrante. |

## Preguntas abiertas

| Pregunta | Estado |
| --- | --- |
| Correo para recuperar la contraseña (S4) | Resuelta el 2026-12-08: cuenta de Gmail de la app creada y probada |
