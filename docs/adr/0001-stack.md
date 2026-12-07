# ADR 0001: Stack técnico

Estado: aceptada (2026-12-07)

## Decisión

- TypeScript en todo el proyecto, monorepo con pnpm.
- Servidor: Node.js con NestJS, monolito modular.
- Base de datos: PostgreSQL 16.
- App: React Native con Expo para iOS, Android y el panel web de administración.
- Suscripción individual: compras integradas de Apple y Google mediante RevenueCat.
- Plan de empresa: cobro fuera de la app (web, procesador tipo Stripe).
- Publicidad: Google AdMob con consentimiento (formulario de Google, permiso de seguimiento en iOS).

## Motivo

Un solo lenguaje reduce duplicación y coste de mantenimiento. Una web progresiva no admite los SDK de anuncios ni las compras de las tiendas, que el modelo de negocio necesita. El detalle y las alternativas descartadas están en el documento de arquitectura.
