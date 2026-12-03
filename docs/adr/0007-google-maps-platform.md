# ADR-0007: Google Maps Platform para lugares, geocoding y rutas

- Estado: Aceptada
- Fecha: 2026-12-01

## Contexto

Overpass, Nominatim y Valhalla cubren el demo, pero la búsqueda de lugares y el tránsito fuera de Colonia son irregulares. Una clave de Maps Platform de demostración responde en Places API (New), Geocoding API y Routes API. Maps Static API no está activada en ese proyecto, así que las teselas siguen en MapLibre.

## Decisión

Añadir adaptadores opcionales detrás de los puertos ya existentes:

- `GEOCODING_PROVIDER=google`
- `PLACES_PROVIDER=google` (Nearby Search, máscara sin reseñas, fotos ni horarios)
- `ROUTING_PROVIDER=google` (`WALK`, `BICYCLE`, `DRIVE`, `TRANSIT`)

La clave vive en `GOOGLE_MAPS_API_KEY`. `mock` sigue siendo el valor por defecto y el camino de tests. No se sustituye el estilo del mapa ni el modelo de lenguaje.

## Consecuencias

- Hace falta una migración para aceptar `google` en `places.provider` y `route_segments.provider`.
- Cada búsqueda y cada tramo puede facturarse. No hay reintentos.
- Si la Geocoding API rechaza la clave por facturación, el destino se resuelve con Places Text Search, que esta clave sí puede llamar.
- El tránsito depende de la cobertura de Google; si no hay ruta, el modo queda no disponible.
- Los textos de Google se muestran con atribución y enlace al lugar, y se tratan como dato no confiable.
