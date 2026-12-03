# 11 — Backlog de profesionalización

Lista priorizada para elevar TravelMind del MVP local/portfolio hacia una demo pública segura y, después, hacia producto operable. No sustituye [09-implementation-backlog.md](./09-implementation-backlog.md) (MVP cerrado); lo continúa.

**Premisa:** el flujo vertical (viaje → lugares → itinerario → mapa → chat) está cerrado. El producto se define como portfolio reproducible ([00-product-brief.md](./00-product-brief.md)), sin autenticación multiusuario en el MVP local ([ADR-0003](./adr/0003-no-auth-in-mvp.md)). Priorizar percepción profesional y despliegue seguro, sin convertir el alcance en OTA/SaaS completo.

**Primer bloque:** Epic 7 (P0) **implementado**. **Epic 8 (P1)** **implementado**. Siguiente: Epic 9.

**Referencias:** [ADR-0011](./adr/0011-demo-read-only-mode.md) (modo demo solo lectura), [10-privacy-and-demo-checklist.md](./10-privacy-and-demo-checklist.md).

---

## Diagnóstico breve

| Fortaleza actual | Debilidad que se nota al profesionalizar |
| --- | --- |
| Monolito modular, puertos mock, contratos Zod, ADRs | API abierta a escritura; sin rate limit inbound |
| Flujo E2E local + seed Kioto | E2E fuera de CI; sin deploy/Docker de app |
| Chat + `modify_itinerary` en backend | UI de itinerario casi solo lectura; chat sin hidratar historial |
| Checklist de privacidad en docs | Modo demo solo-lectura no implementado en código |

---

## Epic 7 — P0 Demo segura y credibilidad

Primer sprint. Bloqueantes para enseñar o desplegar una demo pública sin auth completa.

- [x] 7.1 Modo demo de solo lectura (`DEMO_READ_ONLY`): middleware bloquea escritura; `GET /app/config` + UI solo lectura / seed Kioto. Ver [ADR-0011](./adr/0011-demo-read-only-mode.md).
- [x] 7.2 Rate limiting inbound (`API_RATE_LIMIT_*`) + cabeceras de seguridad + `API_BODY_LIMIT` en Nest (`apps/api`), sin dependencia Helmet (alternativa nativa).
- [x] 7.3 E2E en CI (`pnpm e2e` / Playwright) y `db:migrate` en [`.github/workflows/ci.yml`](../.github/workflows/ci.yml).
- [x] 7.4 Vídeo demo corto (`docs/demo/travelmind-demo.webm`, servido en `/demo/…`) + landing en `/`.

**Aceptación del epic:** una demo desplegada o compartida no acepta escrituras anónimas; CI ejecuta E2E mock; hay material visual mínimo para portfolio.

---

## Epic 8 — P1 Calidad de producto

Segundo sprint (ítems 5–7) y tercero (ítems 8–10).

- [x] 8.1 Historial de chat: `GET /trips/:id/messages` + hidratación en workspace.
- [x] 8.2 Edición visual: `POST …/itineraries/current/edit` (add/remove/move) + botones en panel; reutiliza `ModifyItinerary`.
- [x] 8.3 Cancelación con `AbortController` (chat, generate, edit) y botón Cancelar. SSE aplazado.
- [x] 8.4 Lista de viajes: `GET /trips`, `DELETE /trips/:id`, UI en `/trips`.
- [x] 8.5 Mobile: pestañas Chat / Itinerario / Mapa bajo `lg`.
- [x] 8.6 Refactor: `WorkspaceChat` / `WorkspaceItinerary` / `WorkspaceMap` / `WorkspaceIcons`.

**Aceptación:** el workspace se siente editable y persistente tras recarga; usable en móvil sin pelear tres paneles.

---

## Epic 9 — P2 Confianza en datos y asistente

- [ ] 9.1 Horarios de apertura con fuente fiable, o dejar de mostrar status ambiguo (`openingStatus` ≈ `unknown`).
- [ ] 9.2 Feedback del asistente (útil / no útil) + telemetría mínima de calidad.
- [ ] 9.3 OpenAPI/Swagger en runtime alineado con [05-api-contracts.md](./05-api-contracts.md).
- [ ] 9.4 Grounding visible en UI: etiquetar hecho recuperado vs. explicación general.
- [ ] 9.5 Caché de proveedores detrás de un puerto (in-memory compartido); sin Redis salvo ADR aprobado.

---

## Epic 10 — P3 Operación y producción

Solo cuando el objetivo deje de ser solo local. Auth requiere ADR que superseda o extienda ADR-0003.

- [ ] 10.1 Auth mínima (sesión o magic link) + aislamiento de viajes por usuario.
- [ ] 10.2 Dockerfiles API + web y Compose de stack completo; health listo para orquestador.
- [ ] 10.3 Logging estructurado (aprovechar `requestId` existente) + métricas básicas de latencia/errores/cuota.
- [ ] 10.4 Deploy (Fly/Railway/etc.) con migraciones en arranque, secretos y dominio; clave de tiles restringida por referer.
- [ ] 10.5 Backups de Postgres y política de retención de conversaciones.

---

## Epic 11 — P4 Polish

- [ ] 11.1 Design tokens + tipografía de marca (sin romper el sistema actual de golpe).
- [ ] 11.2 i18n (ES/EN).
- [ ] 11.3 Auditoría a11y (foco, teclado en mapa, contraste, `prefers-reduced-motion`).
- [ ] 11.4 Lazy-load de MapLibre / code-split del workspace.
- [ ] 11.5 Exportar itinerario (PDF / enlace de solo lectura / print CSS).
- [ ] 11.6 Clima, calendario, notificaciones, reservas — solo con requisito aprobado (fuera de visión actual).

---

## Orden de sprints

1. **Sprint 1:** Epic 7 (P0).
2. **Sprint 2:** Epic 8 ítems 8.1–8.3.
3. **Sprint 3:** Epic 8 ítems 8.4–8.6; empezar Epic 9 o 10 según si el objetivo pasa a producción.

## Fuera de alcance (salvo ADR nuevo)

Microservicios, Redis, vector DB, multiagente, OTA/pagos, GPS en vivo, GTFS-RT. Ver [AGENTS.md](../AGENTS.md).

## Cómo trabajar

Completa un epic (o un slice numerado) antes de ampliar el siguiente. Divide en PRs pequeños. No marques una casilla sin comprobar el comportamiento. Actualiza este documento y, si cambia una decisión, el ADR correspondiente.
