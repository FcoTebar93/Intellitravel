import { HttpStatus } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import {
  apiErrorBodySchema,
  postTripMessageResponseSchema,
  type ConversationMessageMetadata,
} from "@intellitravel/contracts";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { fileURLToPath } from "node:url";
import request from "supertest";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type { AppEnv } from "../../infrastructure/config/env.js";
import { loadRootEnv } from "../../infrastructure/config/load-env.js";
import type { Database } from "../../infrastructure/database/database.js";
import {
  DRIZZLE,
  DatabaseModule,
} from "../../infrastructure/database/database.module.js";
import {
  conversationMessages,
  trips,
} from "../../infrastructure/database/schema.js";
import { ApiExceptionFilter } from "../../infrastructure/http/api-exception.filter.js";
import { AssistantModule } from "../assistant/assistant.module.js";
import { GeocodingModule } from "../geocoding/geocoding.module.js";
import { ItinerariesModule } from "../itineraries/itineraries.module.js";
import { PlacesModule } from "../places/places.module.js";
import { RoutingModule } from "../routing/routing.module.js";
import { TripsModule } from "../trips/trips.module.js";
import {
  CONVERSATION_REPOSITORY,
  type ConversationRepository,
} from "./application/conversation.repository.js";
import { ConversationsModule } from "./conversations.module.js";

const migrationsFolder = fileURLToPath(
  new URL("../../../drizzle", import.meta.url),
);

// Matches the mock Kyoto fixtures (museum, temple, restaurant).
const kyoto = { lat: 34.9949, lon: 135.785 };

describe("conversation persistence", () => {
  let app: Awaited<ReturnType<typeof createApp>>;
  let database: Database;
  let repository: ConversationRepository;
  const createdTrips: string[] = [];

  beforeAll(async () => {
    const testUrl = await provisionTestDatabase(requireDatabaseUrl());
    app = await createApp(testUrl);
    database = app.get(DRIZZLE);
    repository = app.get(CONVERSATION_REPOSITORY);
  }, 60000);

  afterEach(async () => {
    for (const id of createdTrips.splice(0)) {
      await database.delete(trips).where(eq(trips.id, id));
    }
  });

  afterAll(async () => {
    await app?.close();
  });

  async function insertTrip(): Promise<string> {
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
      })
      .returning({ id: trips.id });
    const id = rows[0]?.id;
    if (!id) {
      throw new Error("Trip insert failed");
    }
    createdTrips.push(id);
    return id;
  }

  it("answers about a place found near the trip and stores both messages", async () => {
    const tripId = await insertTrip();

    const response = await request(app.getHttpServer())
      .post(`/api/v1/trips/${tripId}/messages`)
      .send({ text: "Cuéntame sobre Kiyomizu-dera" });

    expect(response.status).toBe(HttpStatus.CREATED);
    const body = postTripMessageResponseSchema.parse(response.body);
    expect(body).toMatchObject({
      intent: "ask_about_place",
      provider: "mock",
      modelUsed: false,
      clarification: false,
    });
    expect(body.reply).toContain("Kiyomizu-dera");
    expect(body.sources.length).toBeGreaterThan(0);

    const stored = await repository.listByTrip(tripId);
    expect(stored.map((message) => message.role)).toEqual([
      "user",
      "assistant",
    ]);
    expect(stored[0]?.content).toBe("Cuéntame sobre Kiyomizu-dera");
    expect(stored[1]).toEqual(body.message);
    // Known keys survive the Zod filter, including the typed turn trace.
    expect(stored[1]?.metadata).toEqual({
      intent: "ask_about_place",
      sources: body.sources,
      trace: expect.objectContaining({
        version: 1,
        route: "place_guide",
        publicIntent: "ask_about_place",
        modelUsed: false,
      }),
    });
    expect(stored[1]?.metadata.trace).toEqual(body.message.metadata.trace);
  });

  it("resolves itinerary stops after generating an itinerary", async () => {
    const tripId = await insertTrip();
    const generated = await request(app.getHttpServer())
      .post(`/api/v1/trips/${tripId}/itineraries/generate`)
      .send({});
    expect(generated.status).toBe(HttpStatus.CREATED);

    const response = await request(app.getHttpServer())
      .post(`/api/v1/trips/${tripId}/messages`)
      .send({ text: "¿Qué sabes de Kyoto National Museum?" });

    expect(response.status).toBe(HttpStatus.CREATED);
    const body = postTripMessageResponseSchema.parse(response.body);
    expect(body.intent).toBe("ask_about_place");
    expect(body.reply).toContain("Kyoto National Museum");
  });

  it("lists the most recent messages oldest first, honouring the limit", async () => {
    const tripId = await insertTrip();
    for (let index = 1; index <= 4; index += 1) {
      await repository.append({
        tripId,
        role: index % 2 === 1 ? "user" : "assistant",
        content: `mensaje ${index}`,
      });
    }

    const last = await repository.listByTrip(tripId, 3);
    const all = await repository.listByTrip(tripId);

    expect(last.map((message) => message.content)).toEqual([
      "mensaje 2",
      "mensaje 3",
      "mensaje 4",
    ]);
    expect(all).toHaveLength(4);
  });

  it("drops unknown metadata keys before storing", async () => {
    const tripId = await insertTrip();

    // Deliberately wider than the type: simulates a caller leaking extra keys.
    const leaky: Record<string, unknown> = {
      intent: "unknown",
      apiKey: "should-not-persist",
    };
    await repository.append({
      tripId,
      role: "assistant",
      content: "hola",
      metadata: leaky as ConversationMessageMetadata,
    });

    const rows = await database
      .select()
      .from(conversationMessages)
      .where(eq(conversationMessages.tripId, tripId));
    expect(rows[0]?.metadata).toEqual({ intent: "unknown" });
  });

  it("deletes messages together with their trip", async () => {
    const tripId = await insertTrip();
    await repository.append({ tripId, role: "user", content: "hola" });

    await database.delete(trips).where(eq(trips.id, tripId));

    await expect(repository.listByTrip(tripId)).resolves.toEqual([]);
  });

  it("returns NOT_FOUND for an unknown trip and persists nothing", async () => {
    const unknown = "6b9f1c0e-1a2b-4c3d-8e9f-0a1b2c3d4e5f";

    const response = await request(app.getHttpServer())
      .post(`/api/v1/trips/${unknown}/messages`)
      .send({ text: "hola" });

    expect(response.status).toBe(HttpStatus.NOT_FOUND);
    expect(apiErrorBodySchema.parse(response.body).error.code).toBe(
      "NOT_FOUND",
    );
    await expect(repository.listByTrip(unknown)).resolves.toEqual([]);
  });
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
    TOPIC_PACK_PROVIDER: "fixture",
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
  const itineraries = ItinerariesModule.forRoot([
    trips,
    places,
    routing,
    assistant,
  ]);
  const moduleRef = await Test.createTestingModule({
    imports: [
      DatabaseModule.forRoot(connectionString),
      GeocodingModule.forRoot(env),
      places,
      routing,
      trips,
      assistant,
      itineraries,
      ConversationsModule.forRoot([trips, places, assistant, itineraries]),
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
    throw new Error(
      "DATABASE_URL is required for conversation persistence tests",
    );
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
