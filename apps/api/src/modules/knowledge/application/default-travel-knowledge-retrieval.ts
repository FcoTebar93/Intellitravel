import { Inject, Injectable } from "@nestjs/common";
import type { KnowledgeResult } from "@intellitravel/contracts";
import type { EmbeddingProvider } from "../domain/embedding-provider.js";
import type { TravelKnowledgeRetrieval } from "../domain/travel-knowledge-retrieval.js";
import type {
  WebSearchProvider,
  WebSearchResult,
} from "../domain/web-search-provider.js";
import { DrizzleKnowledgeRepository } from "../infrastructure/drizzle-knowledge.repository.js";
import {
  EMBEDDING_PROVIDER,
  WEB_SEARCH_PROVIDER,
} from "../knowledge.tokens.js";

@Injectable()
export class DefaultTravelKnowledgeRetrieval
  implements TravelKnowledgeRetrieval
{
  constructor(
    @Inject(DrizzleKnowledgeRepository)
    private readonly knowledge: DrizzleKnowledgeRepository,
    @Inject(EMBEDDING_PROVIDER)
    private readonly embeddings: EmbeddingProvider,
    @Inject(WEB_SEARCH_PROVIDER)
    private readonly webSearch: WebSearchProvider,
  ) {}

  async searchKnowledge(input: {
    tripId: string;
    query: string;
    entityIds?: string[];
    documentTypes?: string[];
    limit?: number;
  }): Promise<KnowledgeResult[]> {
    const query = input.query.trim();
    if (query.length === 0) {
      return [];
    }
    const [embedding] = await this.embeddings.embed([query]);
    return this.knowledge.searchHybrid({
      tripId: input.tripId,
      query,
      entityIds: input.entityIds,
      documentTypes: input.documentTypes,
      limit: input.limit ?? 5,
      queryEmbedding: embedding ?? null,
    });
  }

  async getEntityKnowledge(input: {
    tripId: string;
    entityId: string;
  }): Promise<KnowledgeResult[]> {
    return this.knowledge.listEntityDocuments({
      tripId: input.tripId,
      entityId: input.entityId,
      limit: 8,
    });
  }

  async getDestinationKnowledge(input: {
    tripId: string;
    topic: string;
  }): Promise<KnowledgeResult[]> {
    return this.searchKnowledge({
      tripId: input.tripId,
      query: input.topic,
      documentTypes: [
        "destination_overview",
        "historical_context",
        "cultural_information",
        "topic_research",
      ],
      limit: 6,
    });
  }

  async searchExternalInformation(input: {
    tripId: string;
    query: string;
  }): Promise<WebSearchResult[]> {
    void input.tripId;
    const results = await this.webSearch.search(input.query, { maxResults: 5 });
    return [...results];
  }
}
