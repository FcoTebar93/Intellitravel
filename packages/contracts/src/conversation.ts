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

/**
 * Bounded, secret-free metadata. Known keys are typed; any other key is
 * dropped on parse so arbitrary payloads never reach the database.
 */
export const conversationMessageMetadataSchema = z.object({
  intent: assistantIntentSchema.optional(),
  sources: z.array(assistantSourceSchema).max(8).optional(),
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
});

/** Most recent messages for a trip, oldest first. */
export const listTripMessagesResponseSchema = z.object({
  messages: z.array(conversationMessageSchema).max(50),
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
export type ListTripMessagesResponse = z.infer<
  typeof listTripMessagesResponseSchema
>;
export type IntentClassification = z.infer<typeof intentClassificationSchema>;
