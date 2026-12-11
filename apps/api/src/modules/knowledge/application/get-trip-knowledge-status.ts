import { Inject, Injectable } from "@nestjs/common";
import type { TripKnowledgeStatus } from "@intellitravel/contracts";
import { eq } from "drizzle-orm";
import { DRIZZLE } from "../../../infrastructure/database/database.module.js";
import type { Database } from "../../../infrastructure/database/database.js";
import { trips } from "../../../infrastructure/database/schema.js";
import { TripNotFoundError } from "../../trips/application/trip-not-found.error.js";
import { DrizzleKnowledgeRepository } from "../infrastructure/drizzle-knowledge.repository.js";

@Injectable()
export class GetTripKnowledgeStatus {
  constructor(
    @Inject(DRIZZLE) private readonly database: Database,
    @Inject(DrizzleKnowledgeRepository)
    private readonly knowledge: DrizzleKnowledgeRepository,
  ) {}

  async execute(tripId: string): Promise<TripKnowledgeStatus> {
    const rows = await this.database
      .select({ id: trips.id })
      .from(trips)
      .where(eq(trips.id, tripId))
      .limit(1);
    if (!rows[0]) {
      throw new TripNotFoundError(tripId);
    }
    return this.knowledge.getTripStatus(tripId);
  }
}
