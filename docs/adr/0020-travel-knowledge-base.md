# ADR-0020: Travel Knowledge Base persistente por viaje

- Estado: Aceptada
- Fecha: 2026-12-09
- Relacionado: [13-travel-knowledge-base-audit.md](../13-travel-knowledge-base-audit.md), ADR-0021, ADR-0022, ADR-0023

## Contexto

El agente obtiene hechos en el turno (Wikipedia, web del POI, packs Kioto) sin persistir un corpus por viaje. Eso obliga a reconsultar proveedores, impide trazabilidad temporal y acopla la demo a fixtures hardcodeados. Se necesita una base de conocimiento por viaje generada al crear/actualizar el itinerario y consultable por el agente.

## Opciones consideradas

1. **Mantener solo enriquecimiento online + packs** — Simple; no cumple persistencia ni actualización incremental.
2. **Vector DB / microservicio KB externo** — Prohibido sin requisito; coste y complejidad.
3. **KB en PostgreSQL dentro del monolito** — Tablas propias, builder async, retrieval híbrido; reutiliza Drizzle y puertos existentes.

## Decisión

Adoptar la opción 3.

- Módulo Nest `knowledge/` con dominio, application, infrastructure y presentation.
- Tablas: `knowledge_entities`, `trip_knowledge`, `knowledge_sources`, `knowledge_documents`, `knowledge_chunks`, `knowledge_builds`, `knowledge_jobs`, `knowledge_outbox`.
- Reutilizar `trips`, `places`, `itinerary_stops` (no crear `trip_places`).
- Cada documento conserva `source_id`, `retrieved_at`, `last_verified_at`, `expires_at`.
- El agente consulta la KB primero; si es insuficiente, puede investigar (ADR-0021) y opcionalmente persistir.
- Mocks y topic packs solo en tests / providers mock explícitos; nunca como fallback silencioso en producción.
- `knowledge_claims` queda fuera de este corte.

## Consecuencias

### Positivas

- Conocimiento reutilizable entre turnos sin reconstruir el viaje.
- Aislamiento por `trip_id` y entidades globales compartibles.
- Trazabilidad de procedencia y fechas.

### Negativas / trade-offs

- Más esquema y jobs; hay que acotar presupuestos por build.
- Requiere ADRs de SERP, jobs y pgvector para el DoD completo.

## Revisión

Revisar si el tamaño del corpus o la latencia de retrieval degradan el chat, o si aparece un requisito de multi-instancia que exija un worker dedicado.
