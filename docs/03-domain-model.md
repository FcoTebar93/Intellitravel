# 03 — Modelo de dominio

## Entidades MVP

### Trip

- `id`: UUID.
- `destination_query`: texto original del usuario.
- `destination_name`: nombre normalizado, si se resuelve.
- `destination_lat`, `destination_lon`: centro aproximado del destino, nullable hasta geocodificar.
- `duration_days`: entero 1–7.
- `interests`: lista de strings controlada/normalizada.
- `free_text_preferences`: preferencias adicionales.
- `pace`: `relaxed | balanced | intensive`.
- `transport_mode`: `walking` en MVP.
- `created_at`, `updated_at`.

### Place

Representación normalizada de un lugar externo:
- `id`: UUID interno.
- `provider`: por ejemplo `osm`.
- `provider_place_id`: identificador OSM estable compuesto por tipo e ID (node/way/relation + id).
- `name`.
- `category` y `tags`.
- `latitude`, `longitude`.
- `address`: nullable.
- `website`, `wikipedia_url`, `source_url`: nullable.
- `raw_attribution`/metadata de procedencia.
- `last_fetched_at`.

La ficha del proveedor no debe convertirse en una fuente de verdad permanente. Conservar fecha de consulta y permitir refrescar datos.

### Itinerary

- `id`, `trip_id`.
- `current_revision`.
- `status`: `draft | ready | stale`.
- `created_at`, `updated_at`.

### ItineraryRevision

- `id`, `itinerary_id`, `revision_number`.
- `planning_summary`.
- `created_at`.
- `created_by`: `assistant | user`.

### ItineraryDay

- `id`, `revision_id`, `day_number`.
- `title`.
- `notes`.

### ItineraryStop

- `id`, `day_id`, `place_id`.
- `position`.
- `estimated_visit_minutes`.
- `reason`.
- `arrival_estimate` y `departure_estimate`: nullable, solo si hay una hora de inicio válida.
- `opening_status`: `unknown | reported_open | reported_closed`; en MVP mantener `unknown` salvo verificación con fuente fiable.

### RouteSegment

- `id`, `day_id`, `from_stop_id`, `to_stop_id`.
- `mode`.
- `distance_meters`, `duration_seconds`.
- `geometries`: polilínea GeoJSON nullable por modo (`walking`, `cycling`, `driving`, `transit`).
- `geometry` / `geometry_geojson`: alias de la polilínea `walking` (compatibilidad).
- `provider`, `calculated_at`.
- `is_estimate`.

### ConversationMessage

- `id`, `trip_id`, `role: user | assistant | tool`.
- `content`.
- `metadata` JSONB acotado y sin secretos.
- `created_at`.

## Relaciones

- Trip 1:N Itinerary.
- Itinerary 1:N ItineraryRevision.
- ItineraryRevision 1:N ItineraryDay.
- ItineraryDay 1:N ItineraryStop.
- ItineraryDay 1:N RouteSegment.
- Place 1:N ItineraryStop.
- Trip 1:N ConversationMessage.

## Reglas de integridad

- Una revisión no debe modificarse una vez publicada; los cambios crean otra revisión.
- `day_number` debe estar dentro de 1..duration_days.
- No duplicar el mismo `place_id` en un mismo día, salvo que un requisito futuro lo justifique.
- `position` debe ser único dentro del día.
- Las rutas deben conectar paradas existentes de la misma revisión.
- Los tiempos y distancias siempre llevan proveedor y fecha de cálculo.
- No confundir `unknown` con `open`.

## Decisiones para simplificar

No implementar aún usuarios, cuentas, favoritos globales, reviews, reservas ni pagos. La demo inicial es un único workspace local. Un despliegue público con escritura multiusuario requiere autenticación y autorización antes de abrirlo a terceros.
