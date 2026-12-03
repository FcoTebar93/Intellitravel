# 10 — Privacidad, claves, límites y atribución (checklist de demo)

Lista corta para revisar antes de enseñar o publicar una demo. Detalle de proveedores en [06](06-provider-and-data-policy.md); decisión de seguridad en [ADR-0003](adr/0003-no-auth-in-mvp.md).

## Claves y secretos

- [ ] Ninguna clave en el navegador. Solo las variables `VITE_*` llegan al cliente y `VITE_API_BASE_URL` es la única que se usa; no pongas claves en ninguna `VITE_*`.
- [ ] `GEMINI_API_KEY`, `GROQ_API_KEY`, `GOOGLE_MAPS_API_KEY`, `DATABASE_URL` y cualquier clave de estilo de mapa viven solo en el `.env` de la raíz (ignorado por git). `.env.example` no lleva valores reales.
- [ ] `MAP_STYLE_URL` puede incluir una clave del proveedor de teselas (p. ej. MapTiler). El navegador la recibe por `GET /api/v1/map/config`, así que **esa clave es visible para quien abra la web**: usa una clave restringida por dominio o un estilo sin clave. No la subas al repositorio.
- [ ] El seed y los tests E2E no contienen secretos ni llaman a proveedores externos.

## Atribución

- [ ] El mapa muestra la atribución de OpenStreetMap y del proveedor de teselas (la UI usa el texto de `GET /api/v1/map/config`). No la ocultes en capturas ni en la demo.
- [ ] Los datos de lugares de OSM (Overpass) son ODbL: conserva la atribución y los enlaces de fuente que muestran lugares y respuestas del asistente.
- [ ] Los fixtures `mock` llevan su propia atribución («Fixture mock») y no son datos reales de producción.

## Límites y políticas de los servicios públicos

Orientativo; comprueba siempre la política vigente antes de usarlos. No hay SLA.

| Servicio | Uso en TravelMind | Límite / cuidado |
| --- | --- | --- |
| Nominatim (`GEOCODING_PROVIDER=nominatim`) | Geocodifica el destino al crear un viaje | 1 petición/s en total, `User-Agent` con correo real (`OSM_APP_USER_AGENT`), sin autocomplete, sin geocoding masivo, caché en memoria. |
| Overpass (`PLACES_PROVIDER=overpass`) | Lugares cercanos al destino | Consultas acotadas, cola de 2 s, timeout de 25 s, hasta 3 mirrors con reintentos; instancias públicas best-effort. No descargar ciudades enteras. |
| OSRM FOSSGIS (`ROUTING_PROVIDER=osrm`) | Tramos a pie, bici y coche | ~1 petición/s, timeout de 15 s, uso razonable y no comercial; si falla, el tramo queda como no disponible (no se inventa). |
| Gemini (`LLM_PROVIDER=gemini`) | Selección de paradas, intención y explicación de lugares | Cuota y precios según tu cuenta; el nivel gratuito puede usarse para mejorar productos de Google: no envíes datos personales. Sin grounding. Una llamada por mensaje o generación. |
| Groq (`LLM_PROVIDER=groq`) | Misma función que Gemini | `GROQ_API_KEY` solo en el servidor. Plan gratuito con límites por modelo (≈1.000 peticiones/día). Sin reintentos. |
| Google Maps Platform (`GEOCODING_PROVIDER`, `PLACES_PROVIDER` o `ROUTING_PROVIDER` = `google`) | Geocoding, lugares cercanos y rutas a pie, bici, coche y tránsito | `GOOGLE_MAPS_API_KEY` solo en el servidor. Places pide una máscara corta (sin reseñas ni fotos). Cada llamada puede facturarse. Si una ruta falla, ese modo queda no disponible. |
| Teselas OSM (`tile.openstreetmap.org`) | Solo si lo configuras como estilo | Best-effort, sin precarga masiva ni uso intensivo; para una demo pública usa un proveedor de teselas con plan adecuado. |

Los límites los aplica el backend (cola, caché, timeout); no están hardcodeados en la UI. Cada generación de itinerario puede encadenar varias llamadas externas (lugares, rutas y modelo): evita lanzar generaciones en bucle.

## Demo pública y escritura (ADR-0003 + ADR-0011)

- [ ] **No hay autenticación en el MVP.** Cualquiera que alcance la API puede crear viajes, generar itinerarios y enviar mensajes, salvo que esté activo el modo demo solo lectura.
- [ ] No expongas la API con escritura a Internet. Una demo pública debe activar `DEMO_READ_ONLY=true` ([ADR-0011](./adr/0011-demo-read-only-mode.md): rechaza escrituras; UI vía `GET /app/config`) o incorporar autenticación antes.
- [ ] Si compartes la demo desde tu máquina (túnel, red local), recuerda que consume tu cuota de Gemini/OSM y escribe en tu base de datos (salvo `DEMO_READ_ONLY=true`).
- [ ] Para enseñar la app sin red ni claves, usa `PROVIDER_MODE=mock` y `LLM_PROVIDER=mock`.

## Logs y datos personales

- [ ] Los logs actuales registran solo códigos de error y motivos (`rate-limited`, `unavailable`, `malformed`); no incluyen el texto de las conversaciones ni coordenadas. Mantén esa norma al añadir trazas.
- [ ] Los mensajes del chat se guardan en la tabla `conversation_messages` de tu base de datos local. No uses datos personales reales en demos; borra el volumen de Docker (`docker compose down -v`) para eliminar los datos.
- [ ] La geolocalización del navegador no forma parte del MVP; no se pide ni se envía la posición del usuario.
- [ ] Texto de usuario y contenido de OSM se tratan como datos no confiables, nunca como instrucciones para el agente.

## Antes de grabar o publicar

- [ ] `pnpm lint`, `pnpm typecheck`, `pnpm test` y `pnpm e2e` en verde.
- [ ] `git status` no muestra `.env`; revisa que las capturas no enseñen claves en la barra de direcciones ni en las herramientas de desarrollo.
