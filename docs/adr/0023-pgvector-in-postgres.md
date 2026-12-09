# ADR-0023: pgvector en el mismo PostgreSQL

- Estado: Aceptada
- Fecha: 2026-12-09
- Relacionado: [ADR-0020](./0020-travel-knowledge-base.md), `AGENTS.md` (vector DB externo fuera de alcance)

## Contexto

El retrieval semántico (“lugares relacionados con samuráis”) no se cubre solo con SQL/FTS. `AGENTS.md` y el MVP prohíben un **vector database** separado; no prohíben explícitamente una extensión en el Postgres ya usado, si se documenta.

## Opciones consideradas

1. **Solo SQL + FTS** — Sin embeddings; insuficiente para preguntas semánticas.
2. **Servicio vectorial externo (Pinecone, Qdrant, etc.)** — Prohibido como vector DB aparte.
3. **Extensión `pgvector` en el Postgres del monolito** — Mismo contenedor/volumen; embeddings versionados en `knowledge_chunks`.

## Decisión

Adoptar la opción 3.

- Imagen Docker con pgvector compatible con PostgreSQL 18 (p. ej. `pgvector/pgvector:pg18`).
- Migración: `CREATE EXTENSION IF NOT EXISTS vector`.
- Columna `knowledge_chunks.embedding` + `embedding_model` / dimensiones en metadata.
- Puerto `EmbeddingProvider` con `mock` (vectores deterministas) para tests y un adaptador real configurable (`EMBEDDING_PROVIDER`).
- Retrieval híbrido: SQL + FTS + similitud vectorial; siempre filtrado por `trip_id`.
- Cambio de modelo de embedding: no mezclar dimensiones; rebuild de chunks afectados.

Esto **no** introduce un microservicio ni una “vector DB” operativa separada; es almacenamiento en el ORM/Postgres existente.

## Consecuencias

### Positivas

- Preguntas semánticas sin infraestructura nueva.
- Tests offline con embeddings mock.

### Negativas / trade-offs

- Dependencia de la imagen Docker/pgvector en despliegues.
- Coste de generar embeddings en cada build.
- Operaciones ANN básicas; no un producto vectorial gestionado.

## Revisión

Revisar si el volumen de chunks o la calidad del ranking exigen HNSW tuning, otro modelo, o (con ADR nuevo) un almacén vectorial dedicado.
