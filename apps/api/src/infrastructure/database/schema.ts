import type {
  ConversationMessageMetadata,
  ModeGeometries,
  RouteSegment,
} from "@travelmind/contracts";
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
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
    expiresAt: timestamp("expires_at", { withTimezone: true, mode: "date" })
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
  },
);
