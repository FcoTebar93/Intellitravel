import { Inject, Injectable, Logger } from "@nestjs/common";
import type { OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import type { AppEnv } from "../../../infrastructure/config/env.js";
import { ProcessKnowledgeOutbox } from "../application/process-knowledge-outbox.js";

export const KNOWLEDGE_WORKER_ENV = Symbol("KNOWLEDGE_WORKER_ENV");

@Injectable()
export class KnowledgeWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(KnowledgeWorker.name);
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    @Inject(ProcessKnowledgeOutbox)
    private readonly processor: ProcessKnowledgeOutbox,
    @Inject(KNOWLEDGE_WORKER_ENV)
    private readonly env: Pick<
      AppEnv,
      "KNOWLEDGE_WORKER_ENABLED" | "KNOWLEDGE_WORKER_POLL_MS"
    >,
  ) {}

  onModuleInit(): void {
    if (!this.env.KNOWLEDGE_WORKER_ENABLED) {
      this.logger.log("Knowledge worker disabled");
      return;
    }
    this.timer = setInterval(() => {
      void this.safeTick();
    }, this.env.KNOWLEDGE_WORKER_POLL_MS);
    // Unref so tests/process exit aren't blocked by the interval.
    this.timer.unref?.();
    void this.safeTick();
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private async safeTick(): Promise<void> {
    if (this.running) {
      return;
    }
    this.running = true;
    try {
      await this.processor.tick();
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "knowledge worker tick failed";
      this.logger.warn(message);
    } finally {
      this.running = false;
    }
  }
}
