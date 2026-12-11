import type {
  ConversationMessageMetadata,
  ModeGeometries,
  RouteSegment,
} from "@intellitravel/contracts";
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  customType,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

/** pgvector column (ADR-0023). Driver format: `[0.1,0.2,...]`. */
export const EMBEDDING_DIMENSIONS = 64;

const vector = customType<{
  data: number[];
  driverData: string;
  config: { dimensions: number };
}>({
  dataType(config) {
    return `vector(${config?.dimensions ?? EMBEDDING_DIMENSIONS})`;
  },
  toDriver(value: number[]): string {
    return `[${value.join(",")}]`;
  },
  fromDriver(value: unknown): number[] {
    if (Array.isArray(value)) {
      return value.map((entry) => Number(entry));
    }
    if (typeof value !== "string") {
      return [];
    }
    const trimmed = value.trim();
    if (!trimmed.startsWith("[") || !trimmed.endsWith("]")) {
      return [];
    }
    return trimmed
      .slice(1, -1)
      .split(",")
      .map((part) => Number.parseFloat(part.trim()))
      .filter((n) => Number.isFinite(n));
  },
});

export const trips = pgTable(
  "trips",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    destinationQuery: text("destination_query").notNull(),
    destinationName: text("destination_name"),
    destinationLat: doublePrecision("destination_lat"),
    destinationLon: doublePrecision("destination_lon"),
    durationDays: integer("duration_days").notNull(),
    interests: text("interests").array().notNull(),
    freeTextPreferences: text("free_text_preferences").notNull(),
    pace: text("pace", {
      enum: ["relaxed", "balanced", "intensive"],
    }).notNull(),
    transportMode: text("transport_mode", { enum: ["walking"] }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      "trips_duration_days_range",
      sql`${table.durationDays} between 1 and 7`,
    ),
    check(
      "trips_pace",
      sql`${table.pace} in ('relaxed', 'balanced', 'intensive')`,
    ),
    check("trips_transport_mode", sql`${table.transportMode} = 'walking'`),
  ],
);

export const places = pgTable(
  "places",
  {
    id: uuid("id").primaryKey(),
    provider: text("provider", { enum: ["mock", "osm", "google"] }).notNull(),
    providerPlaceId: text("provider_place_id").notNull(),
    name: text("name").notNull(),
    category: text("category", {
      enum: [
        "museum",
        "restaurant",
        "nightlife",
        "park",
        "temple",
        "viewpoint",
        "other",
      ],
    }).notNull(),
    latitude: doublePrecision("lat").notNull(),
    longitude: doublePrecision("lon").notNull(),
    sourceUrl: text("source_url"),
    attribution: text("attribution").notNull(),
    lastFetchedAt: timestamp("last_fetched_at", {
      withTimezone: true,
      mode: "date",
    }).notNull(),
    tags: text("tags").array().notNull(),
  },
  (table) => [
    unique("places_provider_place_id_unique").on(
      table.provider,
      table.providerPlaceId,
    ),
    check(
      "places_provider",
      sql`${table.provider} in ('mock', 'osm', 'google')`,
    ),
    check("places_lat_range", sql`${table.latitude} between -90 and 90`),
    check("places_lon_range", sql`${table.longitude} between -180 and 180`),
  ],
);

export const itineraries = pgTable(
  "itineraries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tripId: uuid("trip_id")
      .notNull()
      .unique()
      .references(() => trips.id, { onDelete: "cascade" }),
    status: text("status", { enum: ["draft", "ready", "stale"] }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      "itineraries_status",
      sql`${table.status} in ('draft', 'ready', 'stale')`,
    ),
  ],
);

export const itineraryRevisions = pgTable(
  "itinerary_revisions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    itineraryId: uuid("itinerary_id")
      .notNull()
      .references(() => itineraries.id, { onDelete: "cascade" }),
    revisionNumber: integer("revision_number").notNull(),
    planningSummary: text("planning_summary").notNull(),
    createdBy: text("created_by", { enum: ["assistant", "user"] }).notNull(),
    warnings: text("warnings")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    unique("itinerary_revisions_itinerary_revision_unique").on(
      table.itineraryId,
      table.revisionNumber,
    ),
    check("itinerary_revisions_number", sql`${table.revisionNumber} >= 1`),
    check(
      "itinerary_revisions_created_by",
      sql`${table.createdBy} in ('assistant', 'user')`,
    ),
  ],
);

export const itineraryDays = pgTable(
  "itinerary_days",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    revisionId: uuid("revision_id")
      .notNull()
      .references(() => itineraryRevisions.id, { onDelete: "cascade" }),
    dayNumber: integer("day_number").notNull(),
    title: text("title").notNull(),
    notes: text("notes").notNull(),
  },
  (table) => [
    unique("itinerary_days_revision_day_unique").on(
      table.revisionId,
      table.dayNumber,
    ),
    check("itinerary_days_day_number", sql`${table.dayNumber} between 1 and 7`),
  ],
);

export const itineraryStops = pgTable(
  "itinerary_stops",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    dayId: uuid("day_id")
      .notNull()
      .references(() => itineraryDays.id, { onDelete: "cascade" }),
    placeId: uuid("place_id")
      .notNull()
      .references(() => places.id),
    position: integer("position").notNull(),
    estimatedVisitMinutes: integer("estimated_visit_minutes").notNull(),
    reason: text("reason").notNull(),
    openingStatus: text("opening_status", {
      enum: ["unknown", "reported_open", "reported_closed"],
    }).notNull(),
    name: text("name").notNull(),
    category: text("category", {
      enum: [
        "museum",
        "restaurant",
        "nightlife",
        "park",
        "temple",
        "viewpoint",
        "other",
      ],
    }).notNull(),
    latitude: doublePrecision("lat").notNull(),
    longitude: doublePrecision("lon").notNull(),
    provider: text("provider", { enum: ["mock", "osm", "google"] }).notNull(),
    providerPlaceId: text("provider_place_id").notNull(),
    address: text("address"),
    sourceUrl: text("source_url"),
  },
  (table) => [
    unique("itinerary_stops_day_position_unique").on(
      table.dayId,
      table.position,
    ),
    unique("itinerary_stops_day_place_unique").on(table.dayId, table.placeId),
    index("itinerary_stops_place_id_idx").on(table.placeId),
    check("itinerary_stops_position", sql`${table.position} between 1 and 8`),
    check(
      "itinerary_stops_visit_minutes",
      sql`${table.estimatedVisitMinutes} between 15 and 240`,
    ),
    check(
      "itinerary_stops_opening_status",
      sql`${table.openingStatus} in ('unknown', 'reported_open', 'reported_closed')`,
    ),
  ],
);

export const routeSegments = pgTable(
  "route_segments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    dayId: uuid("day_id")
      .notNull()
      .references(() => itineraryDays.id, { onDelete: "cascade" }),
    fromStopId: uuid("from_stop_id").references(() => itineraryStops.id, {
      onDelete: "cascade",
    }),
    toStopId: uuid("to_stop_id")
      .notNull()
      .references(() => itineraryStops.id, { onDelete: "cascade" }),
    estimates: jsonb("estimates").$type<RouteSegment["estimates"]>().notNull(),
    /** Stores ModeGeometries; legacy rows may hold a single LineString. */
    geometry: jsonb("geometry").$type<
      ModeGeometries | RouteSegment["geometry"]
    >(),
    transitSummary: text("transit_summary"),
    provider: text("provider", {
      enum: ["mock", "osrm", "valhalla", "google"],
    }).notNull(),
    calculatedAt: timestamp("calculated_at", {
      withTimezone: true,
      mode: "date",
    }).notNull(),
    isEstimate: boolean("is_estimate").notNull(),
  },
  (table) => [
    index("route_segments_day_id_idx").on(table.dayId),
    check(
      "route_segments_provider",
      sql`${table.provider} in ('mock', 'osrm', 'valhalla', 'google')`,
    ),
  ],
);

export const conversationMessages = pgTable(
  "conversation_messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tripId: uuid("trip_id")
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    role: text("role", { enum: ["user", "assistant", "tool"] }).notNull(),
    content: text("content").notNull(),
    metadata: jsonb("metadata")
      .$type<ConversationMessageMetadata>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("conversation_messages_trip_created_idx").on(
      table.tripId,
      table.createdAt,
    ),
    check(
      "conversation_messages_role",
      sql`${table.role} in ('user', 'assistant', 'tool')`,
    ),
  ],
);

/**
 * Last propose/confirm proposal per trip (ADR-0013). One row per trip;
 * cascade-deleted with the trip. Payload is a Zod-validated snapshot.
 */
export const pendingItineraryProposals = pgTable(
  "pending_itinerary_proposals",
  {
    tripId: uuid("trip_id")
      .primaryKey()
      .references(() => trips.id, { onDelete: "cascade" }),
    baseRevision: integer("base_revision").notNull(),
    payload: jsonb("payload").notNull(),
    expiresAt: timestamp("expires_at", {
      withTimezone: true,
      mode: "date",
    }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
  },
);

/** Real-world entities (destination, neighborhood, theme) or POI projections. */
export const knowledgeEntities = pgTable(
  "knowledge_entities",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    entityType: text("entity_type", {
      enum: [
        "destination",
        "neighborhood",
        "theme",
        "place",
        "attraction",
        "other",
      ],
    }).notNull(),
    canonicalName: text("canonical_name").notNull(),
    description: text("description"),
    address: text("address"),
    latitude: doublePrecision("latitude"),
    longitude: doublePrecision("longitude"),
    placeId: uuid("place_id").references(() => places.id, {
      onDelete: "set null",
    }),
    externalIds: jsonb("external_ids")
      .$type<Record<string, string>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    metadata: jsonb("metadata")
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("knowledge_entities_place_id_idx").on(table.placeId),
    index("knowledge_entities_canonical_name_idx").on(table.canonicalName),
    check(
      "knowledge_entities_type",
      sql`${table.entityType} in ('destination', 'neighborhood', 'theme', 'place', 'attraction', 'other')`,
    ),
  ],
);

export const tripKnowledge = pgTable(
  "trip_knowledge",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tripId: uuid("trip_id")
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    entityId: uuid("entity_id")
      .notNull()
      .references(() => knowledgeEntities.id, { onDelete: "cascade" }),
    relevance: doublePrecision("relevance").notNull().default(1),
    knowledgeRole: text("knowledge_role", {
      enum: ["destination", "itinerary_place", "interest_topic", "context"],
    }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    unique("trip_knowledge_trip_entity_unique").on(
      table.tripId,
      table.entityId,
    ),
    index("trip_knowledge_trip_id_idx").on(table.tripId),
    index("trip_knowledge_entity_id_idx").on(table.entityId),
    check(
      "trip_knowledge_role",
      sql`${table.knowledgeRole} in ('destination', 'itinerary_place', 'interest_topic', 'context')`,
    ),
  ],
);

export const knowledgeSources = pgTable(
  "knowledge_sources",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    provider: text("provider").notNull(),
    sourceType: text("source_type", {
      enum: [
        "wikipedia",
        "wikidata",
        "official_site",
        "place_website",
        "web_search",
        "places_provider",
        "other",
      ],
    }).notNull(),
    url: text("url"),
    canonicalUrl: text("canonical_url"),
    domain: text("domain"),
    title: text("title"),
    retrievedAt: timestamp("retrieved_at", {
      withTimezone: true,
      mode: "date",
    }).notNull(),
    lastVerifiedAt: timestamp("last_verified_at", {
      withTimezone: true,
      mode: "date",
    }).notNull(),
    reliability: doublePrecision("reliability").notNull().default(0.5),
    metadata: jsonb("metadata")
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
  },
  (table) => [
    index("knowledge_sources_canonical_url_idx").on(table.canonicalUrl),
    index("knowledge_sources_provider_idx").on(table.provider),
    check(
      "knowledge_sources_type",
      sql`${table.sourceType} in ('wikipedia', 'wikidata', 'official_site', 'place_website', 'web_search', 'places_provider', 'other')`,
    ),
  ],
);

export const knowledgeDocuments = pgTable(
  "knowledge_documents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tripId: uuid("trip_id")
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    entityId: uuid("entity_id").references(() => knowledgeEntities.id, {
      onDelete: "set null",
    }),
    sourceId: uuid("source_id")
      .notNull()
      .references(() => knowledgeSources.id, { onDelete: "restrict" }),
    documentType: text("document_type", {
      enum: [
        "destination_overview",
        "historical_context",
        "cultural_information",
        "restaurant_information",
        "museum_information",
        "practical_information",
        "opening_hours",
        "exhibitions",
        "events",
        "transportation",
        "topic_research",
      ],
    }).notNull(),
    title: text("title").notNull(),
    content: text("content").notNull(),
    language: text("language").notNull().default("es"),
    contentHash: text("content_hash").notNull(),
    contentOrigin: text("content_origin", {
      enum: ["extracted", "normalized", "llm_synthesis"],
    })
      .notNull()
      .default("extracted"),
    retrievedAt: timestamp("retrieved_at", {
      withTimezone: true,
      mode: "date",
    }).notNull(),
    lastVerifiedAt: timestamp("last_verified_at", {
      withTimezone: true,
      mode: "date",
    }).notNull(),
    expiresAt: timestamp("expires_at", {
      withTimezone: true,
      mode: "date",
    }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    unique("knowledge_documents_trip_hash_unique").on(
      table.tripId,
      table.contentHash,
    ),
    index("knowledge_documents_trip_id_idx").on(table.tripId),
    index("knowledge_documents_entity_id_idx").on(table.entityId),
    index("knowledge_documents_source_id_idx").on(table.sourceId),
    index("knowledge_documents_type_idx").on(table.documentType),
    check(
      "knowledge_documents_type",
      sql`${table.documentType} in ('destination_overview', 'historical_context', 'cultural_information', 'restaurant_information', 'museum_information', 'practical_information', 'opening_hours', 'exhibitions', 'events', 'transportation', 'topic_research')`,
    ),
    check(
      "knowledge_documents_origin",
      sql`${table.contentOrigin} in ('extracted', 'normalized', 'llm_synthesis')`,
    ),
  ],
);

export const knowledgeChunks = pgTable(
  "knowledge_chunks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    documentId: uuid("document_id")
      .notNull()
      .references(() => knowledgeDocuments.id, { onDelete: "cascade" }),
    tripId: uuid("trip_id")
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    entityId: uuid("entity_id").references(() => knowledgeEntities.id, {
      onDelete: "set null",
    }),
    content: text("content").notNull(),
    chunkIndex: integer("chunk_index").notNull(),
    embedding: vector("embedding", { dimensions: EMBEDDING_DIMENSIONS }),
    embeddingModel: text("embedding_model").notNull().default("mock-hash-v1"),
    tokenCount: integer("token_count").notNull().default(0),
    metadata: jsonb("metadata")
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    unique("knowledge_chunks_document_index_unique").on(
      table.documentId,
      table.chunkIndex,
    ),
    index("knowledge_chunks_trip_id_idx").on(table.tripId),
    index("knowledge_chunks_entity_id_idx").on(table.entityId),
    index("knowledge_chunks_document_id_idx").on(table.documentId),
  ],
);

export const knowledgeBuilds = pgTable(
  "knowledge_builds",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tripId: uuid("trip_id")
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    status: text("status", {
      enum: [
        "pending",
        "building",
        "completed",
        "partially_completed",
        "failed",
      ],
    })
      .notNull()
      .default("pending"),
    buildType: text("build_type", {
      enum: ["full", "destination", "incremental", "entity_rebuild"],
    }).notNull(),
    itineraryVersion: integer("itinerary_version"),
    startedAt: timestamp("started_at", { withTimezone: true, mode: "date" }),
    completedAt: timestamp("completed_at", {
      withTimezone: true,
      mode: "date",
    }),
    error: text("error"),
    metadata: jsonb("metadata")
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("knowledge_builds_trip_id_idx").on(table.tripId),
    index("knowledge_builds_status_idx").on(table.status),
    check(
      "knowledge_builds_status",
      sql`${table.status} in ('pending', 'building', 'completed', 'partially_completed', 'failed')`,
    ),
    check(
      "knowledge_builds_type",
      sql`${table.buildType} in ('full', 'destination', 'incremental', 'entity_rebuild')`,
    ),
  ],
);

export const knowledgeJobs = pgTable(
  "knowledge_jobs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    buildId: uuid("build_id")
      .notNull()
      .references(() => knowledgeBuilds.id, { onDelete: "cascade" }),
    tripId: uuid("trip_id")
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    jobType: text("job_type", {
      enum: [
        "destination_research",
        "place_research",
        "unlink_place",
        "interest_research",
      ],
    }).notNull(),
    targetEntityId: uuid("target_entity_id").references(
      () => knowledgeEntities.id,
      { onDelete: "set null" },
    ),
    targetPlaceId: uuid("target_place_id").references(() => places.id, {
      onDelete: "set null",
    }),
    status: text("status", {
      enum: ["pending", "running", "completed", "failed"],
    })
      .notNull()
      .default("pending"),
    attempts: integer("attempts").notNull().default(0),
    nextRetryAt: timestamp("next_retry_at", {
      withTimezone: true,
      mode: "date",
    }),
    error: text("error"),
    idempotencyKey: text("idempotency_key").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    unique("knowledge_jobs_idempotency_unique").on(table.idempotencyKey),
    index("knowledge_jobs_build_id_idx").on(table.buildId),
    index("knowledge_jobs_trip_id_idx").on(table.tripId),
    index("knowledge_jobs_status_idx").on(table.status),
    check(
      "knowledge_jobs_type",
      sql`${table.jobType} in ('destination_research', 'place_research', 'unlink_place', 'interest_research')`,
    ),
    check(
      "knowledge_jobs_status",
      sql`${table.status} in ('pending', 'running', 'completed', 'failed')`,
    ),
  ],
);

export const knowledgeOutbox = pgTable(
  "knowledge_outbox",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tripId: uuid("trip_id")
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    eventType: text("event_type", {
      enum: [
        "TripCreated",
        "ItineraryPlaceAdded",
        "ItineraryPlaceRemoved",
        "ItineraryPlaceUpdated",
        "TripDestinationChanged",
        "TripInterestsChanged",
        "ItineraryGenerated",
      ],
    }).notNull(),
    payload: jsonb("payload")
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    processedAt: timestamp("processed_at", {
      withTimezone: true,
      mode: "date",
    }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("knowledge_outbox_trip_id_idx").on(table.tripId),
    index("knowledge_outbox_unprocessed_idx").on(table.processedAt),
    check(
      "knowledge_outbox_event_type",
      sql`${table.eventType} in ('TripCreated', 'ItineraryPlaceAdded', 'ItineraryPlaceRemoved', 'ItineraryPlaceUpdated', 'TripDestinationChanged', 'TripInterestsChanged', 'ItineraryGenerated')`,
    ),
  ],
);
