import { sql } from "drizzle-orm";
import {
  check,
  doublePrecision,
  integer,
  pgTable,
  text,
  timestamp,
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
