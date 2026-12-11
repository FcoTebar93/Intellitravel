import { HttpStatus } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { apiErrorBodySchema, tripSchema } from "@intellitravel/contracts";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { fileURLToPath } from "node:url";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { loadRootEnv } from "../../infrastructure/config/load-env.js";
import { DRIZZLE } from "../../infrastructure/database/database.module.js";
import type { Database } from "../../infrastructure/database/database.js";
import { DatabaseModule } from "../../infrastructure/database/database.module.js";
import { trips } from "../../infrastructure/database/schema.js";
import { ApiExceptionFilter } from "../../infrastructure/http/api-exception.filter.js";
import { GeocodingModule } from "../geocoding/geocoding.module.js";
import { TripsModule } from "./trips.module.js";

const migrationsFolder = fileURLToPath(
  new URL("../../../drizzle", import.meta.url),
);

describe("trip persistence", () => {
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

  it("stores a trip and reads it back", async () => {
    const created = await request(app.getHttpServer())
      .post("/api/v1/trips")
      .send({
        destinationQuery: " Kyoto, Japan ",
        durationDays: 3,
        interests: ["Buddhism", " buddhism ", "Shinto"],
        pace: "balanced",
      });

    expect(created.status).toBe(HttpStatus.CREATED);
    const trip = tripSchema.parse(created.body);
    expect(trip).toMatchObject({
      destinationQuery: "Kyoto, Japan",
      destinationName: null,
      destinationLat: null,
      destinationLon: null,
      durationDays: 3,
      interests: ["Buddhism", "Shinto"],
      freeTextPreferences: "",
      pace: "balanced",
      transportMode: "walking",
    });

    const loaded = await request(app.getHttpServer()).get(
      `/api/v1/trips/${trip.id}`,
    );

    expect(loaded.status).toBe(HttpStatus.OK);
    expect(tripSchema.parse(loaded.body)).toEqual(trip);
  });

  it("returns the stable not-found error for an unknown id", async () => {
    const response = await request(app.getHttpServer()).get(
      "/api/v1/trips/6b9f1c0e-1a2b-4c3d-8e9f-0a1b2c3d4e5f",
    );

    expect(response.status).toBe(HttpStatus.NOT_FOUND);
    expect(apiErrorBodySchema.parse(response.body).error.code).toBe(
      "NOT_FOUND",
    );
  });
});

async function createApp(connectionString: string) {
  const moduleRef = await Test.createTestingModule({
    imports: [
      DatabaseModule.forRoot(connectionString),
      GeocodingModule.forRoot({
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
      }),
      TripsModule.forRoot(),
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
    throw new Error("DATABASE_URL is required for trip persistence tests");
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
