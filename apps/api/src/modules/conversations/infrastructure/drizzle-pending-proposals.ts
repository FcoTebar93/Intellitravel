import { eq } from "drizzle-orm";
import { Inject, Injectable } from "@nestjs/common";
import type { Database } from "../../../infrastructure/database/database.js";
import { DRIZZLE } from "../../../infrastructure/database/database.module.js";
import { pendingItineraryProposals } from "../../../infrastructure/database/schema.js";
import type { PendingProposalPersister } from "../application/agent-tools/pending-proposals.js";

@Injectable()
export class DrizzlePendingProposalPersister
  implements PendingProposalPersister
{
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  async upsert(
    tripId: string,
    snapshot: unknown,
    expiresAt: Date,
  ): Promise<void> {
    const baseRevision =
      typeof snapshot === "object" &&
      snapshot !== null &&
      "baseRevision" in snapshot &&
      typeof (snapshot as { baseRevision: unknown }).baseRevision === "number"
        ? (snapshot as { baseRevision: number }).baseRevision
        : 1;

    await this.db
      .insert(pendingItineraryProposals)
      .values({
        tripId,
        baseRevision,
        payload: snapshot,
        expiresAt,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: pendingItineraryProposals.tripId,
        set: {
          baseRevision,
          payload: snapshot,
          expiresAt,
          updatedAt: new Date(),
        },
      });
  }

  async load(
    tripId: string,
  ): Promise<{ snapshot: unknown; expiresAt: Date } | null> {
    const rows = await this.db
      .select({
        payload: pendingItineraryProposals.payload,
        expiresAt: pendingItineraryProposals.expiresAt,
      })
      .from(pendingItineraryProposals)
      .where(eq(pendingItineraryProposals.tripId, tripId))
      .limit(1);
    const row = rows[0];
    if (row === undefined) {
      return null;
    }
    return { snapshot: row.payload, expiresAt: row.expiresAt };
  }

  async delete(tripId: string): Promise<void> {
    await this.db
      .delete(pendingItineraryProposals)
      .where(eq(pendingItineraryProposals.tripId, tripId));
  }
}
