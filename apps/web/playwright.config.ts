import { fileURLToPath } from "node:url";
import { defineConfig, devices } from "@playwright/test";
import {
  API_BASE_URL,
  API_PORT,
  WEB_BASE_URL,
  WEB_PORT,
  mockProviderEnv,
} from "./e2e/constants.js";

const webDir = fileURLToPath(new URL(".", import.meta.url));
const apiDir = fileURLToPath(new URL("../api/", import.meta.url));

// PostgreSQL tiene que estar arrancado y migrado. DATABASE_URL sale del .env
// de la raíz (lo lee la API) o de E2E_DATABASE_URL si quieres otra base.
const databaseEnv: Record<string, string> = process.env.E2E_DATABASE_URL
  ? { DATABASE_URL: process.env.E2E_DATABASE_URL }
  : {};

export default defineConfig({
  testDir: "./e2e",
  testMatch: "**/*.spec.ts",
  globalSetup: "./e2e/global-setup.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: [["list"]],
  use: {
    baseURL: WEB_BASE_URL,
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      // Requiere `pnpm build` previo (el script raíz `pnpm e2e` ya lo hace).
      command: "node dist/main.js",
      cwd: apiDir,
      url: `${API_BASE_URL}/health`,
      reuseExistingServer: false,
      timeout: 60_000,
      env: {
        ...mockProviderEnv,
        ...databaseEnv,
        PORT: String(API_PORT),
        WEB_ORIGIN: WEB_BASE_URL,
      },
    },
    {
      command: `pnpm exec vite --host localhost --port ${WEB_PORT} --strictPort --bypass-lock`,
      cwd: webDir,
      url: WEB_BASE_URL,
      reuseExistingServer: false,
      timeout: 60_000,
      env: { VITE_API_BASE_URL: API_BASE_URL },
    },
  ],
});
