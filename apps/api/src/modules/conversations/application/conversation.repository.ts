import type {
  ConversationMessage,
  ConversationMessageMetadata,
} from "@travelmind/contracts";

export interface NewConversationMessage {
  tripId: string;
  role: "user" | "assistant";
  content: string;
  /** Bounded and secret-free: only `intent` and `sources` are persisted. */
  metadata?: ConversationMessageMetadata;
}

export const defaultConversationLimit = 50;

export interface ConversationRepository {
  append(input: NewConversationMessage): Promise<ConversationMessage>;
  /** Most recent `limit` messages of the trip, oldest first. */
  listByTrip(tripId: string, limit?: number): Promise<ConversationMessage[]>;
}

export const CONVERSATION_REPOSITORY = Symbol("CONVERSATION_REPOSITORY");
