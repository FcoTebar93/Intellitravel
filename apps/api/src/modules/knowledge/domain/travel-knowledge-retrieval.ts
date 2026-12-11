import type { KnowledgeResult } from "@intellitravel/contracts";
import type { WebSearchResult } from "./web-search-provider.js";

export interface TravelKnowledgeRetrieval {
  searchKnowledge(input: {
    tripId: string;
    query: string;
    entityIds?: string[];
    documentTypes?: string[];
    limit?: number;
  }): Promise<KnowledgeResult[]>;

  getEntityKnowledge(input: {
    tripId: string;
    entityId: string;
  }): Promise<KnowledgeResult[]>;

  getDestinationKnowledge(input: {
    tripId: string;
    topic: string;
  }): Promise<KnowledgeResult[]>;

  searchExternalInformation(input: {
    tripId: string;
    query: string;
  }): Promise<WebSearchResult[]>;
}
