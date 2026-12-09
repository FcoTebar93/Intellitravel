import { describe, expect, it, vi } from "vitest";
import { ProcessKnowledgeOutbox } from "./process-knowledge-outbox.js";
import type { DefaultKnowledgeBuilder } from "./default-knowledge-builder.js";
import type { DrizzleKnowledgeRepository } from "../infrastructure/drizzle-knowledge.repository.js";
import type { KnowledgeLimits } from "../domain/types.js";

describe("ProcessKnowledgeOutbox", () => {
  const limits: KnowledgeLimits = {
    maxSearchesPerBuild: 8,
    maxPagesPerEntity: 3,
    maxChunksPerDocument: 8,
    providerTimeoutMs: 1000,
    maxJobAttempts: 3,
  };

  it("turns TripCreated into a destination build", async () => {
    const knowledge = {
      listUnprocessedOutbox: vi.fn().mockResolvedValue([
        {
          id: "outbox-1",
          tripId: "trip-1",
          eventType: "TripCreated",
          payload: {},
        },
      ]),
      markOutboxProcessed: vi.fn().mockResolvedValue(undefined),
      listRunnableJobs: vi.fn().mockResolvedValue([]),
    } as unknown as DrizzleKnowledgeRepository;
    const builder = {
      buildTripKnowledge: vi.fn().mockResolvedValue({
        buildId: "build-1",
        tripId: "trip-1",
        status: "pending",
        errors: [],
      }),
    } as unknown as DefaultKnowledgeBuilder;

    const processor = new ProcessKnowledgeOutbox(knowledge, builder, limits);
    await processor.tick();

    expect(builder.buildTripKnowledge).toHaveBeenCalledWith("trip-1");
    expect(knowledge.markOutboxProcessed).toHaveBeenCalledWith("outbox-1");
  });

  it("retries failed jobs until the attempt cap then marks failed", async () => {
    const knowledge = {
      listUnprocessedOutbox: vi.fn().mockResolvedValue([]),
      listRunnableJobs: vi.fn().mockResolvedValue([
        {
          id: "job-1",
          buildId: "build-1",
          tripId: "trip-1",
          jobType: "destination_research",
          targetEntityId: null,
          targetPlaceId: null,
          attempts: 2,
          idempotencyKey: "k",
        },
      ]),
      markJobRunning: vi.fn(),
      updateBuildStatus: vi.fn(),
      markJobFailed: vi.fn(),
      refreshBuildFromJobs: vi.fn(),
    } as unknown as DrizzleKnowledgeRepository;
    const builder = {
      runDestinationJob: vi.fn().mockRejectedValue(new Error("provider down")),
    } as unknown as DefaultKnowledgeBuilder;

    const processor = new ProcessKnowledgeOutbox(knowledge, builder, limits);
    await processor.tick();

    expect(knowledge.markJobFailed).toHaveBeenCalledWith(
      "job-1",
      "provider down",
      null,
      true,
    );
  });
});
