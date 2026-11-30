import { z } from "zod";

export const healthStatusSchema = z.enum(["ok", "degraded"]);
export const databaseStatusSchema = z.enum(["up", "down"]);

export const healthResponseSchema = z.object({
  status: healthStatusSchema,
  database: databaseStatusSchema,
});

export type HealthResponse = z.infer<typeof healthResponseSchema>;
