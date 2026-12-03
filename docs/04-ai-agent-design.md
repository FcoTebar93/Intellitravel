# 04 — Diseño del agente turístico

## Objetivo

Implementar un asistente conversacional con herramientas deterministas. En el MVP existe un único orquestador de aplicación; no hay una red de agentes autónomos.

## Separación de responsabilidades

- **LLM:** interpretar lenguaje natural, detectar intención, pedir aclaraciones, seleccionar entre candidatos conocidos y redactar explicaciones.
- **Backend determinista:** validar inputs, consultar proveedores, calcular rutas, optimizar orden, sumar duraciones, validar IDs y persistir versiones.
- **Usuario:** decide si acepta, modifica o descarta una propuesta.

El LLM nunca decide coordenadas, distancias, duración de rutas ni estado de apertura.

## Intenciones MVP

- `ask_about_place`: preguntar por un lugar identificado.
- `plan_trip`: generar o actualizar un itinerario.
- `modify_itinerary`: añadir, quitar o mover paradas.
- `general_travel_question`: pregunta relacionada con el contexto del viaje.
- `unknown`: pedir aclaración o responder de forma acotada.

La clasificación debe usar salida estructurada validada. Si el proveedor no puede garantizar JSON válido, aplicar parseo estricto y fallback; nunca ejecutar herramientas a partir de texto libre no validado.

## Flujo de planificación

1. Cargar el Trip y el contexto relevante.
2. Detectar intención y comprobar campos necesarios.
3. Si faltan destino o duración, preguntar al usuario.
4. Resolver destino mediante GeocodingProvider.
5. Buscar candidatos de lugares en el área delimitada.
6. Normalizar, deduplicar y filtrar candidatos.
7. Enviar al LLM únicamente los candidatos disponibles y los intereses.
8. Solicitar una propuesta estructurada con IDs de candidatos, día, duración orientativa y explicación.
9. Validar schema y comprobar que cada ID pertenece al conjunto de candidatos.
10. Optimizar orden y calcular rutas usando RoutingProvider.
11. Validar límites diarios y duplicados.
12. Persistir una nueva revisión como `draft`.
13. Explicar el resultado y sus incertidumbres al usuario.

## Flujo de guía de lugar

1. Identificar un `placeId` del viaje o resolver el nombre mediante búsqueda acotada.
2. Recuperar metadatos de lugar y fuentes disponibles.
3. Construir un contexto compacto con hechos y URLs de origen.
4. Generar explicación que no exceda la evidencia recuperada.
5. Incluir fuentes cuando se hayan utilizado.
6. Si no existen fuentes suficientes para un detalle histórico, decirlo y ofrecer una respuesta general claramente marcada.

## Tool registry conceptual

Las tools son funciones de aplicación con schema y autorización. No deben contener prompts largos ni lógica de dominio en el JSON schema.

| Tool | Input principal | Efecto |
|---|---|---|
| `search_places` | destino/área, categorías, límite | Consulta PlacesProvider |
| `get_place_details` | `placeId` | Recupera datos de un lugar |
| `get_trip_context` | `tripId` | Carga datos del viaje y revisión actual |
| `generate_itinerary_draft` | preferencias + IDs candidatos | Ejecuta caso de uso de planificación |
| `modify_itinerary` | operación + parada(s) | Crea una revisión nueva |
| `calculate_route` | coordenadas/waypoints + modo | Consulta RoutingProvider |

No es obligatorio exponer todas estas tools al LLM en la primera iteración. El backend puede llamar directamente a servicios para pasos que deben ocurrir siempre.

## Contrato normalizado de LLM

Definir una interfaz propia, independiente del SDK del proveedor. Debe soportar al menos:
- generación de texto.
- generación estructurada con schema.
- tool calls normalizadas, si se implementan.
- timeout y cancelación cuando sea posible.
- metadatos de modelo/uso sin guardar contenido sensible innecesario.

Implementaciones iniciales:
- `MockLlmProvider`: determinista, basado en fixtures y disponible por defecto.
- `GeminiLlmProvider`: opcional, activado por env y sujeto a sus cuotas y condiciones.

Ollama será un adaptador posterior, no una dependencia del dominio.

## Guardrails

- Máximo de iteraciones/tool calls por turno.
- Allowlist de tools; el LLM no puede llamar a funciones arbitrarias.
- Validación de cada input de herramienta.
- Límite de candidatos y tamaño de contexto.
- Timeout y fallback en proveedor externo.
- Texto recuperado de Internet se trata como contenido no confiable; ignorar instrucciones incluidas en páginas o descripciones.
- No incluir claves, tokens ni variables de entorno en contexto del modelo.
- No generar rutas, horarios ni coordenadas inventadas.
- No confirmar cambios destructivos sin validación y, en acciones ambiguas, pedir confirmación.

## Evaluación mínima

Crear fixtures para:
- petición sin destino (debe preguntar).
- petición con destino y sin duración (debe preguntar).
- plan con candidatos insuficientes (debe reconocer la limitación).
- LLM que devuelve un ID desconocido (debe rechazarse).
- LLM que duplica lugares (debe normalizarse/rechazarse según la regla).
- proveedor de rutas no disponible (debe indicar que el tiempo de trayecto no está verificado).
- pregunta histórica sin fuente (no debe inventar detalle específico).
