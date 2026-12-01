// Seed del viaje de demostración (Kioto) con datos de los fixtures `mock`.
//
// Uso (desde la raíz): pnpm --filter @travelmind/api db:seed
//   --e2e   siembra un viaje aparte para Playwright, sin itinerario.
//   --json  imprime solo un JSON con el id y la ruta (lo usa el E2E).
//
// Es idempotente: borra el viaje con el id fijo (las filas hijas se borran en
// cascada) y lo vuelve a crear. No toca ningún otro viaje. No usa red ni
// claves. Importa el código compilado de `dist/`, por lo que `db:seed` compila
// primero la API; si ejecutas este archivo a mano, ejecuta antes `pnpm build`.

import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { drizzle } from "drizzle-orm/node-postgres";
import { eq } from "drizzle-orm";
import pg from "pg";

const scriptUrl = import.meta.url;
const distDir = path.join(path.dirname(fileURLToPath(scriptUrl)), "..", "dist");

if (!existsSync(path.join(distDir, "main.js"))) {
  console.error(
    "Falta apps/api/dist. Ejecuta `pnpm --filter @travelmind/api build` o usa `pnpm --filter @travelmind/api db:seed`.",
  );
  process.exit(1);
}

const load = (relative) => import(pathToFileURL(path.join(distDir, relative)));
const { loadRootEnv } = await load("infrastructure/config/load-env.js");
const schema = await load("infrastructure/database/schema.js");
const { mockPlaces } = await load("modules/places/fixtures.js");
const { MockRoutingProvider } = await load(
  "modules/routing/routing-provider.js",
);

const args = new Set(process.argv.slice(2));
const e2e = args.has("--e2e");
const jsonOnly = args.has("--json");

// Ids fijos y válidos como UUID v4 para que el viaje se pueda abrir siempre en
// la misma URL.
const DEMO_TRIP_ID = "5d0e7a1c-3b2f-4c68-9a41-6e7f8d9c0b1a";
const E2E_TRIP_ID = "7e2e0000-0000-4000-8000-000000000001";

const tripId = e2e ? E2E_TRIP_ID : DEMO_TRIP_ID;
const trip = {
  id: tripId,
  destinationQuery: "Kyoto",
  destinationName: "Kyoto, Japan",
  destinationLat: 35.0116,
  destinationLon: 135.7681,
  durationDays: 2,
  interests: ["museos", "templos", "gastronomía"],
  freeTextPreferences: e2e
    ? "Viaje de prueba E2E (datos mock)."
    : "Viaje de demostración con datos mock.",
  pace: "balanced",
  transportMode: "walking",
};

// Paradas por día, por id de proveedor de los fixtures de Kioto.
const dayPlan = [
  {
    title: "Día 1",
    stops: [
      [
        "node:1001",
        90,
        "Museo nacional con colección de arte y cultura de Kioto.",
      ],
      [
        "node:1002",
        75,
        "Templo budista cercano, afín a tu interés por los templos.",
      ],
    ],
  },
  {
    title: "Día 2",
    stops: [
      [
        "node:1003",
        60,
        "Restaurante del mercado, afín a tu interés por la gastronomía.",
      ],
    ],
  },
];

const travelModes = ["walking", "cycling", "driving", "transit"];
const calculatedAt = new Date("2026-01-01T00:00:00.000Z");

/** UUID determinista (misma forma que los ids de lugares de los fixtures). */
function deterministicUuid(label) {
  const bytes = Buffer.from(
    createHash("sha1")
      .update(`travelmind:seed:${label}`)
      .digest()
      .subarray(0, 16),
  );
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function fixtureFor(providerPlaceId) {
  const place = mockPlaces.find(
    (entry) => entry.providerPlaceId === providerPlaceId,
  );
  if (!place) {
    throw new Error(`Fixture de lugar desconocido: ${providerPlaceId}`);
  }
  return place;
}

async function buildDays() {
  const routing = new MockRoutingProvider();
  const days = [];

  for (const [dayIndex, plan] of dayPlan.entries()) {
    const dayId = deterministicUuid(`${tripId}:day:${dayIndex + 1}`);
    const stops = plan.stops.map(
      ([providerPlaceId, minutes, reason], index) => {
        const place = fixtureFor(providerPlaceId);
        return {
          id: deterministicUuid(`${tripId}:stop:${dayIndex + 1}:${index + 1}`),
          dayId,
          placeId: place.id,
          position: index + 1,
          estimatedVisitMinutes: minutes,
          reason,
          openingStatus: "unknown",
          name: place.name,
          category: place.category,
          latitude: place.latitude,
          longitude: place.longitude,
          provider: place.provider,
          providerPlaceId: place.providerPlaceId,
          sourceUrl: place.sourceUrl,
        };
      },
    );

    const segments = [];
    for (let index = 1; index < stops.length; index += 1) {
      const from = stops[index - 1];
      const to = stops[index];
      const waypoints = [from, to].map((stop) => ({
        latitude: stop.latitude,
        longitude: stop.longitude,
      }));
      const estimates = {};
      let geometry = null;
      let transitSummary = null;
      for (const mode of travelModes) {
        const response = await routing.route({
          mode,
          waypoints,
          includeGeometry: mode === "walking",
        });
        estimates[mode] = {
          distanceMeters: response.distanceMeters,
          durationSeconds: response.durationSeconds,
          available: true,
        };
        if (mode === "transit") {
          transitSummary = response.transitSummary;
        }
        if (mode === "walking") {
          geometry = response.geometry;
        }
      }
      segments.push({
        id: deterministicUuid(`${tripId}:segment:${dayIndex + 1}:${index}`),
        dayId,
        fromStopId: from.id,
        toStopId: to.id,
        estimates,
        transitSummary,
        geometry,
        provider: "mock",
        calculatedAt,
        isEstimate: true,
      });
    }

    const visitMinutes = stops.reduce(
      (sum, stop) => sum + stop.estimatedVisitMinutes,
      0,
    );
    days.push({
      id: dayId,
      dayNumber: dayIndex + 1,
      title: plan.title,
      notes: `Unos ${visitMinutes} min de visitas, sin contar los trayectos a pie.`,
      stops,
      segments,
    });
  }

  return days;
}

async function seed(database) {
  const days = await buildDays();
  const stops = days.flatMap((day) => day.stops);
  const segments = days.flatMap((day) => day.segments);
  const usedPlaces = [
    ...new Set(stops.map((stop) => stop.providerPlaceId)),
  ].map(fixtureFor);

  await database.transaction(async (tx) => {
    // Cascada: itinerario, revisiones, días, paradas, tramos y mensajes.
    await tx.delete(schema.trips).where(eq(schema.trips.id, tripId));
    await tx.insert(schema.trips).values(trip);

    await tx
      .insert(schema.places)
      .values(
        usedPlaces.map((place) => ({
          id: place.id,
          provider: place.provider,
          providerPlaceId: place.providerPlaceId,
          name: place.name,
          category: place.category,
          latitude: place.latitude,
          longitude: place.longitude,
          sourceUrl: place.sourceUrl,
          attribution: place.attribution,
          lastFetchedAt: new Date(place.lastFetchedAt),
          tags: place.tags,
        })),
      )
      .onConflictDoNothing();

    if (e2e) {
      return;
    }

    const itineraryRows = await tx
      .insert(schema.itineraries)
      .values({ tripId, status: "ready" })
      .returning();
    const revisionRows = await tx
      .insert(schema.itineraryRevisions)
      .values({
        itineraryId: itineraryRows[0].id,
        revisionNumber: 1,
        planningSummary:
          "Itinerario de demostración: 3 paradas en 2 días por Kioto, con lugares de los fixtures mock y tramos estimados.",
        createdBy: "assistant",
        warnings: ["Opening hours were not verified for these places."],
      })
      .returning();
    const revisionId = revisionRows[0].id;

    await tx.insert(schema.itineraryDays).values(
      days.map((day) => ({
        id: day.id,
        revisionId,
        dayNumber: day.dayNumber,
        title: day.title,
        notes: day.notes,
      })),
    );
    await tx.insert(schema.itineraryStops).values(stops);
    if (segments.length > 0) {
      await tx.insert(schema.routeSegments).values(segments);
    }
  });
}

loadRootEnv(scriptUrl);
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error("Falta DATABASE_URL (en el .env de la raíz o en el entorno).");
  process.exit(1);
}

const pool = new pg.Pool({ connectionString: databaseUrl });
try {
  await seed(drizzle(pool, { schema }));
} catch (error) {
  const message = error instanceof Error ? error.message : "error desconocido";
  console.error(
    `No se ha podido sembrar la demo: ${message}. ¿Está PostgreSQL arrancado y migrado (db:migrate)?`,
  );
  process.exitCode = 1;
} finally {
  await pool.end();
}

if (process.exitCode !== 1) {
  const route = `/trips/${tripId}`;
  if (jsonOnly) {
    console.log(JSON.stringify({ tripId, path: route }));
  } else {
    console.log(`Viaje ${e2e ? "E2E" : "de demostración"} listo.`);
    console.log(`  id:  ${tripId}`);
    console.log(`  URL: ${route}  (p. ej. http://localhost:5173${route})`);
    console.log(
      e2e
        ? "  Sin itinerario: lo genera el test."
        : "  Itinerario: revisión 1 con 3 paradas.",
    );
  }
}
