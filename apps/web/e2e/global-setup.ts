import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const apiDir = fileURLToPath(new URL("../../api/", import.meta.url));

interface SeedResult {
  tripId: string;
}

function isSeedResult(value: unknown): value is SeedResult {
  return (
    typeof value === "object" &&
    value !== null &&
    "tripId" in value &&
    typeof value.tripId === "string"
  );
}

/**
 * Siembra un viaje de Kioto con coordenadas y sin itinerario. Con geocoding
 * `mock` la API no puede geocodificar, así que el viaje que planifica el test
 * se crea con el seed (datos de los fixtures mock, sin red ni claves).
 */
export default function globalSetup(): void {
  const output = execFileSync(
    process.execPath,
    ["scripts/seed-demo.mjs", "--e2e", "--json"],
    {
      cwd: apiDir,
      encoding: "utf8",
      env: {
        ...process.env,
        ...(process.env.E2E_DATABASE_URL
          ? { DATABASE_URL: process.env.E2E_DATABASE_URL }
          : {}),
      },
    },
  );

  const parsed: unknown = JSON.parse(output.trim());
  if (!isSeedResult(parsed)) {
    throw new Error("El seed E2E no ha devuelto un tripId.");
  }

  process.env.E2E_TRIP_ID = parsed.tripId;
}
