import { Inject, Injectable, Logger } from "@nestjs/common";
import { DefaultKnowledgeBuilder } from "./default-knowledge-builder.js";
import { DrizzleKnowledgeRepository } from "../infrastructure/drizzle-knowledge.repository.js";
import type { KnowledgeLimits } from "../domain/types.js";
import { KNOWLEDGE_LIMITS } from "../knowledge.tokens.js";

@Injectable()
export class ProcessKnowledgeOutbox {
  private readonly logger = new Logger(ProcessKnowledgeOutbox.name);

  constructor(
    @Inject(DrizzleKnowledgeRepository)
    private readonly knowledge: DrizzleKnowledgeRepository,
    @Inject(DefaultKnowledgeBuilder)
    private readonly builder: DefaultKnowledgeBuilder,
    @Inject(KNOWLEDGE_LIMITS) private readonly limits: KnowledgeLimits,
  ) {}

  async tick(): Promise<void> {
    await this.drainOutbox();
    await this.runJobs();
  }

  private async drainOutbox(): Promise<void> {
    const events = await this.knowledge.listUnprocessedOutbox(20);
    for (const event of events) {
      try {
        await this.handleEvent(event);
        await this.knowledge.markOutboxProcessed(event.id);
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "outbox handling failed";
        this.logger.warn(`Outbox ${event.id}: ${message}`);
      }
    }
  }

  private async handleEvent(event: {
    tripId: string;
    eventType: string;
    payload: Record<string, unknown>;
  }): Promise<void> {
    switch (event.eventType) {
      case "TripCreated":
      case "TripDestinationChanged":
      case "TripInterestsChanged":
        await this.builder.buildTripKnowledge(event.tripId);
        return;
      case "ItineraryGenerated": {
        const placeIds = asStringArray(event.payload.placeIds);
        await this.builder.updateTripKnowledge(
          event.tripId,
          placeIds.map((placeId) => ({ kind: "added", placeId })),
        );
        return;
      }
      case "ItineraryPlaceAdded": {
        const placeId = asString(event.payload.placeId);
        if (placeId) {
          await this.builder.updateTripKnowledge(event.tripId, [
            { kind: "added", placeId },
          ]);
        }
        return;
      }
      case "ItineraryPlaceUpdated": {
        const placeId = asString(event.payload.placeId);
        if (placeId) {
          await this.builder.updateTripKnowledge(event.tripId, [
            { kind: "updated", placeId },
          ]);
        }
        return;
      }
      case "ItineraryPlaceRemoved": {
        const placeId = asString(event.payload.placeId);
        if (placeId) {
          await this.builder.updateTripKnowledge(event.tripId, [
            { kind: "removed", placeId },
          ]);
        }
        return;
      }
      default:
        return;
    }
  }

  private async runJobs(): Promise<void> {
    const jobs = await this.knowledge.listRunnableJobs(5);
    for (const job of jobs) {
      const attempts = job.attempts + 1;
      await this.knowledge.markJobRunning(job.id, attempts);
      await this.knowledge.updateBuildStatus(job.buildId, "building");
      try {
        switch (job.jobType) {
          case "destination_research":
            await this.builder.runDestinationJob(job.tripId);
            break;
          case "place_research": {
            const placeId = job.targetPlaceId;
            if (!placeId) {
              throw new Error("place_research requires targetPlaceId");
            }
            await this.builder.runPlaceJob(job.tripId, placeId);
            break;
          }
          case "unlink_place": {
            const placeId = job.targetPlaceId;
            if (!placeId) {
              throw new Error("unlink_place requires targetPlaceId");
            }
            await this.builder.runUnlinkJob(job.tripId, placeId);
            break;
          }
          case "interest_research":
            await this.builder.runDestinationJob(job.tripId);
            break;
        }
        await this.knowledge.markJobCompleted(job.id);
        this.logger.log(
          `knowledge_job_completed job=${job.id} type=${job.jobType} trip=${job.tripId} attempts=${attempts}`,
        );
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "knowledge job failed";
        const terminal = attempts >= this.limits.maxJobAttempts;
        const nextRetryAt = terminal
          ? null
          : new Date(Date.now() + 2 ** Math.min(attempts, 5) * 1000);
        await this.knowledge.markJobFailed(
          job.id,
          message,
          nextRetryAt,
          terminal,
        );
        this.logger.warn(
          `knowledge_job_failed job=${job.id} type=${job.jobType} trip=${job.tripId} attempts=${attempts} terminal=${terminal} error=${message}`,
        );
      }
      await this.knowledge.refreshBuildFromJobs(job.buildId);
    }
  }
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter(
    (entry): entry is string => typeof entry === "string" && entry.length > 0,
  );
}
