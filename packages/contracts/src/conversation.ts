import { z } from "zod";
import { llmProviderSchema } from "./assistant.js";

export const assistantIntentSchema = z.enum([
  "ask_about_place",
  "plan_trip",
  "modify_itinerary",
  "general_travel_question",
  "unknown",
]);

export const conversationMessageRoleSchema = z.enum([
  "user",
  "assistant",
  "tool",
]);

export const assistantSourceSchema = z.object({
  label: z.string().min(1).max(120),
  url: z.url().nullable(),
});

/** Traveler rating of an assistant reply (Epic 9.2 / U9). */
export const messageFeedbackRatingSchema = z.enum(["useful", "not_useful"]);

/** Which path of the orchestrator answered the turn. */
export const agentTraceRouteSchema = z.enum([
  "place_guide",
  "plan_redirect",
  "itinerary_edit",
  "apply_confirmation",
  "trip_question",
  "clarification",
]);

export const agentTraceToolStatusSchema = z.enum([
  "ok",
  "empty",
  "invalid_input",
  "failed",
]);

/**
 * How the final classified intent was chosen (rules vs remote model).
 * Diagnostic only; never fed back to the model.
 */
export const intentResolutionSchema = z.enum([
  "model",
  "rules_only",
  "override_rules_write",
  "override_rules_read",
  "override_rules_plan",
  "override_rules_place",
  "model_failed",
]);

/** One tool attempt: sanitized argument digest and a short result digest. */
export const agentTraceToolCallSchema = z.object({
  tool: z.string().min(1).max(64),
  /** Sanitized, truncated JSON of the arguments (never raw model output). */
  arguments: z.string().max(300),
  status: agentTraceToolStatusSchema,
  resultDigest: z.string().max(200),
});

/**
 * Per-turn diagnostic trace of the orchestrator (docs/04, «Trazas del
 * agente»). It never stores the traveler's text (only length + a short hash),
 * secrets, coordinates or provider payloads; every string is length-bounded.
 */
export const agentTraceSchema = z.object({
  version: z.literal(1),
  route: agentTraceRouteSchema,
  /** Characters in the traveler's message (the text itself is the user message). */
  messageChars: z.number().int().min(0).max(2000),
  /** First 12 hex chars of SHA-256 of the traveler's message, to correlate turns. */
  messageDigest: z.string().max(12),
  classifiedIntent: assistantIntentSchema,
  publicIntent: assistantIntentSchema,
  /** Deterministic rules intent (before remote overrides). */
  ruledIntent: assistantIntentSchema.optional(),
  /** Remote model intent when classification ran; absent on mock/rules-only. */
  modelIntent: assistantIntentSchema.optional(),
  /** Which path produced `classifiedIntent`. */
  intentResolution: intentResolutionSchema.optional(),
  placeSelected: z.boolean(),
  hasPlaceHint: z.boolean(),
  /** Trip context fields included in the answer's facts. */
  contextFields: z.array(z.string().max(24)).max(8),
  toolCalls: z.array(agentTraceToolCallSchema).max(8),
  provider: llmProviderSchema,
  modelUsed: z.boolean(),
  modelFailureReason: z
    .enum(["rate-limited", "unavailable", "malformed"])
    .optional(),
  clarification: z.boolean(),
  itineraryUpdated: z.boolean(),
  /** A proposal is waiting for the traveler's confirmation after this turn. */
  proposalPending: z.boolean(),
  replyChars: z.number().int().min(0).max(4000),
  sourcesCount: z.number().int().min(0).max(8),
});

/**
 * Bounded, secret-free metadata. Known keys are typed; any other key is
 * dropped on parse so arbitrary payloads never reach the database.
 */
export const conversationMessageMetadataSchema = z.object({
  intent: assistantIntentSchema.optional(),
  sources: z.array(assistantSourceSchema).max(8).optional(),
  /** Diagnostic trace of the assistant turn; absent on older messages. */
  trace: agentTraceSchema.optional(),
  /** Optional traveler rating of this assistant message. */
  feedback: messageFeedbackRatingSchema.optional(),
});

export const conversationMessageSchema = z.object({
  id: z.uuid(),
  tripId: z.uuid(),
  role: conversationMessageRoleSchema,
  content: z.string().max(4000),
  metadata: conversationMessageMetadataSchema,
  createdAt: z.iso.datetime(),
});

export const postTripMessageRequestSchema = z.object({
  text: z.string().trim().min(1).max(2000),
  placeId: z.uuid().optional(),
});

/**
 * UI affordances for the turn. The backend decides which to offer; the chat
 * may render buttons. `apply_proposal` / `dismiss_proposal` only while a
 * proposal is pending in process memory; `generate_itinerary` for plan_trip.
 */
export const tripMessageActionSchema = z.enum([
  "apply_proposal",
  "dismiss_proposal",
  "generate_itinerary",
]);

export const postTripMessageResponseSchema = z.object({
  reply: z.string().max(4000),
  intent: assistantIntentSchema,
  sources: z.array(assistantSourceSchema).max(8),
  message: conversationMessageSchema,
  userMessage: conversationMessageSchema,
  provider: llmProviderSchema,
  modelUsed: z.boolean(),
  /** True when the assistant asks the traveler for more information. */
  clarification: z.boolean(),
  /** True when this turn stored a new itinerary revision. */
  itineraryUpdated: z.boolean(),
  /** True when a propose/confirm proposal is waiting after this turn. */
  proposalPending: z.boolean(),
  /** Suggested chat actions for this turn (buttons); empty when none. */
  actions: z.array(tripMessageActionSchema).max(4),
});

/** Most recent messages for a trip, oldest first. */
export const listTripMessagesResponseSchema = z.object({
  messages: z.array(conversationMessageSchema).max(50),
});

export const postMessageFeedbackRequestSchema = z.object({
  rating: messageFeedbackRatingSchema,
});

export const postMessageFeedbackResponseSchema = z.object({
  message: conversationMessageSchema,
});

/** Trip-scoped counts for portfolio/demo quality signals (no PII). */
export const tripFeedbackSummarySchema = z.object({
  useful: z.number().int().min(0),
  notUseful: z.number().int().min(0),
  rated: z.number().int().min(0),
});

export const intentClassificationSchema = z.object({
  intent: assistantIntentSchema,
  placeNameHint: z.string().trim().min(1).max(120).nullable(),
});

export type AssistantIntent = z.infer<typeof assistantIntentSchema>;
export type ConversationMessageRole = z.infer<
  typeof conversationMessageRoleSchema
>;
export type AssistantSource = z.infer<typeof assistantSourceSchema>;
export type AgentTraceRoute = z.infer<typeof agentTraceRouteSchema>;
export type AgentTraceToolStatus = z.infer<typeof agentTraceToolStatusSchema>;
export type AgentTraceToolCall = z.infer<typeof agentTraceToolCallSchema>;
export type IntentResolution = z.infer<typeof intentResolutionSchema>;
export type AgentTrace = z.infer<typeof agentTraceSchema>;
export type ConversationMessageMetadata = z.infer<
  typeof conversationMessageMetadataSchema
>;
export type ConversationMessage = z.infer<typeof conversationMessageSchema>;
export type PostTripMessageRequest = z.infer<
  typeof postTripMessageRequestSchema
>;
export type PostTripMessageResponse = z.infer<
  typeof postTripMessageResponseSchema
>;
export type TripMessageAction = z.infer<typeof tripMessageActionSchema>;
export type ListTripMessagesResponse = z.infer<
  typeof listTripMessagesResponseSchema
>;
export type MessageFeedbackRating = z.infer<typeof messageFeedbackRatingSchema>;
export type PostMessageFeedbackRequest = z.infer<
  typeof postMessageFeedbackRequestSchema
>;
export type PostMessageFeedbackResponse = z.infer<
  typeof postMessageFeedbackResponseSchema
>;
export type TripFeedbackSummary = z.infer<typeof tripFeedbackSummarySchema>;
export type IntentClassification = z.infer<typeof intentClassificationSchema>;
