# ADR-0004: El LLM no calcula rutas ni tiempos

- Estado: Aceptada
- Fecha: 2026-11-30

## Contexto

Un LLM puede redactar explicaciones, pero no debe inventar distancias, geometrías, duración de trayectos ni apertura de establecimientos.

## Decisión

El LLM propone selección y distribución de lugares usando IDs candidatos. El backend valida los IDs, optimiza el orden, llama al RoutingProvider y calcula duraciones agregadas. Datos desconocidos permanecen desconocidos.

## Consecuencias

- Mayor fiabilidad y testabilidad.
- Se necesita lógica determinista de ranking/optimización.
- La respuesta final debe explicar estimaciones y datos no verificados.
