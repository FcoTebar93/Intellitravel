import { Module, type DynamicModule } from "@nestjs/common";
import type { AppEnv } from "../../infrastructure/config/env.js";
import { DefaultKnowledgeBuilder } from "./application/default-knowledge-builder.js";
import { DefaultTravelKnowledgeRetrieval } from "./application/default-travel-knowledge-retrieval.js";
import { EnqueueKnowledgeEvent } from "./application/enqueue-knowledge-event.js";
import { GetTripKnowledgeStatus } from "./application/get-trip-knowledge-status.js";
import { ProcessKnowledgeOutbox } from "./application/process-knowledge-outbox.js";
import type { KnowledgeLimits } from "./domain/types.js";
import type { EmbeddingProvider } from "./domain/embedding-provider.js";
import type { WebSearchProvider } from "./domain/web-search-provider.js";
import { BraveWebSearchProvider } from "./infrastructure/brave-web-search-provider.js";
import { DrizzleKnowledgeRepository } from "./infrastructure/drizzle-knowledge.repository.js";
import {
  KnowledgeWorker,
  KNOWLEDGE_WORKER_ENV,
} from "./infrastructure/knowledge-worker.js";
import { MockEmbeddingProvider } from "./infrastructure/mock-embedding-provider.js";
import { MockWebSearchProvider } from "./infrastructure/mock-web-search-provider.js";
import { TavilyWebSearchProvider } from "./infrastructure/tavily-web-search-provider.js";
import {
  EMBEDDING_PROVIDER,
  KNOWLEDGE_LIMITS,
  TOPIC_PACK_PROVIDER,
  WEB_SEARCH_PROVIDER,
} from "./knowledge.tokens.js";
import { KnowledgeController } from "./presentation/knowledge.controller.js";

@Module({})
export class KnowledgeModule {
  /**
   * `dependencies` must include the same PlacesModule instance as AppModule
   * so WIKIPEDIA_PROVIDER is shared.
   */
  static forRoot(env: AppEnv, dependencies: DynamicModule[]): DynamicModule {
    const limits: KnowledgeLimits = {
      maxSearchesPerBuild: env.KNOWLEDGE_MAX_SEARCHES_PER_BUILD,
      maxPagesPerEntity: env.KNOWLEDGE_MAX_PAGES_PER_ENTITY,
      maxChunksPerDocument: env.KNOWLEDGE_MAX_CHUNKS_PER_DOCUMENT,
      providerTimeoutMs: env.KNOWLEDGE_PROVIDER_TIMEOUT_MS,
      maxJobAttempts: env.KNOWLEDGE_MAX_JOB_ATTEMPTS,
    };

    return {
      module: KnowledgeModule,
      imports: [...dependencies],
      controllers: [KnowledgeController],
      providers: [
        {
          provide: KNOWLEDGE_LIMITS,
          useValue: limits,
        },
        {
          provide: WEB_SEARCH_PROVIDER,
          useFactory: (): WebSearchProvider => {
            switch (env.WEB_SEARCH_PROVIDER) {
              case "tavily":
                return new TavilyWebSearchProvider({
                  apiKey: env.TAVILY_API_KEY,
                  timeoutMs: env.KNOWLEDGE_PROVIDER_TIMEOUT_MS,
                });
              case "brave":
                return new BraveWebSearchProvider({
                  apiKey: env.BRAVE_SEARCH_API_KEY,
                  timeoutMs: env.KNOWLEDGE_PROVIDER_TIMEOUT_MS,
                });
              case "mock":
                return new MockWebSearchProvider();
            }
          },
        },
        {
          provide: EMBEDDING_PROVIDER,
          useFactory: (): EmbeddingProvider => new MockEmbeddingProvider(),
        },
        {
          provide: KNOWLEDGE_WORKER_ENV,
          useValue: {
            KNOWLEDGE_WORKER_ENABLED: env.KNOWLEDGE_WORKER_ENABLED,
            KNOWLEDGE_WORKER_POLL_MS: env.KNOWLEDGE_WORKER_POLL_MS,
          },
        },
        {
          provide: TOPIC_PACK_PROVIDER,
          useValue: env.TOPIC_PACK_PROVIDER,
        },
        DrizzleKnowledgeRepository,
        DefaultKnowledgeBuilder,
        DefaultTravelKnowledgeRetrieval,
        EnqueueKnowledgeEvent,
        GetTripKnowledgeStatus,
        ProcessKnowledgeOutbox,
        KnowledgeWorker,
      ],
      exports: [
        EnqueueKnowledgeEvent,
        DefaultTravelKnowledgeRetrieval,
        DefaultKnowledgeBuilder,
        ProcessKnowledgeOutbox,
        DrizzleKnowledgeRepository,
        WEB_SEARCH_PROVIDER,
        TOPIC_PACK_PROVIDER,
      ],
    };
  }
}
