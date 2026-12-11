import type {
  ConversationMessage,
  ConversationMessageMetadata,
  TripFeedbackSummary,
} from "@intellitravel/contracts";

export interface NewConversationMessage {
  tripId: string;
  role: "user" | "assistant";
  content: string;
  /** Bounded and secret-free metadata (intent, sources, trace, feedback). */
  metadata?: ConversationMessageMetadata;
}

export const defaultConversationLimit = 50;

export interface ConversationRepository {
  append(input: NewConversationMessage): Promise<ConversationMessage>;
  /** Most recent `limit` messages of the trip, oldest first. */
  listByTrip(tripId: string, limit?: number): Promise<ConversationMessage[]>;
  /** Message belonging to the trip, or `null` if missing / wrong trip. */
  findByIdForTrip(
    tripId: string,
    messageId: string,
  ): Promise<ConversationMessage | null>;
  /** Replaces metadata for a message scoped to the trip. */
  updateMetadata(
    tripId: string,
    messageId: string,
    metadata: ConversationMessageMetadata,
  ): Promise<ConversationMessage | null>;
  /** Aggregate useful / not_useful counts for assistant messages (no PII). */
  summarizeFeedback(tripId: string): Promise<TripFeedbackSummary>;
}

export const CONVERSATION_REPOSITORY = Symbol("CONVERSATION_REPOSITORY");
