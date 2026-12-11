import { HttpStatus } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import {
  apiErrorBodySchema,
  itinerarySchema,
  type Itinerary,
} from "@intellitravel/contracts";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { fileURLToPath } from "node:url";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { AppEnv } from "../../infrastructure/config/env.js";
import { loadRootEnv } from "../../infrastructure/config/load-env.js";
import type { Database } from "../../infrastructure/database/database.js";
import {
  DRIZZLE,
  DatabaseModule,
} from "../../infrastructure/database/database.module.js";
import {
  itineraries,
  itineraryRevisions,
  trips,
} from "../../infrastructure/database/schema.js";
import { ApiExceptionFilter } from "../../infrastructure/http/api-exception.filter.js";
import { AssistantModule } from "../assistant/assistant.module.js";
import { GeocodingModule } from "../geocoding/geocoding.module.js";
import { PlacesModule } from "../places/places.module.js";
import { RoutingModule } from "../routing/routing.module.js";
import { TripsModule } from "../trips/trips.module.js";
import { ItinerariesModule } from "./itineraries.module.js";

const migrationsFolder = fileURLToPath(
  new URL("../../../drizzle", import.meta.url),
);

// Matches the mock Kyoto fixtures (museum, temple, restaurant).
const kyoto = { lat: 34.9949, lon: 135.785 };

describe("itinerary persistence", () => {
  let app: Awaited<ReturnType<typeof createApp>>;
  let database: Database;

  beforeAll(async () => {
    const testUrl = await provisionTestDatabase(requireDatabaseUrl());
    app = await createApp(testUrl);
    database = app.get(DRIZZLE);
  }, 60000);

  beforeEach(async () => {
    await database.delete(trips);
  });

  afterAll(async () => {
    await app?.close();
  });

  async function insertTrip(
    overrides: Partial<typeof trips.$inferInsert> = {},
  ): Promise<string> {
    const rows = await database
      .insert(trips)
      .values({
        destinationQuery: "Kyoto, Japan",
        destinationName: "Kyoto",
        destinationLat: kyoto.lat,
        destinationLon: kyoto.lon,
        durationDays: 1,
        interests: ["museos", "templos", "restaurantes"],
        freeTextPreferences: "",
        pace: "balanced",
        transportMode: "walking",
        ...overrides,
      })
      .returning({ id: trips.id });
    const id = rows[0]?.id;
    if (!id) {
      throw new Error("Trip insert failed");
    }
    return id;
  }

  it("generates, persists and re-reads an itinerary", async () => {
    const tripId = await insertTrip();

    const created = await request(app.getHttpServer())
      .post(`/api/v1/trips/${tripId}/itineraries/generate`)
      .send({});

    expect(created.status).toBe(HttpStatus.CREATED);
    const generated = itinerarySchema.parse(created.body);
    expect(generated.revisionNumber).toBe(1);
    expect(generated.days).toHaveLength(1);
    const day = generated.days[0];
    expect(day?.stops).toHaveLength(3);
    expect(day?.segments).toHaveLength(2);
    expect(day?.segments[0]?.estimates.walking.available).toBe(true);
    expect(day?.segments[0]?.geometry).not.toBeNull();

    const loaded = await request(app.getHttpServer()).get(
      `/api/v1/trips/${tripId}/itineraries/current`,
    );

    expect(loaded.status).toBe(HttpStatus.OK);
    expect(itinerarySchema.parse(loaded.body)).toEqual(generated);
  });

  it("appends a new revision without overwriting the previous one", async () => {
    const tripId = await insertTrip();

    const first = await generate(tripId);
    const second = await generate(tripId);

    expect(first.id).toBe(second.id);
    expect(first.revisionNumber).toBe(1);
    expect(second.revisionNumber).toBe(2);
    expect(second.days[0]?.id).not.toBe(first.days[0]?.id);

    const itineraryRows = await database
      .select()
      .from(itineraries)
      .where(eq(itineraries.tripId, tripId));
    expect(itineraryRows).toHaveLength(1);
    const revisions = await database
      .select()
      .from(itineraryRevisions)
      .where(eq(itineraryRevisions.itineraryId, first.id));
    expect(revisions.map((row) => row.revisionNumber).sort()).toEqual([1, 2]);

    const current = await request(app.getHttpServer()).get(
      `/api/v1/trips/${tripId}/itineraries/current`,
    );
    expect(itinerarySchema.parse(current.body).revisionNumber).toBe(2);
  });

  it("serialises concurrent generations into distinct revisions", async () => {
    const tripId = await insertTrip();

    const results = await Promise.all([generate(tripId), generate(tripId)]);

    expect(results.map((item) => item.revisionNumber).sort()).toEqual([1, 2]);
  });

  it("returns ITINERARY_VALIDATION_FAILED when the trip has no coordinates", async () => {
    const tripId = await insertTrip({
      destinationLat: null,
      destinationLon: null,
    });

    const response = await request(app.getHttpServer())
      .post(`/api/v1/trips/${tripId}/itineraries/generate`)
      .send({});

    expect(response.status).toBe(HttpStatus.UNPROCESSABLE_ENTITY);
    expect(apiErrorBodySchema.parse(response.body).error.code).toBe(
      "ITINERARY_VALIDATION_FAILED",
    );
  });

  it("returns NOT_FOUND when no itinerary exists or the trip is unknown", async () => {
    const tripId = await insertTrip();

    const noItinerary = await request(app.getHttpServer()).get(
      `/api/v1/trips/${tripId}/itineraries/current`,
    );
    const unknownTrip = await request(app.getHttpServer()).get(
      "/api/v1/trips/6b9f1c0e-1a2b-4c3d-8e9f-0a1b2c3d4e5f/itineraries/current",
    );

    expect(noItinerary.status).toBe(HttpStatus.NOT_FOUND);
    expect(unknownTrip.status).toBe(HttpStatus.NOT_FOUND);
    expect(apiErrorBodySchema.parse(noItinerary.body).error.code).toBe(
      "NOT_FOUND",
    );
  });

  async function generate(tripId: string): Promise<Itinerary> {
    const response = await request(app.getHttpServer())
      .post(`/api/v1/trips/${tripId}/itineraries/generate`)
      .send({});
    expect(response.status).toBe(HttpStatus.CREATED);
    return itinerarySchema.parse(response.body);
  }
});

async function createApp(connectionString: string) {
  const env: AppEnv = {
    PORT: 3000,
    DATABASE_URL: connectionString,
    WEB_ORIGIN: "http://localhost:5173",
    DEMO_READ_ONLY: false,
    API_RATE_LIMIT_MAX: 120,
    API_RATE_LIMIT_WINDOW_MS: 60_000,
    API_BODY_LIMIT: "64kb",
    PROVIDER_MODE: "mock",
    LLM_PROVIDER: "mock",
    GEMINI_API_KEY: "",
    GEMINI_MODEL: "",
    GROQ_API_KEY: "",
    GROQ_MODEL: "openai/gpt-oss-20b",
    GEOCODING_PROVIDER: "mock",
    PLACES_PROVIDER: "mock",
    WIKIPEDIA_PROVIDER: "mock",
    WIKIDATA_PROVIDER: "mock",
    OPENING_HOURS_PROVIDER: "mock",
    OFFICIAL_SITE_PROVIDER: "mock",
    PLACE_WEBSITE_PROVIDER: "mock",
    ROUTING_PROVIDER: "mock",
    VALHALLA_BASE_URL: "https://valhalla.bwnkl.de",
    MAP_STYLE_URL: "",
    OSM_APP_USER_AGENT: "",
    OVERPASS_ENDPOINTS: "",
    GOOGLE_MAPS_API_KEY: "",
    WEB_SEARCH_PROVIDER: "mock",
    TAVILY_API_KEY: "",
    BRAVE_SEARCH_API_KEY: "",
    EMBEDDING_PROVIDER: "mock",
    TOPIC_PACK_PROVIDER: "none",
    KNOWLEDGE_WORKER_ENABLED: false,
    KNOWLEDGE_WORKER_POLL_MS: 2000,
    KNOWLEDGE_MAX_SEARCHES_PER_BUILD: 8,
    KNOWLEDGE_MAX_PAGES_PER_ENTITY: 3,
    KNOWLEDGE_MAX_CHUNKS_PER_DOCUMENT: 8,
    KNOWLEDGE_PROVIDER_TIMEOUT_MS: 10_000,
    KNOWLEDGE_MAX_JOB_ATTEMPTS: 3,
    languageModel: "mock",
    mapStyleUrl: null,
    overpassEndpoints: [],
  };
  const places = PlacesModule.forRoot(env);
  const routing = RoutingModule.forRoot(env);
  const assistant = AssistantModule.forRoot(env);
  const trips = TripsModule.forRoot();
  const moduleRef = await Test.createTestingModule({
    imports: [
      DatabaseModule.forRoot(connectionString),
      GeocodingModule.forRoot(env),
      places,
      routing,
      trips,
      assistant,
      ItinerariesModule.forRoot([trips, places, routing, assistant]),
    ],
  }).compile();
  const nestApp = moduleRef.createNestApplication();
  nestApp.useGlobalFilters(new ApiExceptionFilter());
  nestApp.setGlobalPrefix("api/v1");
  await nestApp.init();
  return nestApp;
}

function requireDatabaseUrl(): string {
  loadRootEnv();
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error("DATABASE_URL is required for itinerary persistence tests");
  }

  return url;
}

async function provisionTestDatabase(adminUrl: string): Promise<string> {
  const admin = await connectPool(adminUrl);
  try {
    const existing = await admin.query<{ exists: boolean }>(
      "select exists(select 1 from pg_database where datname = 'intellitravel_test') as exists",
    );
    if (!existing.rows[0]?.exists) {
      await admin.query("create database intellitravel_test");
    }
  } finally {
    await admin.end();
  }

  const url = new URL(adminUrl);
  url.pathname = "/intellitravel_test";
  const testUrl = url.toString();
  const pool = await connectPool(testUrl);
  try {
    await migrate(drizzle(pool), { migrationsFolder });
  } finally {
    await pool.end();
  }

  return testUrl;
}

async function connectPool(connectionString: string): Promise<Pool> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const pool = new Pool({
      connectionString,
      max: 1,
      connectionTimeoutMillis: 15000,
    });
    try {
      await pool.query("select 1");
      return pool;
    } catch (error) {
      lastError = error;
      await pool.end();
      await new Promise((resolve) => {
        setTimeout(resolve, 500);
      });
    }
  }

  throw lastError;
}
