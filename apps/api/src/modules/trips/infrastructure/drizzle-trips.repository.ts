import { Inject, Injectable } from "@nestjs/common";
import { tripSchema, type Trip } from "@intellitravel/contracts";
import { desc, eq } from "drizzle-orm";
import { DRIZZLE } from "../../../infrastructure/database/database.module.js";
import type { Database } from "../../../infrastructure/database/database.js";
import { trips } from "../../../infrastructure/database/schema.js";
import type {
  NewTrip,
  TripsRepository,
} from "../application/trips.repository.js";

const defaultListLimit = 50;

@Injectable()
export class DrizzleTripsRepository implements TripsRepository {
  constructor(@Inject(DRIZZLE) private readonly database: Database) {}

  async create(input: NewTrip): Promise<Trip> {
    const rows = await this.database
      .insert(trips)
      .values({
        destinationQuery: input.destinationQuery,
        destinationName: input.destinationName,
        destinationLat: input.destinationLat,
        destinationLon: input.destinationLon,
        durationDays: input.durationDays,
        interests: input.interests,
        freeTextPreferences: input.freeTextPreferences,
        pace: input.pace,
        transportMode: input.transportMode,
      })
      .returning();
    const row = rows[0];
    if (!row) {
      throw new Error("Insert did not return a trip");
    }

    return toTrip(row);
  }

  async rememberDestination(
    id: string,
    destination: {
      destinationName: string;
      destinationLat: number;
      destinationLon: number;
    },
  ): Promise<Trip | null> {
    const rows = await this.database
      .update(trips)
      .set({
        destinationName: destination.destinationName,
        destinationLat: destination.destinationLat,
        destinationLon: destination.destinationLon,
        updatedAt: new Date(),
      })
      .where(eq(trips.id, id))
      .returning();
    const row = rows[0];
    return row ? toTrip(row) : null;
  }

  async findById(id: string): Promise<Trip | null> {
    const rows = await this.database
      .select()
      .from(trips)
      .where(eq(trips.id, id))
      .limit(1);
    const row = rows[0];
    return row ? toTrip(row) : null;
  }

  async listRecent(limit = defaultListLimit): Promise<Trip[]> {
    const capped = Math.min(Math.max(limit, 1), defaultListLimit);
    const rows = await this.database
      .select()
      .from(trips)
      .orderBy(desc(trips.updatedAt))
      .limit(capped);
    return rows.map(toTrip);
  }

  async deleteById(id: string): Promise<boolean> {
    const rows = await this.database
      .delete(trips)
      .where(eq(trips.id, id))
      .returning({ id: trips.id });
    return rows.length > 0;
  }
}

function toTrip(row: typeof trips.$inferSelect): Trip {
  return tripSchema.parse({
    id: row.id,
    destinationQuery: row.destinationQuery,
    destinationName: row.destinationName,
    destinationLat: row.destinationLat,
    destinationLon: row.destinationLon,
    durationDays: row.durationDays,
    interests: row.interests,
    freeTextPreferences: row.freeTextPreferences,
    pace: row.pace,
    transportMode: row.transportMode,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  });
}
