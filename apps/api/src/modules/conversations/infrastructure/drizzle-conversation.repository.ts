import { Inject, Injectable } from "@nestjs/common";
import {
  conversationMessageMetadataSchema,
  conversationMessageSchema,
  type ConversationMessage,
} from "@travelmind/contracts";
import { desc, eq } from "drizzle-orm";
import { DRIZZLE } from "../../../infrastructure/database/database.module.js";
import type { Database } from "../../../infrastructure/database/database.js";
import { conversationMessages } from "../../../infrastructure/database/schema.js";
import {
  defaultConversationLimit,
  type ConversationRepository,
  type NewConversationMessage,
} from "../application/conversation.repository.js";

const maxListLimit = 200;

@Injectable()
export class DrizzleConversationRepository implements ConversationRepository {
  constructor(@Inject(DRIZZLE) private readonly database: Database) {}

  async append(input: NewConversationMessage): Promise<ConversationMessage> {
    // Parsing drops unknown keys so only the documented metadata is stored.
    // Invalid metadata must not tumble the traveler-facing turn into HTTP 500.
    const parsed = conversationMessageMetadataSchema.safeParse(
      input.metadata ?? {},
    );
    const metadata = parsed.success ? parsed.data : {};
    const content = input.content.slice(0, 4000);
    const rows = await this.database
      .insert(conversationMessages)
      .values({
        tripId: input.tripId,
        role: input.role,
        content,
        metadata,
      })
      .returning();
    const row = rows[0];
    if (!row) {
      throw new Error("Insert did not return a conversation message");
    }

    return toMessage(row);
  }

  async listByTrip(
    tripId: string,
    limit: number = defaultConversationLimit,
  ): Promise<ConversationMessage[]> {
    const bounded = Math.min(Math.max(1, Math.trunc(limit)), maxListLimit);
    const rows = await this.database
      .select()
      .from(conversationMessages)
      .where(eq(conversationMessages.tripId, tripId))
      .orderBy(
        desc(conversationMessages.createdAt),
        desc(conversationMessages.id),
      )
      .limit(bounded);

    return rows.reverse().map(toMessage);
  }
}

function toMessage(
  row: typeof conversationMessages.$inferSelect,
): ConversationMessage {
  const parsed = conversationMessageSchema.safeParse({
    id: row.id,
    tripId: row.tripId,
    role: row.role,
    content: row.content,
    metadata: row.metadata,
    createdAt: row.createdAt.toISOString(),
  });
  if (parsed.success) {
    return parsed.data;
  }
  // Legacy / partially invalid rows: keep the turn usable.
  return conversationMessageSchema.parse({
    id: row.id,
    tripId: row.tripId,
    role: row.role,
    content: String(row.content).slice(0, 4000),
    metadata: {},
    createdAt: row.createdAt.toISOString(),
  });
}
