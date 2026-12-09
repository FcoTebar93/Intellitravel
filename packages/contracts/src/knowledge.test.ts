import { describe, expect, it } from "vitest";
import {
  knowledgeResultSchema,
  tripKnowledgeStatusSchema,
} from "./knowledge.js";

describe("knowledge contracts", () => {
  it("parses trip knowledge status", () => {
    const parsed = tripKnowledgeStatusSchema.parse({
      tripId: "6b9f1c0e-1a2b-4c3d-8e9f-0a1b2c3d4e5f",
      status: "pending",
      buildId: null,
      buildType: null,
      documentCount: 0,
      chunkCount: 0,
      lastError: null,
      startedAt: null,
      completedAt: null,
    });
    expect(parsed.status).toBe("pending");
  });

  it("parses knowledge results with provenance", () => {
    const parsed = knowledgeResultSchema.parse({
      chunkId: "6b9f1c0e-1a2b-4c3d-8e9f-0a1b2c3d4e5f",
      documentId: "6b9f1c0e-1a2b-4c3d-8e9f-0a1b2c3d4e60",
      entityId: null,
      title: "Overview",
      content: "Historic city center.",
      documentType: "destination_overview",
      sourceUrl: "https://example.com",
      sourceProvider: "wikipedia",
      retrievedAt: "2026-01-01T00:00:00.000Z",
      lastVerifiedAt: "2026-01-01T00:00:00.000Z",
      expiresAt: null,
      score: 0.9,
      contentOrigin: "extracted",
    });
    expect(parsed.contentOrigin).toBe("extracted");
  });
});
