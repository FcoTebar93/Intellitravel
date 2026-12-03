# ADR-0002: Proveedores externos detrás de interfaces

- Estado: Aceptada
- Fecha: 2026-11-30

## Contexto

LLMs, geocoding, búsqueda de lugares, mapas y routing tienen límites, precios, formatos y disponibilidad distintos. El dominio no debe depender de sus SDKs.

## Decisión

Definir puertos propios (`LlmProvider`, `GeocodingProvider`, `PlacesProvider`, `RoutingProvider`, `CacheProvider`) y adaptadores en infraestructura. Ofrecer un modo mock por defecto.

## Consecuencias

- Se pueden sustituir proveedores sin reescribir casos de uso.
- Los tests no necesitan Internet ni claves.
- Hay trabajo inicial de normalización y mapeo de errores.
- No asumir paridad total entre proveedores; exponer capacidades soportadas explícitamente.
