# Intellitravel

**Intellitravel** es un asistente turístico personal que ayuda a descubrir lugares, comprender su contexto cultural e histórico y construir itinerarios viables representados en un mapa.

## Estado del producto

El MVP local funciona de extremo a extremo con proveedores `mock` (sin red ni claves) y con adaptadores opcionales:

- **Viajes**: crear, listar, abrir y borrar viajes (destino, días, intereses, ritmo, a pie) en PostgreSQL; historial de chat e itinerario editables en el workspace.
- **Lugares y mapa**: lugares normalizados (fixtures `mock`, Overpass/OSM o Places API de Google), mapa MapLibre con atribución y pins.
- **Itinerarios**: generación por días con paradas de candidatos reales, orden determinista, tramos a pie/bici/coche/tránsito (`mock`, OSRM, Valhalla o Google Routes) y revisiones que no sobrescriben las anteriores.
- **Conversación**: el chat del viaje responde sobre lugares con fuentes, clasifica la intención y puede añadir, quitar o mover paradas (nueva revisión, sin borrar la anterior). Gemini y Groq son opcionales (`LLM_PROVIDER`); ambos están probados con `fetch` simulado.
- **Demo y calidad**: seed de un viaje de Kioto, E2E con Playwright y [checklist de privacidad](docs/10-privacy-and-demo-checklist.md).

Limitaciones conocidas: sin autenticación (ver [ADR-0003](docs/adr/0003-no-auth-in-mvp.md)); para demo pública usar modo solo lectura ([ADR-0011](docs/adr/0011-demo-read-only-mode.md)). No hay horarios de apertura verificados. El tránsito GTFS usa Valhalla multimodal contra un servidor de prueba en Colonia/Bonn ([ADR-0006](docs/adr/0006-valhalla-transit-cologne.md)); fuera de esa zona `transit` puede no estar disponible. Backlog MVP en [docs/09](docs/09-implementation-backlog.md); profesionalización en [docs/11](docs/11-professionalization-backlog.md).

## Propuesta de valor del MVP

Un viajero puede crear un viaje a una ciudad, indicar duración, intereses y ritmo, recibir preguntas cuando falten datos, generar un itinerario con lugares reales, ver el recorrido en un mapa y preguntar al asistente por los lugares seleccionados.

## Arquitectura

Monolito modular ([ADR-0001](docs/adr/0001-modular-monolith.md)) en un monorepo pnpm:

```text
apps/api            API NestJS (/api/v1): módulos trips, places, routing, itineraries,
                    conversations, assistant, map y health; Drizzle + PostgreSQL
apps/web            UI React + Vite + MapLibre + TanStack Query; tests E2E (Playwright)
packages/contracts  Schemas Zod y tipos compartidos entre API y web
docs/               Producto, arquitectura, políticas y ADRs
```

```text
Navegador (apps/web) ── HTTP /api/v1 ──> apps/api ──> PostgreSQL
                                           │
                       puertos/adaptadores (mock | proveedor real)
                       geocoding · places · routing · LLM
```

Las llamadas a proveedores externos salen siempre del backend, detrás de puertos con un adaptador `mock` ([ADR-0002](docs/adr/0002-provider-ports.md)). El LLM no calcula rutas ni tiempos ([ADR-0004](docs/adr/0004-deterministic-routing.md)).

### Decisiones de arquitectura (ADRs)

| ADR                                                   | Decisión                                         |
| ----------------------------------------------------- | ------------------------------------------------ |
| [0001](docs/adr/0001-modular-monolith.md)             | Monolito modular                                 |
| [0002](docs/adr/0002-provider-ports.md)               | Proveedores externos detrás de interfaces        |
| [0003](docs/adr/0003-no-auth-in-mvp.md)               | Sin autenticación en el MVP local                |
| [0004](docs/adr/0004-deterministic-routing.md)        | El LLM no calcula rutas ni tiempos               |
| [0005](docs/adr/0005-defer-gtfs-transit.md)           | Tránsito diferido en Epic 4 (histórico)          |
| [0006](docs/adr/0006-valhalla-transit-cologne.md)     | Valhalla multimodal + GTFS (Colonia)             |
| [0009](docs/adr/0009-museum-official-site-scrape.md)  | Extractos de sitios oficiales de museos          |
| [0010](docs/adr/0010-bounded-place-web-enrichment.md) | Enriquecimiento web acotado (Wiki + web del POI) |
| [0011](docs/adr/0011-demo-read-only-mode.md)          | Modo demo de solo lectura (sin auth completa)    |

## Requisitos para desarrollo local

- Node.js 26 LTS.
- pnpm 12.25.1, instalado con `npm install -g pnpm@12.25.1`. Node 26 no distribuye Corepack.
- Docker Desktop o Docker Engine para PostgreSQL.
- No se requiere una API key para ejecutar el modo `mock`.

## Primeros pasos

Sigue [START-HERE.md](START-HERE.md). El resumen, desde la raíz:

```powershell
node -v
npm uninstall -g pnpm
npm install -g pnpm@12.25.1
pnpm -v
Copy-Item .env.example .env
pnpm install
pnpm lint
pnpm format:check
pnpm typecheck
pnpm test
pnpm build
docker compose up -d
pnpm --filter @intellitravel/api db:migrate
pnpm dev
curl.exe http://localhost:3000/api/v1/health
```

La API usa el `.env` de la raíz aunque pnpm ejecute cada paquete en su propio directorio. Vite lee ese mismo archivo y solo publica las variables `VITE_`. La web queda en `http://localhost:5173`.

### Demo con datos de ejemplo

Con PostgreSQL migrado, `pnpm --filter @intellitravel/api db:seed` crea un viaje de Kioto con un itinerario de 2 días y lo abre en `/trips/5d0e7a1c-3b2f-4c68-9a41-6e7f8d9c0b1a`. Es idempotente y no necesita claves. Más detalle en [START-HERE.md](START-HERE.md).

### Tests end-to-end

`pnpm e2e` compila la API y ejecuta Playwright con proveedores `mock` en puertos propios (3210 y 5210). Necesita PostgreSQL arrancado y migrado y, la primera vez, `pnpm --filter @intellitravel/web exec playwright install chromium`. Detalle en [START-HERE.md](START-HERE.md).

## Documentación

- [START-HERE.md](START-HERE.md): puesta en marcha, seed y E2E.
- `docs/`: [producto](docs/00-product-brief.md), [alcance](docs/01-mvp-scope.md), [arquitectura](docs/02-architecture.md), [modelo de dominio](docs/03-domain-model.md), [agente de IA](docs/04-ai-agent-design.md), [contratos API](docs/05-api-contracts.md), [proveedores y datos](docs/06-provider-and-data-policy.md), [roadmap](docs/07-roadmap-and-acceptance.md), [backlog MVP](docs/09-implementation-backlog.md) y [profesionalización](docs/11-professionalization-backlog.md).
- [docs/10-privacy-and-demo-checklist.md](docs/10-privacy-and-demo-checklist.md): privacidad, claves, límites y atribución antes de enseñar la demo.
- [docs/demo/](docs/demo/README.md): capturas PNG y preview ligero `intellitravel-demo-preview.webm` en la landing `/`.
- `docs/adr/`: decisiones de arquitectura (tabla anterior). Las reglas, skills y subagentes de Cursor están en `.cursor/`.

## Licencias y proveedores externos

Intellitravel no incluye ni redistribuye los datos de OpenStreetMap. Si se usa cartografía o datos OSM, hay que respetar sus licencias, atribución y políticas de los servicios elegidos. Consulta `docs/06-provider-and-data-policy.md` y la [checklist de privacidad](docs/10-privacy-and-demo-checklist.md) antes de habilitar endpoints públicos.
