# Prompt 01 — Implementar el primer slice

Implementa solo el siguiente slice: **crear y recuperar un Trip**.

Antes de editar:
1. Lee `AGENTS.md`, `docs/02-architecture.md`, `docs/03-domain-model.md`, `docs/05-api-contracts.md` y la skill `implement-feature`.
2. Inspecciona la estructura existente.
3. Devuelve un plan breve con archivos a crear/modificar y tests.

Al implementar:
- Añade el schema Zod compartido para crear y devolver Trip.
- Implementa módulo NestJS, caso de uso, persistencia Drizzle y endpoints POST/GET.
- Añade migración Drizzle.
- Implementa una pantalla/formulario mínimo en React solo si la API y su contrato están probados; de lo contrario deja el slice en backend y explica el siguiente paso.
- No añadas autenticación.
- No añadas IA ni proveedores externos en este slice.

Criterios de aceptación:
- Validación de duración 1–7 y enums.
- Persistencia PostgreSQL.
- `POST /api/v1/trips` crea un viaje.
- `GET /api/v1/trips/:tripId` devuelve el viaje.
- 404 y errores de validación tienen formato estable.
- Tests unitarios e integración.
- Lint, typecheck, test y build pasan.

No amplíes alcance por iniciativa propia. Informa de los resultados reales de verificación.
