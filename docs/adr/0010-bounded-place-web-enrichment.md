# ADR-0010: Enriquecimiento web acotado a lugares (híbrido gratuito)

- Estado: Aceptada
- Fecha: 2026-12-02

## Contexto

Con `PLACES_PROVIDER=google`, los lugares llegan sin `wikipediaUrl`, así que el extracto de Wikipedia actual no se dispara. La allowlist de museos ([ADR-0009](./0009-museum-official-site-scrape.md)) cubre solo unas pocas páginas de exposiciones. El viajero espera una guía “con fuentes” al preguntar por una parada, pero el presupuesto de la demo debe seguir siendo gratuito: sin motores de búsqueda de pago ni crawl abierto.

## Opciones consideradas

1. **Solo Wikipedia por URL existente** — Sin cambio; los POI de Google siguen sin contexto histórico.
2. **Solo scrape del `website` del POI** — Útil cuando Places trae `websiteUri`; no ayuda si no hay web ni Wikipedia.
3. **Motor de búsqueda de pago** (Serper, Tavily, Brave de pago, Google Custom Search) — Sensación “Google-like” real, pero clave, cuota y coste fuera del presupuesto gratuito.
4. **Híbrido gratuito acotado al lugar** — Resolver Wikipedia por nombre+ciudad cuando falte la URL; si hay `website`, descargar solo ese host; cascada saneada hacia `explainPlace`.

## Decisión

Adoptar la opción 4.

“Google-like” significa **respuesta con fuentes enlazables y snippets verificables**, no usar el índice de Google ni scrapers de SERP (Google/DDG).

Cascada en `ask_about_place` y `GET /places/:placeId/details`:

1. Hechos ya conocidos del `Place` (nombre, categoría, dirección, atribución, `website`, `wikipediaUrl`).
2. **Wikipedia**
   - Si hay `wikipediaUrl` → extracto REST (comportamiento actual).
   - Si no → resolver con MediaWiki search/opensearch (`nombre` + ciudad/destino del viaje), aceptar solo URLs `https://{lang}.wikipedia.org/wiki/…`, y luego el mismo extracto. Sin API key.
3. **Web del lugar**
   - Si el POI tiene `website` / `websiteUri` → descargar **solo ese host** (homepage o path seguro), HTML→texto plano, saneado como en ADR-0009.
   - La allowlist de museos (ADR-0009) **sigue** para páginas de exposiciones curadas; no la sustituye este scrape genérico.
4. Si no hay extractos útiles, el LLM declara insuficiencia; no inventa historia, horarios ni menús.

Puertos detrás de adaptadores `mock` | real (p. ej. ampliar `WIKIPEDIA_PROVIDER` con resolución por nombre, y un scrape de website genérico acotado). Timeout, rate limit (~1 req/s), caché en memoria, saneado anti-inyección y “nunca bloquea la respuesta” se mantienen. El modo `mock` sigue permitiendo desarrollar y probar sin red ni claves.

### Fuera de alcance

- APIs de búsqueda de pago o con facturación (Serper, Tavily, Brave de pago, Google Custom Search).
- Crawl libre, prefetch masivo o scrapers de resultados de buscadores.
- Cartas de restaurante u horarios no verificados.
- Sustituir ADR-0009 ni cambiar geocoding/places/routing.

## Consecuencias

### Positivas

- Los lugares de Google Places pueden obtener contexto vía resolución Wikipedia o su propia web.
- Coste marginal cero en APIs de búsqueda; solo HTTP público (Wikipedia + host del lugar).
- Misma disciplina de fuentes no confiables ya usada en la guía de lugares.
- `mock` permanece la ruta sin red.

### Negativas / trade-offs

- La búsqueda MediaWiki puede devolver un artículo equivocado (homónimos); hace falta acotar por destino y descartar resultados dudosos.
- El scrape de `website` es frágil ante HTML dinámico o bloqueos; un fallo deja ese extracto vacío.
- Sin Wikipedia ni web del POI no hay enriquecimiento “web”; la respuesta debe reconocerlo.
- No hay paridad con un buscador comercial: menos cobertura de blogs, reseñas y noticias.

## Revisión

Revisar esta decisión si:

- aparece un buscador con plan **realmente** gratuito, estable y con ToS compatibles con la demo;
- la tasa de falsos positivos de MediaWiki search es inaceptable en destinos reales;
- el scrape genérico de `website` genera más ruido que valor frente a ampliar solo Wikipedia + ADR-0009.
