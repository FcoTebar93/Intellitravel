# ADR-0022: Jobs de conocimiento con outbox en PostgreSQL

- Estado: Aceptada
- Fecha: 2026-12-09
- Relacionado: [ADR-0020](./0020-travel-knowledge-base.md), [docs/02-architecture.md](../02-architecture.md)

## Contexto

Construir la KB al crear un viaje o modificar el itinerario no debe bloquear la API. `AGENTS.md` prohíbe Redis y colas tipo Bull sin requisito; la arquitectura ya anticipaba “trabajo asíncrono con estado explícito”.

## Opciones consideradas

1. **Síncrono en el request** — Simple; latencia inaceptable y frágil ante proveedores.
2. **Redis + Bull/BullMQ** — Maduro; infringe la restricción de no introducir Redis/colas.
3. **Transactional outbox + `knowledge_jobs` + poller in-process** — Estado en Postgres; sin Redis; recuperable tras reinicio.

## Decisión

Adoptar la opción 3.

- Misma transacción: mutación de viaje/itinerario + fila en `knowledge_outbox`.
- Worker in-process (Nest) lee outbox, crea `knowledge_builds` / `knowledge_jobs`, ejecuta el builder.
- Estados de build: `pending`, `building`, `completed`, `partially_completed`, `failed`.
- Jobs con `idempotency_key`, `attempts`, `next_retry_at`, backoff y tope de reintentos.
- Un fallo de un proveedor no cancela el resto; el build puede quedar `partially_completed`.
- Sin dead-letter Redis: jobs agotados quedan `failed` con error registrado.

## Consecuencias

### Positivas

- API no bloqueada; consistencia outbox; mock/tests sin infraestructura extra.

### Negativas / trade-offs

- Un solo proceso API; no hay fan-out multi-worker todavía.
- Polling introduce latencia pequeña frente a una cola push.

## Revisión

Si hay múltiples réplicas API o builds muy largos, valorar un worker dedicado (sigue siendo Postgres, sin Redis) o un ADR de cola.
