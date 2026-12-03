# ADR-0005: Diferir tránsito GTFS / Valhalla multimodal

- Estado: Superada por [ADR-0006](./0006-valhalla-transit-cologne.md) (tránsito limitado a Colonia vía Valhalla público)
- Fecha: 2026-12-01

## Contexto

Queremos tiempos a pie, en bici y en coche entre paradas. El bus/metro requiere GTFS y un motor multimodal (p. ej. Valhalla). El demo público de Valhalla aún no ofrece tránsito GTFS listo para producción; autoalojar implica máquina, feeds por ciudad y mantenimiento.

## Decisión

En el Epic 4 calcular solo `walking`, `cycling` y `driving` vía OSRM (o mock). Diferir Valhalla+GTFS a una fase posterior.

## Consecuencias

- Comparativa de modos terrestres sin depender de horarios de operadores.
- No se afirmarán tiempos de autobús/metro hasta integrar GTFS.
- La geometría del mapa usa el perfil peatonal del itinerario urbano.
