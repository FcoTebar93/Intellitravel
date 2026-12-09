# 13 — Auditoría Travel Knowledge Base

Fecha: 2026-12-09  
Estado: línea base previa a la implementación de ADR-0020–0023.

## Arquitectura actual

- Monolito NestJS + Drizzle + PostgreSQL (`postgres:18-alpine`).
- Sin colas, sin Redis, sin eventos de dominio, sin tablas de knowledge base, sin embeddings/pgvector.
- Conocimiento del agente = enriquecimiento online en el turno + packs Kioto en código.
- Relación viaje↔lugares: `trips` → `itineraries` → `itinerary_revisions` → `itinerary_days` → `itinerary_stops` → `places`.
- Orquestación híbrida: `HandleTripMessage` + tools en `agent-tools.ts` (ADR-0012).

## Componentes inspeccionados

| Pieza | Ruta | Hallazgo |
|---|---|---|
| Topic pack Kioto | `apps/api/src/modules/places/destination-topic-pack.ts` | Hardcode; usado siempre en `search_topic` |
| Fixtures | `apps/api/src/modules/places/fixtures.ts` | 3 Kioto + 3 Valencia; siempre precargados en `PLACE_CATALOG` |
| Wikipedia / Wikidata / hours / official / website | `apps/api/src/modules/places/*-provider.ts` | Mock + HTTP por env (default mock) |
| Seed demo | `apps/api/scripts/seed-demo.mjs` | Inserta POIs mock Kioto |
| Schema | `apps/api/src/infrastructure/database/schema.ts` | trips/places/itinerarios/chat; sin KB |
| Cache | `apps/api/src/infrastructure/cache/ttl-memory-cache.ts` | In-process; no Redis |

## Reutilizable

- Puertos y adaptadores de places (ADR-0002).
- Cascada factual + saneado (`get-place-details`, `place-facts`).
- Tabla `places` compartida + snapshots en `itinerary_stops`.
- Config Zod (`env.ts`), patrón mock-by-default.
- `AgentTrace` y política de no inventar hechos.

## Sustituir / aislar de producción

- `KyotoDestinationTopicPack` como fuente de verdad.
- Precarga silenciosa de `mockPlaces` en el catálogo fuera de `PLACES_PROVIDER=mock`.
- Fallback pack Kioto cuando MediaWiki falla (enmascara insuficiencia).

## Modificar

- `CreateTrip`, `GenerateItinerary`, `saveRevision` / apply: emitir trabajo de KB.
- Tools del agente: retrieval persistido; pack solo en tests/`TOPIC_PACK_PROVIDER=fixture`.
- Docs/ADRs que cierran SERP y vector RAG.

## Incompatibilidades con la propuesta literal

1. ADR-0018 / MVP / `AGENTS.md`: SERP y vector DB diferidos o fuera de alcance → resuelto por ADR-0021 y ADR-0023.
2. Sin Redis/Bull → jobs con outbox Postgres + poller in-process (ADR-0022).
3. `trip_places` redundante con `itinerary_stops` → no se crea.
4. Crear viaje ≠ lugares conocidos → build en dos tiempos (destino → lugares del itinerario).
5. Google Places: restricciones de almacenamiento (ADR-0007).
6. Docker actual sin extensión vector → imagen pgvector.

## Decisiones de diseño (adaptación)

Ver ADR-0020–0023. Resumen:

- Módulo Nest `knowledge/` en el monolito.
- Persistencia KB en PostgreSQL (tablas propias).
- Async: transactional outbox + `knowledge_jobs` + poller.
- Retrieval: SQL + FTS + pgvector en el mismo Postgres.
- SERP: `WebSearchProvider` (Tavily/Brave) con mock para tests.
- `places` como entidad canónica de POI; `knowledge_entities` para conceptos no-POI o proyección tipada.
- `knowledge_claims` diferido.

## Riesgos de migración

- Regresión de demos Kioto al retirar el topic pack del path de producción.
- Coste/cuota de SERP y embeddings si se habilitan en entornos live.
- Worker in-process: un solo proceso API; reinicios dejan jobs `pending` (recuperables).
- ToS de Google Places al persistir campos enriquecidos.
