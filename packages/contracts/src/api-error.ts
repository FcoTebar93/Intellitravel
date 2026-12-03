import { z } from "zod";

export const apiErrorCodeSchema = z.enum([
  "VALIDATION_ERROR",
  "NOT_FOUND",
  "FORBIDDEN",
  "DEMO_READ_ONLY",
  "PROVIDER_UNAVAILABLE",
  "PROVIDER_RATE_LIMITED",
  "RATE_LIMITED",
  "AI_OUTPUT_INVALID",
  "ITINERARY_VALIDATION_FAILED",
  "INTERNAL_ERROR",
]);

export const apiErrorBodySchema = z.object({
  error: z.object({
    code: apiErrorCodeSchema,
    message: z.string(),
    details: z.array(
      z.object({
        field: z.string(),
        message: z.string(),
      }),
    ),
    requestId: z.uuid(),
  }),
});

export type ApiErrorCode = z.infer<typeof apiErrorCodeSchema>;
export type ApiErrorBody = z.infer<typeof apiErrorBodySchema>;
