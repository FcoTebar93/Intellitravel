import { z } from "zod";

export const knowledgeBuildStatusSchema = z.enum([
  "pending",
  "building",
  "completed",
  "partially_completed",
  "failed",
  "none",
]);

export const knowledgeBuildTypeSchema = z.enum([
  "full",
  "destination",
  "incremental",
  "entity_rebuild",
]);

export const tripKnowledgeStatusSchema = z.object({
  tripId: z.uuid(),
  status: knowledgeBuildStatusSchema,
  buildId: z.uuid().nullable(),
  buildType: knowledgeBuildTypeSchema.nullable(),
  documentCount: z.number().int().nonnegative(),
  chunkCount: z.number().int().nonnegative(),
  lastError: z.string().nullable(),
  startedAt: z.iso.datetime().nullable(),
  completedAt: z.iso.datetime().nullable(),
});

export const knowledgeResultSchema = z.object({
  chunkId: z.uuid(),
  documentId: z.uuid(),
  entityId: z.uuid().nullable(),
  title: z.string().min(1),
  content: z.string().min(1),
  documentType: z.string().min(1),
  sourceUrl: z.string().nullable(),
  sourceProvider: z.string().min(1),
  retrievedAt: z.iso.datetime(),
  lastVerifiedAt: z.iso.datetime(),
  expiresAt: z.iso.datetime().nullable(),
  score: z.number(),
  contentOrigin: z.enum(["extracted", "normalized", "llm_synthesis"]),
});

export type KnowledgeBuildStatus = z.infer<typeof knowledgeBuildStatusSchema>;
export type TripKnowledgeStatus = z.infer<typeof tripKnowledgeStatusSchema>;
export type KnowledgeResult = z.infer<typeof knowledgeResultSchema>;
