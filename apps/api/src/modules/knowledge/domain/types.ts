export type KnowledgeEventType =
  | "TripCreated"
  | "ItineraryPlaceAdded"
  | "ItineraryPlaceRemoved"
  | "ItineraryPlaceUpdated"
  | "TripDestinationChanged"
  | "TripInterestsChanged"
  | "ItineraryGenerated";

export interface KnowledgeOutboxEvent {
  type: KnowledgeEventType;
  tripId: string;
  payload?: Record<string, unknown>;
}

export interface ItineraryChange {
  kind: "added" | "removed" | "updated";
  placeId: string;
}

export interface KnowledgeBuildResult {
  buildId: string;
  tripId: string;
  status:
    | "pending"
    | "building"
    | "completed"
    | "partially_completed"
    | "failed";
  errors: string[];
}

export interface KnowledgeLimits {
  maxSearchesPerBuild: number;
  maxPagesPerEntity: number;
  maxChunksPerDocument: number;
  providerTimeoutMs: number;
  maxJobAttempts: number;
}

export const VOLATILE_DOCUMENT_TYPES = new Set([
  "opening_hours",
  "exhibitions",
  "events",
]);

export function ttlMsForDocumentType(documentType: string): number | null {
  switch (documentType) {
    case "opening_hours":
      return 24 * 60 * 60 * 1000;
    case "exhibitions":
    case "events":
      return 12 * 60 * 60 * 1000;
    default:
      return null;
  }
}
