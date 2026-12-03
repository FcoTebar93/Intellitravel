# 02 — Arquitectura técnica

## Decisión principal

Monolito modular + monorepo TypeScript. No introducir microservicios en el MVP.

## Stack

| Capa | Tecnología | Motivo |
|---|---|---|
| Monorepo | pnpm workspaces | Compartir contratos y scripts con poco overhead |
| Frontend | React + TypeScript + Vite | Ecosistema amplio y fácil de desplegar |
| UI | Tailwind CSS | Estilos rápidos y consistentes |
| Estado servidor | TanStack Query | Cache y sincronización de datos API |
| Routing frontend | React Router | Navegación entre setup y workspace |
| Mapa | MapLibre GL JS | Renderizado independiente de proveedor |
| Backend | NestJS + TypeScript | Módulos, DI, validación y REST |
| API schema | OpenAPI | Contrato visible y verificable |
| Contratos compartidos | Zod | Validación runtime y tipos compartidos |
| Base de datos | PostgreSQL | Persistencia relacional madura |
| ORM/migraciones | Drizzle ORM | SQL explícito y tipado |
| Testing | Vitest (packages/web), Jest o Vitest compatible (api), Supertest | Unitarios e integración |
| Infraestructura local | Docker Compose | PostgreSQL reproducible |

Las versiones concretas deben fijarse al iniciar el repositorio y mantenerse en el lockfile. No actualizar dependencias mayores automáticamente durante una feature.

## Estructura objetivo

```text
travelmind/
├── apps/
│   ├── api/
│   │   └── src/
│   │       ├── modules/
│   │       │   ├── trips/
│   │       │   ├── places/
│   │       │   ├── itineraries/
│   │       │   ├── conversations/
│   │       │   ├── assistant/
│   │       │   └── providers/
│   │       ├── infrastructure/
│   │       └── main.ts
│   └── web/
│       └── src/
│           ├── app/
│           ├── features/
│           │   ├── trip-setup/
│           │   ├── trip-workspace/
│           │   ├── itinerary/
│           │   ├── map/
│           │   ├── assistant/
│           │   └── places/
│           └── shared/
├── packages/
│   └── contracts/
│       └── src/
├── docs/
├── .cursor/
├── docker-compose.yml
├── pnpm-workspace.yaml
└── package.json
```

La estructura puede refinarse al generar el scaffold, pero se debe conservar la separación entre aplicaciones, contratos y documentación.

## Módulos del backend

- **TripsModule:** creación, consulta y actualización de viajes.
- **PlacesModule:** búsqueda, normalización, cache y detalle de lugares.
- **ItinerariesModule:** generación, versionado, optimización y validación de itinerarios.
- **ConversationsModule:** mensajes asociados a un viaje y contexto conversacional.
- **AssistantModule:** orquestación de intención, tools y respuesta.
- **ProvidersModule:** selección e inyección de proveedores externos.

Los módulos pueden compartir interfaces de dominio, pero no deben importar internals arbitrarios de otros módulos. Preferir servicios públicos y contratos explícitos.

## Capas por módulo

Separar, según la complejidad real:
- `domain`: entidades, value objects, reglas y puertos.
- `application`: casos de uso y orquestación.
- `infrastructure`: Drizzle, APIs externas y adaptadores.
- `presentation`: controladores REST, DTOs y mapeo HTTP.

No crear carpetas vacías o capas ceremoniales si no añaden una separación útil. La lógica de dominio no puede importar NestJS ni SDKs externos.

## Frontend

- La UI consume la API mediante un cliente tipado.
- TanStack Query gestiona datos remotos y cache.
- Componentes de mapa reciben modelos normalizados; no conocen Overpass, Nominatim ni el proveedor de rutas.
- El chat y el mapa comparten `tripId`, `selectedDay` y `selectedPlaceId` a través del estado de página o store pequeño; no crear un estado global prematuro.
- El frontend nunca recibe claves secretas de proveedores.

## Flujos principales

### Crear viaje

`TripSetup UI → POST /trips → TripsController → CreateTripUseCase → TripsRepository → PostgreSQL`

### Generar itinerario

`UI → POST /trips/:id/itineraries/generate → PlanningUseCase → PlacesProvider → LLMProvider (selección estructurada) → ItineraryOptimizer → RoutingProvider → ItineraryValidator → persistencia de revisión`

### Consultar un lugar

`UI → POST /trips/:id/messages → AssistantUseCase → recuperar contexto del viaje/lugar → LLMProvider → respuesta con fuentes → persistencia`

## Decisiones técnicas explícitas

- No PostGIS inicialmente: almacenar latitud/longitud numéricas y usar routing externo. Añadir PostGIS solo si aparecen consultas espaciales complejas.
- No Redis inicialmente: cache en PostgreSQL o memoria acotada en el proceso para desarrollo; abstraer cache si luego hace falta distribuirla.
- No colas inicialmente: las operaciones son síncronas y de alcance pequeño. Si se vuelven largas, introducir trabajo asíncrono con estado explícito.
- No WebSockets inicialmente. REST es suficiente; streaming SSE se puede añadir cuando el flujo esté estable.
- No almacenar teselas ni hacer descargas offline.
