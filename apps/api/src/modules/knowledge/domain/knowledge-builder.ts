import type {
  ItineraryChange,
  KnowledgeBuildResult,
} from "./types.js";

export interface KnowledgeBuilder {
  buildTripKnowledge(tripId: string): Promise<KnowledgeBuildResult>;
  updateTripKnowledge(
    tripId: string,
    changes: ItineraryChange[],
  ): Promise<KnowledgeBuildResult>;
  rebuildEntityKnowledge(
    tripId: string,
    entityId: string,
  ): Promise<KnowledgeBuildResult>;
}
