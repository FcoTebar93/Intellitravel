# 01 — Alcance del MVP

## Objetivo del MVP

Demostrar un flujo completo y reproducible: **crear un viaje de ciudad → descubrir lugares → generar un itinerario → calcular recorridos → mostrarlo en el mapa → conversar sobre un lugar**.

## Historias de usuario incluidas

### TR-01 — Crear un viaje

Como viajero, quiero crear un viaje indicando destino, número de días, intereses y ritmo para que el asistente tenga contexto suficiente.

Campos mínimos:
- Destino (texto libre, por ejemplo, "Kyoto, Japan").
- Número de días (1–7 en MVP).
- Intereses (selección múltiple y texto libre).
- Ritmo: relajado, equilibrado o intenso.
- Modo de desplazamiento inicial: caminar.

Criterios de aceptación:
- El backend valida destino y duración.
- Si faltan datos necesarios, el asistente pregunta; no inventa respuestas.
- El viaje queda guardado en PostgreSQL.

### TR-02 — Descubrir lugares

Como viajero, quiero obtener una selección de lugares reales relevantes para mis intereses.

Criterios:
- Cada lugar tiene identificador estable del proveedor, nombre, coordenadas y fuente.
- Se conservan las etiquetas originales útiles y el enlace al objeto o ficha de origen cuando exista.
- El sistema limita la cantidad de resultados y cachea las consultas.
- El modo mock devuelve fixtures consistentes y no necesita red.

### TR-03 — Generar un itinerario

Como viajero, quiero recibir una distribución por días que tenga en cuenta intereses, duración y ritmo.

Criterios:
- El LLM solo puede seleccionar lugares del conjunto de candidatos recibido.
- La respuesta estructurada se valida con schema.
- No se aceptan IDs desconocidos ni coordenadas inventadas.
- Cada parada contiene duración orientativa y motivo de recomendación.
- El backend calcula las distancias y tiempos de desplazamiento; el LLM no los inventa.
- La aplicación identifica los tiempos como estimaciones.

### TR-04 — Ver itinerario en mapa

Como viajero, quiero ver los lugares y tramos del día seleccionado en un mapa.

Criterios:
- Los pins se corresponden con paradas reales del itinerario.
- Se puede seleccionar un pin y abrir el resumen del lugar.
- Se dibuja la geometría devuelta por el proveedor de rutas.
- La atribución cartográfica está visible.
- Hay estados de carga, error y fallback si el proveedor no responde.

### TR-05 — Preguntar por un lugar

Como viajero, quiero preguntar por un lugar del itinerario y recibir una explicación útil.

Criterios:
- El asistente recibe el contexto del lugar y las fuentes recuperadas.
- Distingue hechos recuperados de explicaciones generales.
- Incluye enlaces de fuentes cuando están disponibles.
- Si no hay datos suficientes, lo reconoce en lugar de inventar detalles.

### TR-06 — Modificar el itinerario

Como viajero, quiero retirar o añadir un lugar y obtener una revisión del itinerario.

Criterios:
- Se guarda una nueva revisión; no se destruye la anterior.
- El backend vuelve a calcular rutas y duraciones afectadas.
- La UI muestra que el itinerario ha cambiado.

## Pantallas MVP

1. **Trip setup:** formulario de destino, duración, intereses y ritmo.
2. **Trip workspace:** layout de tres zonas adaptable: conversación, itinerario y mapa.
3. **Place detail:** ficha lateral con nombre, categoría, descripción, fuentes y coordenadas.

## Fuera de alcance del MVP

- Registro, login, OAuth y multiusuario.
- App nativa móvil.
- Navegación giro a giro en tiempo real.
- Seguimiento GPS continuo.
- Transporte público en tiempo real o GTFS-RT.
- Vuelos, hoteles, reservas, pagos y compra de entradas.
- Meteorología y replanificación meteorológica.
- Vector database externa / microservicio de embeddings (pgvector en el mismo PostgreSQL está permitido vía ADR-0023).
- Multiagente autónomo.
- Notificaciones push, correo y calendario.
- Panel de administración.

## Límites deliberados

- Máximo 7 días por viaje en la primera versión.
- Máximo 8 paradas por día en una propuesta.
- Una ciudad o área urbana por viaje.
- Un modo de transporte inicial: caminar.
- No afirmar que un lugar está abierto si no hay una fuente de horario fiable y una comprobación válida.
- No afirmar que la ruta es navegación en vivo; es una ruta calculada que puede quedar desactualizada.
