# 09 — Backlog inicial de implementación

Este backlog está pensado para ejecutarse con Cursor en tareas pequeñas. No pedir a Agent que ejecute todos los bloques de una vez.

## Epic 0 — Bootstrap

- [ ] 0.1 Crear monorepo pnpm y scripts raíz.
- [ ] 0.2 Configurar TypeScript strict, lint y formatter.
- [ ] 0.3 Crear app NestJS y endpoint `/api/v1/health`.
- [ ] 0.4 Crear app React/Vite con layout base.
- [ ] 0.5 Crear `packages/contracts` y comprobar imports desde ambas apps.
- [ ] 0.6 Añadir PostgreSQL en Docker Compose y conexión de API.
- [ ] 0.7 Configurar CI con lint, typecheck, test y build.
- [ ] 0.8 Documentar comandos locales y `.env.example`.

## Epic 1 — Trips

- [x] 1.1 Definir schemas Zod de Trip.
- [x] 1.2 Definir tabla Drizzle y migración.
- [x] 1.3 Implementar repositorio y caso de uso CreateTrip.
- [x] 1.4 Implementar GET trip y errores normalizados.
- [x] 1.5 Añadir tests unitarios e integración.
- [x] 1.6 Crear formulario básico de creación de viaje.
- [x] 1.7 Mostrar detalle y preferencias del viaje.

## Epic 2 — Lugares

- [x] 2.1 Definir modelo Place y schemas compartidos.
- [x] 2.2 Implementar `PlacesProvider` y `MockPlacesProvider`.
- [x] 2.3 Crear fixtures deterministas (por ejemplo Kyoto y Valencia).
- [x] 2.4 Implementar `PlacesModule` y endpoint de búsqueda.
- [x] 2.5 Añadir adaptador OSM de búsqueda acotada y cache, detrás de configuración.
- [x] 2.6 Normalizar categorías, tags y enlaces de fuente.
- [x] 2.7 Añadir tests de proveedor caído, rate limit y resultados duplicados.

## Epic 3 — Mapa y rutas

- [x] 3.1 Integrar MapLibre y configuración de estilo.
- [x] 3.2 Mostrar mapa con atribución y estado de error.
- [x] 3.3 Renderizar pins desde Place normalizado.
- [x] 3.4 Implementar `RoutingProvider` y `MockRoutingProvider`.
- [x] 3.5 Renderizar geometría GeoJSON de un route segment.
- [x] 3.6 Añadir adaptador de routing peatonal demo y cache.
- [x] 3.7 Añadir validaciones para rutas ausentes y tiempos estimados.

## Epic 4 — Itinerarios

- [x] 4.1 Definir Itinerary, Revision, Day, Stop y RouteSegment.
- [x] 4.2 Implementar migraciones y repositorios.
- [x] 4.3 Implementar generador mock estructurado.
- [x] 4.4 Implementar ranking de candidatos por intereses.
- [x] 4.5 Implementar selector estructurado de paradas con IDs existentes. (Generar itinerario usa `proposeItinerary`: Gemini con salida JSON si el modelo es `gemini`, reparto determinista con `mock`; IDs validados y ranking como fallback. Gemini sigue sin verificarse contra la API real.)
- [x] 4.6 Implementar optimización determinista de orden para conjuntos pequeños.
- [x] 4.7 Calcular tramos con RoutingProvider.
- [x] 4.8 Validar duración estimada diaria y límites del MVP.
- [x] 4.9 Persistir revisión nueva sin sobrescribir la anterior.
- [x] 4.10 Mostrar itinerary list y route line en UI.

## Epic 5 — Conversación y guía

- [x] 5.1 Definir contrato de mensaje y respuesta del asistente.
- [x] 5.2 Implementar ConversationRepository.
- [x] 5.3 Implementar MockLlmProvider.
- [x] 5.4 Implementar clasificación de intención con schema.
- [x] 5.5 Implementar flujo ask-about-place con contexto y fuentes.
- [x] 5.6 Implementar preguntas de aclaración en planificación.
- [x] 5.7 Añadir Gemini como adaptador opcional.
- [x] 5.8 Añadir pruebas de salida malformada y prompt injection en contenido recuperado.

Nota Epic 5: `POST /trips/:tripId/messages` + tabla `conversation_messages` + `classifyIntent`/`explainPlace`. La UI del workspace envía el chat del viaje a ese endpoint y muestra fuentes. `modify_itinerary` añade, quita o mueve una parada: nueva revisión, recálculo de los días afectados y aviso en el panel. Gemini (5.7) está probado con `fetch` simulado, no contra la API real.

Nota Epic 5 (selección en mapa): al pulsar un marcador (lugar cercano o parada) el workspace muestra su ficha (`GET /places/:placeId/details`) y «Preguntar al asistente» envía `{ text, placeId }` a `POST /trips/:tripId/messages`. Si el lugar tiene `wikipediaUrl`, el backend añade opcionalmente un extracto de Wikipedia a los hechos y a las fuentes (`WIKIPEDIA_PROVIDER=mock|mediawiki`, ver `docs/06`). El proveedor `mediawiki` está probado con `fetch` simulado, no contra la API real.

## Epic 6 — Demo y calidad

- [x] 6.1 Añadir dataset de demo y script de seed. (`pnpm --filter @travelmind/api db:seed`: viaje de Kioto con itinerario mock, idempotente por id fijo. Ver START-HERE.)
- [x] 6.2 Añadir empty/loading/error states a todas las pantallas.
- [x] 6.3 Añadir E2E del flujo crear → planificar → ver mapa → preguntar. (Playwright en `apps/web/e2e`, `pnpm e2e`, proveedores mock. El mapa solo comprueba que existe el contenedor, no las teselas. Requiere PostgreSQL migrado; no está en la CI.)
- [x] 6.4 Añadir una sección de arquitectura y ADRs al README.
- [x] 6.5 Capturar screenshots y grabar demo corta. (PNG + `travelmind-demo.webm` en `docs/demo/`; landing en `/`; script `apps/web/scripts/capture-demo.mjs`.)
- [~] 6.6 Verificar que se puede ejecutar todo sin API key. **Cancelada/omitida: excluido a petición: no se verifica el modo sin API key en este epic.**
- [x] 6.7 Revisar privacidad, claves, límites y atribución. (`docs/10-privacy-and-demo-checklist.md`.)

## Post-MVP — Tránsito Valhalla + GTFS

- [x] ADR-0006: Valhalla multimodal contra servidor público Colonia/Bonn.
- [x] Modo `transit` en contratos y estimaciones de tramo.
- [x] `ROUTING_PROVIDER=valhalla` + `VALHALLA_BASE_URL` (default `https://valhalla.bwnkl.de`).
- [x] UI «Transporte» en tiempos entre paradas.
- [x] Smoke manual Colonia con `ROUTING_PROVIDER=valhalla` (POST multimodal a `valhalla.bwnkl.de` OK; no en CI).

## Post-MVP — Enriquecimiento web acotado

- [x] [ADR-0010](./adr/0010-bounded-place-web-enrichment.md): híbrido gratuito (resolver Wikipedia por nombre+ciudad + scrape del `website` del POI). Aceptada e implementada (`WIKIPEDIA_PROVIDER`, `PLACE_WEBSITE_PROVIDER`).

## Post-MVP — Profesionalización

El backlog priorizado (demo segura, UX, ops, polish) vive en [11-professionalization-backlog.md](./11-professionalization-backlog.md). Primer bloque: Epic 7 (P0). Modo demo solo lectura: [ADR-0011](./adr/0011-demo-read-only-mode.md).

## Orden recomendado

Completa un epic antes de empezar el siguiente, salvo que haya una dependencia clara que justifique un slice vertical compartido. Dentro de cada epic, divide las tareas en PRs o commits pequeños. No marques una casilla por haber creado archivos: marca solo después de comprobar el comportamiento.
