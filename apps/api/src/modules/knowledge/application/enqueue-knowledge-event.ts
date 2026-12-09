import { Inject, Injectable } from "@nestjs/common";
import type { KnowledgeOutboxEvent } from "../domain/types.js";
import { DrizzleKnowledgeRepository } from "../infrastructure/drizzle-knowledge.repository.js";

@Injectable()
export class EnqueueKnowledgeEvent {
  constructor(
    @Inject(DrizzleKnowledgeRepository)
    private readonly knowledge: DrizzleKnowledgeRepository,
  ) {}

  execute(event: KnowledgeOutboxEvent): Promise<void> {
    return this.knowledge.enqueueEvent(event);
  }
}
