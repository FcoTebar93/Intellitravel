import { Inject, Injectable } from "@nestjs/common";
import {
  conversationMessageMetadataSchema,
  conversationMessageSchema,
  type ConversationMessage,
  type ConversationMessageMetadata,
  type TripFeedbackSummary,
} from "@intellitravel/contracts";
import { and, desc, eq, sql } from "drizzle-orm";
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

  async findByIdForTrip(
    tripId: string,
    messageId: string,
  ): Promise<ConversationMessage | null> {
    const rows = await this.database
      .select()
      .from(conversationMessages)
      .where(
        and(
          eq(conversationMessages.id, messageId),
          eq(conversationMessages.tripId, tripId),
        ),
      )
      .limit(1);
    const row = rows[0];
    return row ? toMessage(row) : null;
  }

  async updateMetadata(
    tripId: string,
    messageId: string,
    metadata: ConversationMessageMetadata,
  ): Promise<ConversationMessage | null> {
    const parsed = conversationMessageMetadataSchema.safeParse(metadata);
    const bounded = parsed.success ? parsed.data : {};
    const rows = await this.database
      .update(conversationMessages)
      .set({ metadata: bounded })
      .where(
        and(
          eq(conversationMessages.id, messageId),
          eq(conversationMessages.tripId, tripId),
        ),
      )
      .returning();
    const row = rows[0];
    return row ? toMessage(row) : null;
  }

  async summarizeFeedback(tripId: string): Promise<TripFeedbackSummary> {
    const rows = await this.database
      .select({
        useful: sql<number>`count(*) filter (where ${conversationMessages.metadata}->>'feedback' = 'useful')::int`,
        notUseful: sql<number>`count(*) filter (where ${conversationMessages.metadata}->>'feedback' = 'not_useful')::int`,
      })
      .from(conversationMessages)
      .where(
        and(
          eq(conversationMessages.tripId, tripId),
          eq(conversationMessages.role, "assistant"),
        ),
      );
    const useful = Number(rows[0]?.useful ?? 0);
    const notUseful = Number(rows[0]?.notUseful ?? 0);
    return {
      useful,
      notUseful,
      rated: useful + notUseful,
    };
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
