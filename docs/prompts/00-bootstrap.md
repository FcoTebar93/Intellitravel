# Prompt 00 — Bootstrap del repositorio

Actúa como agente principal de ingeniería de TravelMind. Lee primero `AGENTS.md` y los documentos `docs/00-product-brief.md`, `docs/01-mvp-scope.md`, `docs/02-architecture.md`, `docs/07-roadmap-and-acceptance.md` y `docs/08-cursor-workflow.md`.

Todavía no implementes la aplicación completa.

Tu tarea en esta primera interacción es:
1. Inspeccionar el repositorio y detectar si está vacío o contiene código.
2. Resumir la arquitectura y decisiones que debes respetar.
3. Proponer un plan de bootstrap mínimo para Milestone 0: pnpm workspaces, `apps/api`, `apps/web`, `packages/contracts`, configuración TypeScript, lint/format, Docker Compose con PostgreSQL, health endpoint y CI básico.
4. Enumerar los comandos y dependencias que propones, justificando cada dependencia no trivial.
5. Identificar incompatibilidades o decisiones aún no resueltas.
6. Definir los criterios de aceptación y comandos de verificación.

No añadas Redis, microservicios, auth, vector DB, LangGraph ni proveedores comerciales obligatorios. El proyecto debe arrancar en `mock` sin claves externas.

No modifiques archivos hasta presentar el plan y recibir mi aprobación explícita. Si el repositorio contiene una decisión o código contradictorio, informa primero y no lo sobrescribas.
