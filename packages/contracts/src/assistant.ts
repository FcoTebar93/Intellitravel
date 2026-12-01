import { z } from "zod";
import { createTripRequestSchema } from "./trip.js";

export const llmProviderSchema = z.enum(["mock", "gemini", "groq"]);

export const tripDraftSchema = z.object({
  destinationQuery: z.string().nullable(),
  durationDays: z.number().int().nullable(),
  interests: z.array(z.string()).nullable(),
});

export const assistantTripContextSchema = z.object({
  destinationQuery: z.string().min(1),
  durationDays: z.number().int().min(1).max(7),
  interests: z.array(z.string()),
});

export const assistantTurnRequestSchema = z.object({
  text: z.string().trim().min(1).max(2000),
  draft: tripDraftSchema,
  trip: assistantTripContextSchema.nullable(),
});

export const assistantTurnResponseSchema = z.object({
  reply: z.string(),
  draft: tripDraftSchema,
  createTrip: createTripRequestSchema.nullable(),
  reset: z.boolean(),
  provider: llmProviderSchema,
  modelUsed: z.boolean(),
});

export type LlmProviderName = z.infer<typeof llmProviderSchema>;
export type AssistantTurnRequest = z.infer<typeof assistantTurnRequestSchema>;
export type AssistantTurnResponse = z.infer<typeof assistantTurnResponseSchema>;
