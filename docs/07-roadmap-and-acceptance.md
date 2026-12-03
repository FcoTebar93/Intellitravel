# 07 — Roadmap y definición de terminado

## Milestone 0 — Repositorio y entorno

- Monorepo pnpm.
- `apps/api`, `apps/web`, `packages/contracts`.
- TypeScript strict, lint, format y scripts comunes.
- Docker Compose con PostgreSQL.
- Health endpoint.
- CI ejecuta lint, typecheck, test y build.

**Aceptación:** un clon limpio se instala y valida con instrucciones documentadas.

## Milestone 1 — Dominio y persistencia

- Drizzle schema y primera migración.
- Trip CRUD.
- Contratos Zod.
- Tests unitarios e integración del repositorio.

**Aceptación:** crear y recuperar un viaje desde API y UI básica.

## Milestone 2 — Lugares y mapa

- Interfaces `GeocodingProvider`, `PlacesProvider`, `RoutingProvider`.
- Fixtures mock de ciudad y lugares.
- Implementación OSM opcional bajo límites.
- MapLibre con pins y selección de paradas.

**Aceptación:** mapa y lugar se renderizan desde datos normalizados, sin conocer el proveedor.

## Milestone 3 — Planificador

- `MockLlmProvider`.
- Generación de propuesta estructurada.
- Validación de IDs.
- Optimización de orden pequeña y determinista.
- Cálculo de rutas y estimaciones.
- Versionado de itinerario.

**Aceptación:** generar y revisar un itinerario de ejemplo completo sin clave externa.

## Milestone 4 — Asistente contextual

- Conversaciones ligadas a un viaje.
- Preguntas sobre lugar seleccionado.
- Fuentes y límites de conocimiento.
- Gemini opcional tras el proveedor mock.

**Aceptación:** pregunta sobre lugar responde con contexto y no inventa datos ausentes.

## Milestone 5 — UX y portfolio

- Estados de error y loading.
- Responsive.
- Datos de demo y modo demo.
- README con arquitectura, decisiones, capturas y pasos de ejecución.
- Tests end-to-end del flujo principal.

**Aceptación:** una persona reclutadora puede ejecutar el demo siguiendo el README sin tener que configurar una API de pago.

## Milestone 6 — Profesionalización (post-MVP)

Detalle y casillas en [11-professionalization-backlog.md](./11-professionalization-backlog.md). Resumen:

- **P0:** modo demo solo lectura ([ADR-0011](./adr/0011-demo-read-only-mode.md)), rate limit inbound, E2E en CI, material demo.
- **P1:** historial de chat, edición visual de itinerario, cancelación de requests, lista de viajes, mobile UX.
- **P2–P4:** confianza en datos, ops/producción (auth, Docker, deploy) y polish.

**Aceptación P0:** una demo pública no acepta escrituras anónimas; CI ejecuta E2E mock.

## Definition of Done para cada feature

- Requisito y criterios de aceptación identificados.
- Plan de cambios antes de editar.
- Tipos/contratos actualizados.
- Validaciones en el límite del sistema.
- Tests relevantes añadidos o actualizados.
- Lint, typecheck, tests y build ejecutados según alcance.
- Documentación/ADR actualizado si cambia una decisión.
- No hay secretos, logs sensibles o datos inventados.
- La respuesta final distingue lo implementado de lo pendiente.
