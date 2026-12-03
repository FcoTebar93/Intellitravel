# TravelMind — empezar aquí

TravelMind es un monorepo pnpm. El modo `mock` no necesita claves de proveedores.

## Requisitos

- Node.js 26 LTS (`>=26 <27`). Node 26 no incluye Corepack.
- pnpm 12.25.1, instalado con npm.
- Docker Desktop o Docker Engine para PostgreSQL.

Comprueba las versiones en PowerShell:

```powershell
node -v
npm uninstall -g pnpm
npm install -g pnpm@12.25.1
pnpm -v
```

Lo esperado es `v26.*` y `12.25.1`. Si el prefijo global de npm no tiene permisos, abre PowerShell con permisos suficientes para esa instalación.

## Instalación y calidad

Desde la raíz del repositorio:

```powershell
Copy-Item .env.example .env
pnpm install
pnpm lint
pnpm format:check
pnpm typecheck
pnpm test
pnpm build
```

`pnpm install` usa el lockfile. En CI el comando es `pnpm install --frozen-lockfile`.

## Base de datos y ejecución

```powershell
docker compose up -d
docker compose ps
pnpm --filter @travelmind/api db:migrate
pnpm dev
curl.exe http://localhost:3000/api/v1/health
```

`db:migrate` aplica las migraciones de Drizzle a la base indicada por `DATABASE_URL`. Hay que ejecutarlo antes de crear viajes.

La web queda en `http://localhost:5173`. Para parar PostgreSQL: `docker compose down`.

Si el puerto 5432 ya está ocupado por otro PostgreSQL, el contenedor no puede publicarlo. En tu `.env`, pon el mismo puerto libre en `POSTGRES_PORT` y en `DATABASE_URL`. Compose usa `POSTGRES_PORT` y, si no existe, publica 5432. `.env.example` mantiene 5432, que es el puerto documentado cuando está libre.

En PowerShell, `curl` es un alias de `Invoke-WebRequest`. Usa `curl.exe`.

## Demo con datos de ejemplo (seed)

Con PostgreSQL arrancado y migrado:

```powershell
pnpm --filter @travelmind/api db:seed
```

Compila la API y crea (o recrea) un viaje de **Kioto** de 2 días, ritmo equilibrado y a pie, con un itinerario ya generado (3 paradas de los fixtures `mock` y tramos estimados). Al final imprime el id y la ruta; con la web en marcha se abre en `http://localhost:5173/trips/5d0e7a1c-3b2f-4c68-9a41-6e7f8d9c0b1a`.

- Usa `DATABASE_URL` del `.env` de la raíz o del entorno. No necesita claves ni red.
- Es idempotente: borra solo el viaje con ese id fijo (y sus itinerarios y mensajes) y lo vuelve a crear. No toca otros viajes.
- Los lugares vienen de `apps/api/src/modules/places/fixtures.ts`. El seed lee el código compilado de `apps/api/dist`; por eso `db:seed` ejecuta `nest build` antes. Si lanzas `node apps/api/scripts/seed-demo.mjs` a mano, ejecuta antes `pnpm build`.
- Para volver a generar el itinerario desde la UI hace falta el modo `mock` de lugares, o Overpass con `OSM_APP_USER_AGENT` válido.

## Tests end-to-end (Playwright)

```powershell
pnpm --filter @travelmind/web exec playwright install chromium   # solo la primera vez
pnpm e2e
```

- **Requisitos**: PostgreSQL arrancado y migrado (`docker compose up -d` y `db:migrate`). `pnpm e2e` compila contratos y API y lanza Playwright, que arranca solo la API (`node dist/main.js`, puerto 3210) y Vite (puerto 5210). Esos puertos y `reuseExistingServer: false` evitan reutilizar tu `pnpm dev`.
- **Proveedores**: el test fuerza `PROVIDER_MODE`, `LLM_PROVIDER`, geocoding, lugares y routing en `mock`, y deja vacías `GEMINI_API_KEY` y `MAP_STYLE_URL`, aunque tu `.env` use Gemini u Overpass. No necesita claves ni red.
- **Base de datos**: usa `DATABASE_URL` del `.env`, o `E2E_DATABASE_URL` si quieres otra base. El test crea un viaje por la API y siembra un viaje E2E con id fijo (`--e2e`, sin itinerario); no toca el viaje de demo.
- **Alcance**: salud → crear viaje por la API → abrir → generar itinerario → ver paradas y avisos → comprobar que existe el contenedor del mapa → preguntar por un lugar y ver la respuesta del asistente `mock`. No comprueba que carguen teselas.
- **Por qué Playwright**: es la herramienta estándar para un E2E real con navegador; la alternativa nativa (solo `fetch` contra la API) no valida la UI. Es una `devDependency` de `apps/web` (junto con `@types/node` para tipar la config) y no entra en el bundle.
- Se ejecuta con `pnpm --filter @travelmind/web e2e` si la API ya está compilada (`pnpm build`).
- La CI actual no ejecuta el E2E (necesitaría instalar el navegador); se lanza en local.

## Variables de entorno

Hay un solo `.env` en la raíz. `.env.example` se versiona; `.env` no.

- La API llama a `process.loadEnvFile` con la ruta absoluta de ese archivo. La busca subiendo desde el módulo hasta `pnpm-workspace.yaml`, así que funciona aunque el proceso arranque dentro de `apps/api`.
- Si `.env` no existe, la API sigue con las variables del proceso y Zod indica cuáles faltan. Los tests y la CI no necesitan el archivo.
- Una variable que ya exista en el proceso no se pisa.
- Vite usa `envDir` en la raíz y `envPrefix` `VITE_`. El navegador solo recibe esas variables, además de las marcas propias de Vite (`MODE`, `DEV`, `PROD`, `SSR`, `BASE_URL`).
- `DATABASE_URL`, `WEB_ORIGIN` y las claves de proveedor se quedan en el servidor. No les pongas el prefijo `VITE_`.

Para comprobar que el directorio de trabajo no importa, con la API ya compilada:

```powershell
Set-Location apps\api
node dist\main.js
```

## Primer commit

Este paso es manual y va después de que lint, typecheck, test y build hayan pasado. El bootstrap no crea el commit.

```powershell
git status
git diff
git add .
git status
git commit -m "Bootstrap the TravelMind monorepo."
```

El segundo `git status` tiene que mostrar `.env` como ignorado. No uses `git add -f` con ese archivo. No hace falta configurar un remoto ni hacer push para cerrar el Milestone 0.
