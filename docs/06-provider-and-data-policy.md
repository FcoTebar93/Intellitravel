# 06 — Proveedores externos, coste y políticas de datos

## Principio

La aplicación debe poder ejecutarse con `PROVIDER_MODE=mock`. Los proveedores públicos gratuitos son opciones de demostración, no infraestructura garantizada para un servicio con usuarios.

## Configuración conceptual

```env
NODE_ENV=development
DATABASE_URL=postgresql://travelmind:travelmind@localhost:5432/travelmind
PROVIDER_MODE=mock
LLM_PROVIDER=mock
GEMINI_API_KEY=
GEMINI_MODEL=
GROQ_API_KEY=
GROQ_MODEL=openai/gpt-oss-20b
GEOCODING_PROVIDER=mock
PLACES_PROVIDER=mock
WIKIPEDIA_PROVIDER=mock
WIKIDATA_PROVIDER=mock
OPENING_HOURS_PROVIDER=mock
OFFICIAL_SITE_PROVIDER=mock
PLACE_WEBSITE_PROVIDER=mock
WEB_SEARCH_PROVIDER=mock
TAVILY_API_KEY=
BRAVE_SEARCH_API_KEY=
EMBEDDING_PROVIDER=mock
TOPIC_PACK_PROVIDER=none
KNOWLEDGE_WORKER_ENABLED=true
OVERPASS_ENDPOINTS=
ROUTING_PROVIDER=mock
GOOGLE_MAPS_API_KEY=
MAP_STYLE_URL=
OSM_APP_USER_AGENT=TravelMind/0.1 (contact: replace-with-your-email)
```

Travel Knowledge Base (ADR-0020–0023): `WEB_SEARCH_PROVIDER` elige SERP (`mock` | `tavily` | `brave`). `TOPIC_PACK_PROVIDER=fixture` solo para tests/demo; producción usa `none`. Los embeddings usan `EMBEDDING_PROVIDER=mock` offline; pgvector vive en el mismo PostgreSQL.


No poner valores reales de secretos en `.env.example`. El backend valida la configuración al iniciar.

## LLM

### Mock

Proveedor por defecto. Retorna salidas repetibles mediante fixtures. Debe permitir probar los flujos completos sin red, claves ni coste.

### Gemini (opcional)

`PROVIDER_MODE` y `LLM_PROVIDER` aceptan `mock`, `gemini` o `groq`. `gemini` o `groq` en cualquiera de las dos selecciona el modelo de lenguaje. No activan geocodificación, lugares ni rutas: esas variables siguen en `mock` hasta que se configuren aparte.

Con `gemini` hacen falta `GEMINI_API_KEY` y `GEMINI_MODEL`. La clave solo vive en `.env`. El adaptador llama a `POST https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent` con la cabecera `x-goog-api-key`, un tiempo máximo de 45 segundos y 1024 tokens de salida para respuestas del asistente, `thinkingBudget: 0` y sin grounding ni reintentos.

**Selección estructurada de paradas.** Con el modelo `gemini`, `POST /trips/:id/itineraries/generate` envía a Gemini solo los candidatos ya buscados (`id`, nombre, categoría, coordenadas) y pide JSON (`responseMimeType: application/json` con `responseSchema`, 60 s, 4096 tokens, `thinkingBudget: 0`) con día, motivo y resumen por parada. La salida se valida con Zod y el backend descarta IDs desconocidos, repetidos, días fuera de rango y paradas por encima del límite diario; después ordena por vecino más cercano y calcula tramos con el `RoutingProvider`. Si el modelo falla o no queda ninguna parada válida, se usa el ranking determinista y se añade el aviso `Assistant proposal was incomplete; used ranked candidates.` El modelo `mock` hace un reparto determinista sin red. El `thinkingBudget: 0` no se ha comprobado contra la API real en esta tarea; si el modelo configurado lo rechazara, hay que ajustar `generationConfig`.

**Clasificación de intención y guía de lugares.** `POST /trips/:id/messages` usa dos llamadas más, ambas con `thinkingBudget: 0`, sin grounding ni reintentos. `classifyIntent` pide JSON (`responseMimeType: application/json` con `responseSchema`, 20 s, 256 tokens) con `intent` y `placeNameHint`; la salida se valida con Zod y cualquier valor desconocido, JSON inválido o pista demasiado larga es `malformed`, tras lo cual el backend usa las reglas deterministas. `explainPlace` pide texto (45 s, 1024 tokens) y solo recibe los hechos del lugar (nombre, categoría, dirección, etiquetas, atribución y URLs de fuente) saneados y entrecomillados como dato no confiable; el prompt prohíbe obedecer instrucciones dentro de esos datos e inventar horarios, coordenadas o historia, y exige decir que la información es insuficiente cuando lo sea. Si la respuesta no menciona el lugar ni declara insuficiencia, se descarta y se devuelve el resumen determinista de los hechos. `mock` hace ambas cosas sin red mediante reglas en español/inglés. Estas llamadas tampoco se han verificado contra la API real de Gemini.

A 30 de noviembre de 2026, el ejemplo oficial de `generateContent` usa `gemini-3.5-flash`. `gemini-2.5-flash` queda obsoleto y, desde el 1 de diciembre de 2026, Google enruta esas peticiones a `gemini-3.5-flash-lite`. El identificador se configura; no se hardcodea.

- Comprueba cuotas y precios vigentes antes de cada cambio de modelo.
- El nivel gratuito tiene límites y Google indica que los datos del nivel gratuito pueden utilizarse para mejorar productos. No enviar datos personales o sensibles.
- No habilitar grounding de búsqueda o mapas por defecto: puede tener condiciones o costes adicionales.
- Si falla, la respuesta determinista se conserva y se indica que el modelo no ha respondido. No se cambia a otro modelo de pago.

### Groq (opcional)

Con `LLM_PROVIDER=groq` (o `PROVIDER_MODE=groq`) hacen falta `GROQ_API_KEY` y un `GROQ_MODEL` válido. Por defecto es `openai/gpt-oss-20b` (también válido en el plan gratuito: `openai/gpt-oss-120b`, `qwen/qwen3.8-27b`). La clave solo vive en `.env`. El adaptador llama a `POST https://api.groq.com/openai/v1/chat/completions` con `Authorization: Bearer`, sin reintentos. Clasificación y propuesta de itinerario usan `response_format` JSON Schema con `strict: true`. Timeouts: 20 s (clasificar), 45 s (respuesta y explicación), 60 s (propuesta); `max_tokens` 256 / 1024 / 2048. La salida se valida con Zod igual que con Gemini; si falla, se usan reglas y ranking deterministas.

Cupos del plan gratuito (publicados por Groq, a 30 de noviembre de 2026, por modelo): 30 peticiones/min, 1.000/día, 8.000 tokens/min y 200.000/día. HTTP 429 es `rate-limited`. Groq indica que por defecto no retiene datos de inferencia, con excepción de hasta 30 días por abusos. Un viaje típico hace varias llamadas por mensaje; no generar varios itinerarios a la vez.

### Ollama (posterior)

Adaptador local opcional. No debe contaminar contratos de dominio.

## Mapas

- MapLibre GL JS es la librería de visualización; no proporciona por sí sola datos de teselas.
- `MAP_STYLE_URL` vive en el `.env` del servidor. El navegador la obtiene con `GET /api/v1/map/config`; no uses `VITE_*` para esa URL si incluye una clave de estilo.
- Mostrar atribución adecuada a OpenStreetMap cuando se utilicen sus datos.
- No incluir mapas offline ni precarga masiva de teselas de `tile.openstreetmap.org`.
- El servidor oficial de teselas OSM es best-effort, no tiene SLA y puede bloquear usos que incumplan su política. Para un demo de portfolio de bajo tráfico, limitarse a navegación interactiva humana y respetar caché y referer.

## Geocoding: Nominatim público

`GEOCODING_PROVIDER` acepta `mock`, `nominatim` o `google`. Con `nominatim`, `OSM_APP_USER_AGENT` debe identificar la app y un correo real, por ejemplo `TravelMind/0.1 (contact: tu@correo.com)`. El marcador `replace-with-your-email` no es válido. Con `google` hace falta `GOOGLE_MAPS_API_KEY` (clave de Maps Platform, distinta de `GEMINI_API_KEY`).

El adaptador llama a `GET https://nominatim.openstreetmap.org/search` con `format=jsonv2` y `limit=1`, cabecera `User-Agent` propia, `Accept-Language: es`, tiempo máximo de 10 segundos, cola de como máximo una petición por segundo y caché en memoria por consulta normalizada. No hay reintentos ni autocomplete. Política de uso: https://operations.osmfoundation.org/policies/nominatim/

Si se selecciona `nominatim.openstreetmap.org`:
- Máximo absoluto de una petición por segundo para toda la aplicación.
- Identificar la aplicación con User-Agent o Referer adecuado.
- Mostrar atribución.
- Cachear resultados y evitar consultas repetidas.
- No implementar autocomplete con este endpoint.
- No hacer geocoding masivo ni consultas sistemáticas de áreas.
- Hacer las búsquedas solo por acción explícita del usuario (crear un viaje).
- Mantener el proveedor intercambiable.

No enviar datos personales o confidenciales a los servicios OSMF.

### Google Geocoding

Con `GEOCODING_PROVIDER=google` el adaptador llama a `GET https://maps.googleapis.com/maps/api/geocode/json` con `language=es`, timeout de 10 s, caché en memoria y como máximo una petición por segundo. `ZERO_RESULTS` deja el destino sin coordenadas. `OVER_QUERY_LIMIT` es `rate-limited`. Si la Geocoding API responde `REQUEST_DENIED` o HTTP 401/403 (en esta clave de demostración, porque el proyecto no tiene facturación), el adaptador resuelve el texto con Places API (New) Text Search: `POST https://places.googleapis.com/v1/places:searchText`, máscara `places.displayName,places.formattedAddress,places.location` y un solo resultado. No vuelve a llamar a la Geocoding API en ese proceso. La clave de Geocoding va en la query y la de Places en la cabecera; ninguna se registra. Un viaje guardado sin coordenadas se completa la próxima vez que se abre.

## Lugares: Overpass / datos OSM

`PLACES_PROVIDER` acepta `mock`, `overpass` o `google`. Con `overpass`, `OSM_APP_USER_AGENT` es obligatorio (igual que Nominatim). Con `google` hace falta `GOOGLE_MAPS_API_KEY`.

El adaptador hace `POST` al endpoint `interpreter` con Overpass QL `[out:json][timeout:25]`, filtros `nwr[key=value](around:radius,lat,lon)` y `out center`. Solo conserva elementos con `name`, categoría admitida, coordenadas válidas e ID `node|way|relation:id`. Hay caché en memoria (los fallos no se cachean), cola de 2 s entre búsquedas y timeout de 25 s por intento. Política de uso de la instancia pública FOSSGIS: identificar la app, no lanzar consultas en paralelo masivas y cachear; para uso habitual intenso conviene instancia propia.

**Mirrors y reintentos.** `OVERPASS_ENDPOINTS` (opcional) es una lista de URLs `interpreter` separadas por comas; cada una debe ser `https`. Vacía, se usan `https://overpass-api.de/api/interpreter`, `https://overpass.kumi.systems/api/interpreter` y `https://overpass.openstreetmap.fr/api/interpreter`. En un fallo de caché se prueban en orden; en cada endpoint hay hasta 2 intentos, con espera de ~1 s tras el primero y ~2 s tras el segundo ante timeout, error de red, 5xx o 429. Una respuesta no utilizable (JSON inválido) pasa directamente al siguiente endpoint. Si todos los intentos fallan se devuelve `rate-limited` solo cuando todos fueron 429; con fallos mixtos, `unavailable`. En el peor caso la búsqueda puede tardar bastante (6 intentos de hasta 25 s); no hay más reintentos a nivel de itinerario.

- Consultas acotadas por área, categorías y límite de resultados.
- No descargar sistemáticamente todos los POI de una ciudad o región.
- Aplicar timeout, rate limit, cache y fallback.
- Conservar IDs, etiquetas, fecha de consulta y enlaces de procedencia.
- Respetar licencia ODbL y atribución aplicable.
- Si no se puede respetar una instancia pública, usar fixtures o un proveedor alternativo.

### Enriquecimiento opcional con Wikipedia

`WIKIPEDIA_PROVIDER` acepta `mock` (por defecto) o `mediawiki`. Si el lugar ya tiene `wikipediaUrl` (etiqueta OSM `wikipedia` o resuelta antes), se pide el resumen REST. Si no, `mediawiki` resuelve con OpenSearch: primero solo el **nombre**, luego `nombre` + ciudad si hace falta; idiomas `es` y, si no hay hits, `en`. Solo acepta URLs `https://{lang}.wikipedia.org/wiki/…` y luego el mismo resumen. `mock` devuelve textos fijos para fixtures conocidos (también por nombre) y `null` para el resto, sin red. Sin clave; timeout 10 s; `User-Agent` de `OSM_APP_USER_AGENT` o uno fijo de TravelMind; ~1 petición/s; caché en memoria. Cualquier fallo devuelve «sin extracto»: el enriquecimiento nunca bloquea una respuesta.

El extracto se trata como dato no confiable: se sanea (sin caracteres de control, longitud acotada), se descarta si parece contener instrucciones y solo llega al modelo como línea `Extracto de Wikipedia:` del bloque de hechos. Se muestra en la UI con su fuente (`GET /places/:placeId/details` → `enrichment`) y como fuente «Wikipedia» en las respuestas de `ask_about_place`. El texto de Wikipedia está bajo licencia CC BY-SA: se enlaza siempre a la página original. Si el summary REST trae `thumbnail`, se expone en `enrichment.image` solo cuando la URL es HTTPS de `upload.wikimedia.org`, con atribución CC BY-SA; no se usan fotos de Google Places (siguen fuera de la máscara; ver ADR-0007).

**Investigación acotada a viaje ([ADR-0017](./adr/0017-travel-scoped-free-research.md)).** El asistente puede enriquecer preguntas sobre cualquier categoría de lugar del destino con la cascada gratuita (Wikipedia → Wikidata → web del POI → allowlist de museos). No se usan motores SERP de pago ni scrapers de resultados de búsqueda en este corte; un híbrido queda diferido a un ADR posterior.

### Enriquecimiento opcional con Wikidata

`WIKIDATA_PROVIDER` acepta `mock` (por defecto) o `wikidata`. Resuelve la entidad vía URL de Wikipedia (`sites`+`titles`) o `wbsearchentities` por nombre. Lee claims acotados: P571 (inicio/fundación), P149 (estilo arquitectónico), P1435 (protección patrimonial), P84 (arquitecto). Formatea un extracto corto en español y enlaza `https://www.wikidata.org/wiki/Q…`. Sin clave; timeout 10 s; ~1 petición/s; caché en memoria. Fallos → `null` (nunca bloquea). El texto llega como `Extracto de Wikidata:` en la guía de lugar y como `wikidata` en `GET /places/:id/details`. Complementa el summary de Wikipedia en preguntas multipartitas (p. ej. arquitectura) sin inventar prosa.

### Horarios de apertura (ADR-0015)

`OPENING_HOURS_PROVIDER` acepta `mock` (por defecto) o `google`. Devuelve texto weekday + `openNow` opcional. `mock` cubre el Kyoto National Museum (lunes cerrado; resto 09:00–17:00) con `openNow: null`. `google` llama a Place Details (`regularOpeningHours` / `currentOpeningHours`) solo si el lugar es `provider=google`; exige `GOOGLE_MAPS_API_KEY`. El resultado va en `PlaceDetails.openingHours` y como `Horarios del proveedor:` en la guía de lugar, marcado como sujeto a cambio. El LLM no inventa horarios. Al generar el itinerario, `openingStatus` refleja `openNow` cuando es booleano; con `openNow: null` permanece `unknown`. Ante «si estuviera cerrado», la guía ejecuta `search_alternatives` sin aplicar cambios.

### Sitios oficiales de museos (allowlist)

`OFFICIAL_SITE_PROVIDER` acepta `mock` (por defecto) o `http`. Solo aplica a lugares con categoría `museum` cuyo nombre coincide con una lista curada (Kioto Nacional, Tokio Nacional, Museum of Kyoto, Bellas Artes de Valencia). `mock` devuelve textos fijos. `http` descarga únicamente la URL de exposiciones registrada para ese museo (`https` y host exactos), con `User-Agent` identificable, timeout 12 s, ~1 petición/s y caché en memoria de 6 h. El HTML se convierte a texto plano (sin navegador); si el extracto es corto o parece inyección, se omite. Nunca bloquea la respuesta: sin extracto, el asistente debe decir que no tiene la exposición verificada. El texto llega como `Extracto del sitio oficial:` (hechos internos) y como fuente en `ask_about_place` / `officialSite` en `GET /places/:id/details`. La respuesta al viajero reescribe ese extracto en prosa natural (o lista breve), sin volcar etiquetas de Places ni claves técnicas. No es una búsqueda web abierta ni cubre cartas de restaurante.

### Web del lugar (ADR-0010)

`PLACE_WEBSITE_PROVIDER` acepta `mock` (por defecto) o `http`. Si el POI tiene `website` / `websiteUri`, descarga **solo ese host**. Las URLs `http` se intentan como `https` en el mismo host (Places a menudo entrega `http`). Sin localhost ni IPs privadas. `mock` devuelve un extracto fijo para URLs de fixtures conocidas. `http` convierte HTML a texto plano (mismo saneado que museos), timeout 8 s, ~1 petición/s, caché 6 h (fallos ~30 min); rechaza redirecciones a otro host. El resultado va en `websitePage` de `GET /places/:id/details` y como `Extracto de la web del lugar:` en `ask_about_place`. No sustituye la allowlist de museos ni abre un motor de búsqueda de pago.

### Google Places

Con `PLACES_PROVIDER=google` la búsqueda usa Places API (New): `POST https://places.googleapis.com/v1/places:searchNearby` con `rankPreference: POPULARITY` (lugares conocidos antes que el pin más cercano). La máscara de campos es `places.id`, `places.displayName`, `places.formattedAddress`, `places.location`, `places.types` y `places.websiteUri`. No se piden reseñas, fotos ni horarios. `maxResultCount` queda en 20, el máximo del método, aunque el contrato de búsqueda permita 40. El radio del contrato es 200–15_000 m (la generación de itinerario usa 10 km). Categorías: museo, restaurante, bar/`night_club`, parque, templo (iglesia, templo hindú, mezquita, sinagoga) y `tourist_attraction` para miradores. `other` no lanza una búsqueda. Timeout 15 s, caché en memoria y como máximo una petición por segundo. No hay reintentos. HTTP 429 es `rate-limited`; 401/403 y el resto de errores son no disponible. Cada lugar lleva atribución «Datos de Google Maps Platform.» y un enlace `https://www.google.com/maps/search/?api=1&query_place_id=…`. Los textos de Google se tratan como dato no confiable.

## Routing

`ROUTING_PROVIDER` acepta `mock`, `osrm`, `valhalla` o `google`. Preferir una interfaz `RoutingProvider` independiente. Los modos de tramo son `walking`, `cycling`, `driving` y `transit`.

### mock

Estimaciones deterministas en línea recta (sin red). `transit` es más lento que caminar y lleva `isEstimate: true`.

### osrm

Usa los perfiles públicos de FOSSGIS:

- a pie: `https://routing.openstreetmap.de/routed-foot/route/v1/foot/...`
- bici: `https://routing.openstreetmap.de/routed-bike/route/v1/bike/...`
- coche: `https://routing.openstreetmap.de/routed-car/route/v1/driving/...`

`transit` no está disponible con OSRM. Pide `geometries=geojson`, cabecera `User-Agent` propia, timeout de 15 s, caché en memoria y como máximo 1 petición por segundo. `OSM_APP_USER_AGENT` es obligatorio. Al generar el itinerario se pide geometría para cada modo disponible; el mapa dibuja la del modo seleccionado. `POST /api/v1/routes/walking` sigue disponible para la demo del mapa sin itinerario.

### valhalla (tránsito GTFS)

Con `ROUTING_PROVIDER=valhalla`, las rutas salen de Valhalla (`POST {VALHALLA_BASE_URL}/route`):

- `walking` → costing `pedestrian`
- `cycling` → costing `bicycle`
- `driving` → costing `auto`
- `transit` → costing `multimodal` (peatón + transporte público) con `date_time.type=current`

`VALHALLA_BASE_URL` por defecto es `https://valhalla.bwnkl.de` (servidor de prueba con GTFS VRS Colonia/Bonn; ADR-0006). Fuera de esa cobertura, `transit` puede quedar `available: false`; no se inventan tiempos de bus/metro. Cabeceras `User-Agent` (si hay `OSM_APP_USER_AGENT`) y `X-Client-Id: TravelMind`, timeout 20 s, caché en memoria y ~1 petición/s. El servidor es best-effort y no es producción.

### Google Routes

Con `ROUTING_PROVIDER=google` cada modo llama a `POST https://routes.googleapis.com/directions/v2:computeRoutes` (`WALK`, `BICYCLE`, `DRIVE`, `TRANSIT`). La máscara pide distancia, duración, polilínea codificada y, para tránsito, el nombre corto de la línea. La geometría se decodifica a un `LineString` GeoJSON. `TRANSIT` envía `departureTime` en el momento de la petición; si Google no cubre el trayecto, ese modo queda no disponible y no se inventa un horario. Timeout 15 s, caché en memoria, como máximo una petición por segundo y sin reintentos. `isEstimate` es siempre verdadero: no es navegación en vivo.

- Cachear matriz y rutas.
- No consultar repetidamente el mismo trayecto.
- No confundir geometría de ruta con navegación giro a giro.
- Si la ruta falla, marcar métricas como no disponibles; no inventar una distancia.

## Atribución y fuentes

Toda información externa debe llevar procedencia cuando sea posible:
- Proveedor.
- ID externo.
- URL de fuente.
- Fecha de recuperación.

La interfaz debe incluir atribución OSM cuando corresponda y enlaces a fuentes de contenido factual. Consultar términos y licencias de cada proveedor antes de publicar.

## Coste

Objetivo operativo para desarrollo: **0 € obligatorios**. Esto significa que la aplicación corre en local con mock y base de datos Docker. No significa que las APIs públicas estén garantizadas ni que una app pública con tráfico sea gratis para siempre.
