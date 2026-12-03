# 05 — Contratos API iniciales

Prefijo: `/api/v1`. REST JSON. Los contratos TypeScript/Zod compartidos viven en `packages/contracts`; OpenAPI se publica desde NestJS.

## Endpoints MVP

| Método | Ruta | Uso |
|---|---|---|
| `POST` | `/trips` | Crear viaje |
| `GET` | `/trips` | Listar viajes del workspace local (más recientes primero) |
| `GET` | `/trips/:tripId` | Obtener viaje |
| `DELETE` | `/trips/:tripId` | Borrar viaje (cascade itinerarios/mensajes) |
| `POST` | `/trips/:tripId/itineraries/generate` | Generar revisión de itinerario |
| `POST` | `/trips/:tripId/itineraries/current/edit` | Edición estructurada add/remove/move |
| `GET` | `/trips/:tripId/itineraries/current` | Itinerario actual |
| `GET` | `/trips/:tripId/messages` | Historial de chat del viaje |
| `POST` | `/trips/:tripId/messages` | Enviar mensaje al asistente |
| `GET` | `/places/search` | Buscar lugares para UI |
| `GET` | `/places/:placeId` | Obtener ficha normalizada |
| `GET` | `/health` | Health check |
| `GET` | `/app/config` | Config pública: `demoReadOnly`, `demoTripId` (sin secretos) |
| `GET` | `/map/config` | Estilo de mapa y atribución |

Con `DEMO_READ_ONLY=true` la API responde `403` / `DEMO_READ_ONLY` a `POST`/`PUT`/`PATCH`/`DELETE` (ADR-0011). El rate limit inbound responde `429` / `RATE_LIMITED`.

La forma final de las rutas puede ajustarse al implementar NestJS, pero los contratos deben permanecer versionados y documentados.

## Ejemplo: crear viaje

Request:

```json
{
  "destinationQuery": "Kyoto, Japan",
  "durationDays": 3,
  "interests": ["Sengoku history", "Buddhism", "Shinto"],
  "freeTextPreferences": "Avoid rushing; prefer cultural sites",
  "pace": "balanced",
  "transportMode": "walking"
}
```

Response:

```json
{
  "id": "uuid",
  "destinationQuery": "Kyoto, Japan",
  "destinationName": null,
  "destinationLat": null,
  "destinationLon": null,
  "durationDays": 3,
  "interests": ["Sengoku history", "Buddhism", "Shinto"],
  "freeTextPreferences": "Avoid rushing; prefer cultural sites",
  "pace": "balanced",
  "transportMode": "walking",
  "createdAt": "2026-01-01T00:00:00.000Z",
  "updatedAt": "2026-01-01T00:00:00.000Z"
}
```

Al crear el viaje, si `GEOCODING_PROVIDER=nominatim`, el backend consulta Nominatim una vez con `destinationQuery` y rellena `destinationName`, `destinationLat` y `destinationLon`. Si el proveedor está en `mock`, no hay resultado o falla la consulta, esos campos quedan en null; el viaje se guarda igual. No se inventan coordenadas. `transportMode` solo acepta `walking` en el MVP. `durationDays` es un entero de 1 a 7. `interests` admite de 1 a 12 textos, cada uno de hasta 80 caracteres, sin duplicados sin distinguir mayúsculas. `freeTextPreferences` es opcional y tiene un máximo de 500 caracteres. `GET /trips/:tripId` devuelve este mismo recurso. La revisión de itinerario no forma parte de esta respuesta.

## Ejemplo: generar itinerario

`POST /trips/:tripId/itineraries/generate` (responde `201`). El cuerpo es opcional.

Request:

```json
{
  "additionalInstructions": "Prioritize temples and Sengoku-related sites"
}
```

`additionalInstructions` (máx. 500 caracteres, por defecto `""`) solo se usa como términos de texto para puntuar candidatos; no se interpreta como instrucciones para herramientas.

Response (`itinerarySchema` en `packages/contracts`):

```json
{
  "id": "uuid",
  "tripId": "uuid",
  "status": "ready",
  "revisionNumber": 1,
  "planningSummary": "4 stop(s) over 1 day(s) around Kyoto, balanced pace. Distances and durations are mock estimates.",
  "createdBy": "assistant",
  "days": [
    {
      "id": "uuid",
      "dayNumber": 1,
      "title": "Day 1",
      "notes": "Estimated 5h 10min including visits and walking.",
      "stops": [
        {
          "id": "uuid",
          "placeId": "uuid",
          "position": 1,
          "estimatedVisitMinutes": 90,
          "reason": "Matches your interest in \"museos\".",
          "openingStatus": "unknown",
          "place": {
            "id": "uuid",
            "provider": "mock",
            "providerPlaceId": "node:1001",
            "name": "Kyoto National Museum",
            "category": "museum",
            "latitude": 34.9902,
            "longitude": 135.7727,
            "sourceUrl": "https://www.openstreetmap.org/node/1001"
          }
        }
      ],
      "segments": [
        {
          "id": "uuid",
          "fromStopId": "uuid",
          "toStopId": "uuid",
          "estimates": {
            "walking": { "distanceMeters": 1800, "durationSeconds": 1440, "available": true },
            "cycling": { "distanceMeters": 1800, "durationSeconds": 400, "available": true },
            "driving": { "distanceMeters": null, "durationSeconds": null, "available": false }
          },
          "geometries": {
            "walking": {
              "type": "LineString",
              "coordinates": [[135.7727, 34.9902], [135.785, 34.9949]]
            },
            "cycling": {
              "type": "LineString",
              "coordinates": [[135.7727, 34.9902], [135.785, 34.9949]]
            },
            "driving": null,
            "transit": null
          },
          "geometry": {
            "type": "LineString",
            "coordinates": [[135.7727, 34.9902], [135.785, 34.9949]]
          },
          "provider": "mock",
          "calculatedAt": "2026-01-01T00:00:00.000Z",
          "isEstimate": true
        }
      ]
    }
  ],
  "warnings": [
    "Opening hours were not verified for these places.",
    "driving estimates were unavailable for 1 segment(s)."
  ],
  "createdAt": "2026-01-01T00:00:00.000Z",
  "updatedAt": "2026-01-01T00:00:00.000Z"
}
```

Reglas del generador:

- El viaje debe tener `destinationLat`/`destinationLon`; si no, responde `422 ITINERARY_VALIDATION_FAILED`. Lo mismo si no se encuentra ningún lugar candidato.
- Los lugares proceden de `SearchPlaces` (radio 10 km en generación, hasta 40 candidatos; Google Nearby como máximo 20). El ranking prioriza intereses y reconocimiento (Wikipedia, web, nombre de hito); la cercanía al geocode no decide qué entra en el plan. El orden a pie dentro del día sí usa vecino más cercano. No se inventan lugares.
- Paradas por día según el ritmo (relajado 3, equilibrado 4, intenso 6; máximo 8). Cada día se acota a ~8 h (visitas + paseo); si no cabe, se recortan paradas del final y se añade un aviso.
- Hay un `segment` entre paradas consecutivas del mismo día (`n-1` por día). Cada tramo guarda `geometries` (polilínea por `walking` / `cycling` / `driving` / `transit`, nullable si ese modo falló) y `geometry` como alias de `geometries.walking` por compatibilidad.
- Si un modo falla, su estimación queda `available: false` con `distanceMeters`/`durationSeconds` en `null` y se añade un aviso; el itinerario se genera igual.
- Cada llamada crea una **nueva revisión** (`revisionNumber` incremental) en el mismo itinerario del viaje; las revisiones anteriores no se modifican.
- `openingStatus` es `unknown` salvo verificación con fuente fiable.

`GET /trips/:tripId/itineraries/current` devuelve la última revisión con el mismo esquema (`404 NOT_FOUND` si el viaje no existe o aún no tiene itinerario).

Los datos de ejemplo son ilustrativos, no valores que se deban hardcodear.

## Ejemplo: mensaje al asistente de un viaje

`POST /trips/:tripId/messages` (responde `201`). Persiste el mensaje del viajero y la respuesta del asistente (`conversation_messages`). Es distinto de `POST /assistant/messages`, que sigue sirviendo el chat previo al viaje (borrador y creación).

Request (`postTripMessageRequestSchema`):

```json
{
  "text": "Cuéntame sobre Kiyomizu-dera",
  "placeId": "uuid"
}
```

`text` es obligatorio (1–2000 caracteres, se recorta). `placeId` es opcional (UUID de un lugar ya visto en una búsqueda o fixture; si no está en el catálogo responde `404 NOT_FOUND` y no se guarda nada).

Response (`postTripMessageResponseSchema`):

```json
{
  "reply": "Sobre Kiyomizu-dera: es un templo. Dirección: Kyoto, Japan. No tengo más datos verificados (historia, horarios u otros detalles) más allá de esto.",
  "intent": "ask_about_place",
  "sources": [
    { "label": "Datos © OpenStreetMap contributors, ODbL.", "url": "https://www.openstreetmap.org/node/1002" }
  ],
  "message": {
    "id": "uuid",
    "tripId": "uuid",
    "role": "assistant",
    "content": "Kiyomizu-dera: templo. …",
    "metadata": { "intent": "ask_about_place", "sources": [{ "label": "…", "url": "https://www.openstreetmap.org/node/1002" }] },
    "createdAt": "2026-01-01T00:00:00.000Z"
  },
  "userMessage": {
    "id": "uuid",
    "tripId": "uuid",
    "role": "user",
    "content": "Cuéntame sobre Kiyomizu-dera",
    "metadata": {},
    "createdAt": "2026-01-01T00:00:00.000Z"
  },
  "provider": "mock",
  "modelUsed": false,
  "clarification": false,
  "itineraryUpdated": false
}
```

Intenciones (`assistantIntentSchema`): `ask_about_place`, `plan_trip`, `modify_itinerary`, `general_travel_question`, `unknown`. El modelo (o las reglas del `mock`) solo clasifica; el backend decide qué hacer con una salida validada. Si el texto trae un verbo explícito de edición (añadir, quitar, mover), la intención queda en `modify_itinerary` aunque el modelo la clasifique como otra cosa.

- `ask_about_place`: resuelve el lugar por `placeId`, por nombre entre las paradas del itinerario actual o por búsqueda acotada (radio 2500 m, hasta 40 lugares) alrededor del destino. Con los datos del lugar (nombre, categoría, dirección, etiquetas, atribución, `sourceUrl`, `wikipediaUrl`) se construye un contexto saneado (sin caracteres de control) que se trata como dato no confiable. `sources` sale de esas URLs/atribución; nunca se inventan. Si no se identifica el lugar, `clarification: true` y se pregunta cuál.
- `plan_trip`: no genera nada desde el chat. Si el viaje no tiene coordenadas pide revisar el destino (`clarification: true`); si ya hay itinerario pregunta si quiere uno nuevo (`clarification: true`); si no, indica que pulse «Generar itinerario».
- `modify_itinerary`: añade, quita o mueve una parada y guarda una revisión nueva (`createdBy: user`). La anterior no se modifica. Solo se vuelven a calcular los trayectos de los días afectados. El modelo solo clasifica la intención; la operación se lee del texto (y, si hace falta, del `placeId` seleccionado en el mapa). Si falta el lugar, el día o hay varias coincidencias, `clarification: true` y no se guarda nada. Si el buscador de lugares no responde, tampoco se cambia el itinerario. `itineraryUpdated` es `true` solo cuando la revisión se ha guardado. Si no hay itinerario, se pide generarlo antes.
- `general_travel_question`: responde solo con destino, días, ritmo e intereses del viaje.
- `unknown`: pide aclaración (`clarification: true`).

`modelUsed` es `true` solo si una llamada a Gemini contribuyó a la respuesta (clasificación o texto). Si el modelo falla, se aplican reglas deterministas y se añade «El modelo de lenguaje no ha respondido.». `metadata` solo conserva `intent` y `sources` (máx. 8); cualquier otra clave se descarta. `itineraryUpdated` indica si ese turno ha creado una revisión de itinerario. Errores: `400 VALIDATION_ERROR` (cuerpo o `tripId` inválidos) y `404 NOT_FOUND` (viaje o `placeId` desconocidos).

## Ejemplo: buscar lugares

`GET /places/search?lat=39.47&lon=-0.37&categories=museum,restaurant&radiusMeters=1200&limit=20`

Categorías admitidas: `museum`, `restaurant`, `nightlife`, `park`, `temple`, `viewpoint`, `other`. El radio máximo es 2500 m y el límite máximo es 40.

Response:

```json
{
  "provider": "mock",
  "places": [
    {
      "id": "uuid",
      "provider": "mock",
      "providerPlaceId": "node:2001",
      "name": "Museo de Bellas Artes de Valencia",
      "category": "museum",
      "tags": ["tourism=museum"],
      "latitude": 39.4792,
      "longitude": -0.3695,
      "address": "Valencia, España",
      "website": null,
      "wikipediaUrl": null,
      "sourceUrl": "https://www.openstreetmap.org/node/2001",
      "attribution": "Datos © OpenStreetMap contributors, ODbL. Fixture mock.",
      "lastFetchedAt": "2026-01-01T00:00:00.000Z"
    }
  ]
}
```

`GET /places/:placeId` devuelve una ficha ya vista en una búsqueda (o fixture mock). Si el id no está en catálogo, responde `NOT_FOUND`. No inventa coordenadas.

## Ejemplo: configuración del mapa

`GET /map/config`

```json
{
  "styleUrl": "https://api.maptiler.com/maps/basic/style.json?key=…",
  "attribution": "© OpenStreetMap contributors. Tiles according to the configured style provider."
}
```

`styleUrl` es null si `MAP_STYLE_URL` está vacío.

## Ejemplo: ruta peatonal

`POST /routes/walking`

```json
{
  "waypoints": [
    { "latitude": 40.4168, "longitude": -3.7038 },
    { "latitude": 40.415, "longitude": -3.707 }
  ]
}
```

Response:

```json
{
  "provider": "mock",
  "distanceMeters": 420,
  "durationSeconds": 336,
  "geometry": {
    "type": "LineString",
    "coordinates": [[-3.7038, 40.4168], [-3.707, 40.415]]
  },
  "isEstimate": true
}
```

## Errores

Usar un formato estable:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "The request is invalid.",
    "details": [{ "field": "durationDays", "message": "Must be between 1 and 7." }],
    "requestId": "uuid"
  }
}
```

Códigos mínimos:
- `VALIDATION_ERROR`
- `NOT_FOUND`
- `PROVIDER_UNAVAILABLE`
- `PROVIDER_RATE_LIMITED`
- `AI_OUTPUT_INVALID`
- `ITINERARY_VALIDATION_FAILED`
- `INTERNAL_ERROR`

No devolver stack traces ni mensajes internos al cliente.

## OpenAPI

- Documentar request/response, enums, errores y ejemplos.
- No duplicar tipos manualmente si se pueden derivar de Zod.
- Mantener la especificación sincronizada con los controladores.
