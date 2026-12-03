# ADR-0006: Tránsito GTFS vía Valhalla (servidor público Colonia)

- Estado: Aceptada
- Fecha: 2026-12-01
- Relacionada: supersede parcial de [ADR-0005](./0005-defer-gtfs-transit.md)

## Contexto

Queremos estimaciones de transporte público entre paradas. Autoalojar Valhalla + GTFS implica tiles, feeds por ciudad y mantenimiento. El demo FOSSGIS del planeta no documenta GTFS. Existe un servidor de prueba público con GTFS VRS para Colonia/Bonn (`valhalla.bwnkl.de`).

## Decisión

- Añadir el modo de viaje `transit` a los contratos y a las estimaciones de tramo.
- Integrar `ValhallaRoutingProvider` detrás de `ROUTING_PROVIDER=valhalla`, apuntando por defecto a `https://valhalla.bwnkl.de`.
- Costing `multimodal` para `transit`; `pedestrian` / `bicycle` / `auto` para los modos terrestres cuando el proveedor es Valhalla.
- Con `ROUTING_PROVIDER=osrm`, `transit` queda no disponible (OSRM no hace GTFS).
- Con `mock`, los cuatro modos siguen siendo estimaciones deterministas offline.
- No afirmar tránsito fuera de la cobertura del tileset; si no hay ruta multimodal, `available: false`.
- No autoalojar Valhalla ni ingest GTFS en este slice.

## Consecuencias

- Demo real de bus/metro viable en Colonia/Bonn sin ops propias.
- Dependencia de un servidor de prueba de terceros (disponibilidad y actualización no garantizadas).
- Madrid/Kioto/Valencia no tendrán tránsito real con esta configuración.
- ADR-0005 queda como histórico: el aplazamiento del Epic 4 se cumple; el tránsito se introduce ahora con alcance geográfico limitado.
