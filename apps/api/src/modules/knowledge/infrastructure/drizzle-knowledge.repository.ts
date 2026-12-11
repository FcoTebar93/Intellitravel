import { Inject, Injectable } from "@nestjs/common";
import {
  tripKnowledgeStatusSchema,
  type KnowledgeResult,
  type TripKnowledgeStatus,
} from "@intellitravel/contracts";
import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { DRIZZLE } from "../../../infrastructure/database/database.module.js";
import type { Database } from "../../../infrastructure/database/database.js";
import {
  knowledgeBuilds,
  knowledgeChunks,
  knowledgeDocuments,
  knowledgeEntities,
  knowledgeJobs,
  knowledgeOutbox,
  knowledgeSources,
  tripKnowledge,
} from "../../../infrastructure/database/schema.js";
import type { KnowledgeOutboxEvent } from "../domain/types.js";
import { ttlMsForDocumentType } from "../domain/types.js";
import {
  chunkText,
  contentHash,
  domainOf,
  estimateTokenCount,
  normalizeUrl,
} from "../application/content-utils.js";
import type { EmbeddingProvider } from "../domain/embedding-provider.js";
import { EMBEDDING_PROVIDER } from "../knowledge.tokens.js";
import type { KnowledgeLimits } from "../domain/types.js";
import { KNOWLEDGE_LIMITS } from "../knowledge.tokens.js";

export type KnowledgeDocumentType =
  | "destination_overview"
  | "historical_context"
  | "cultural_information"
  | "restaurant_information"
  | "museum_information"
  | "practical_information"
  | "opening_hours"
  | "exhibitions"
  | "events"
  | "transportation"
  | "topic_research";

export interface PersistDocumentInput {
  tripId: string;
  entityId: string | null;
  documentType: KnowledgeDocumentType;
  title: string;
  content: string;
  language?: string;
  contentOrigin?: "extracted" | "normalized" | "llm_synthesis";
  source: {
    provider: string;
    sourceType:
      | "wikipedia"
      | "wikidata"
      | "official_site"
      | "place_website"
      | "web_search"
      | "places_provider"
      | "other";
    url: string | null;
    title: string | null;
    reliability?: number;
  };
}

@Injectable()
export class DrizzleKnowledgeRepository {
  constructor(
    @Inject(DRIZZLE) private readonly database: Database,
    @Inject(EMBEDDING_PROVIDER)
    private readonly embeddings: EmbeddingProvider,
    @Inject(KNOWLEDGE_LIMITS) private readonly limits: KnowledgeLimits,
  ) {}

  async enqueueEvent(event: KnowledgeOutboxEvent): Promise<void> {
    await this.database.insert(knowledgeOutbox).values({
      tripId: event.tripId,
      eventType: event.type,
      payload: event.payload ?? {},
    });
  }

  async enqueueEventInTransaction(
    event: KnowledgeOutboxEvent,
    work: (tx: Database) => Promise<void>,
  ): Promise<void> {
    await this.database.transaction(async (tx) => {
      await work(tx as unknown as Database);
      await tx.insert(knowledgeOutbox).values({
        tripId: event.tripId,
        eventType: event.type,
        payload: event.payload ?? {},
      });
    });
  }

  async listUnprocessedOutbox(limit = 20): Promise<
    Array<{
      id: string;
      tripId: string;
      eventType: KnowledgeOutboxEvent["type"];
      payload: Record<string, unknown>;
    }>
  > {
    const rows = await this.database
      .select()
      .from(knowledgeOutbox)
      .where(isNull(knowledgeOutbox.processedAt))
      .orderBy(asc(knowledgeOutbox.createdAt))
      .limit(limit);
    return rows.map((row) => ({
      id: row.id,
      tripId: row.tripId,
      eventType: row.eventType as KnowledgeOutboxEvent["type"],
      payload: row.payload,
    }));
  }

  async markOutboxProcessed(id: string): Promise<void> {
    await this.database
      .update(knowledgeOutbox)
      .set({ processedAt: new Date() })
      .where(eq(knowledgeOutbox.id, id));
  }

  async createBuild(input: {
    tripId: string;
    buildType: "full" | "destination" | "incremental" | "entity_rebuild";
    itineraryVersion?: number | null;
  }): Promise<string> {
    const rows = await this.database
      .insert(knowledgeBuilds)
      .values({
        tripId: input.tripId,
        status: "pending",
        buildType: input.buildType,
        itineraryVersion: input.itineraryVersion ?? null,
      })
      .returning({ id: knowledgeBuilds.id });
    const id = rows[0]?.id;
    if (!id) {
      throw new Error("Failed to create knowledge build");
    }
    return id;
  }

  async updateBuildStatus(
    buildId: string,
    status:
      "pending" | "building" | "completed" | "partially_completed" | "failed",
    patch: { error?: string | null; metadata?: Record<string, unknown> } = {},
  ): Promise<void> {
    const now = new Date();
    await this.database
      .update(knowledgeBuilds)
      .set({
        status,
        ...(patch.error !== undefined ? { error: patch.error } : {}),
        ...(patch.metadata ? { metadata: patch.metadata } : {}),
        ...(status === "building" ? { startedAt: now } : {}),
        ...(status === "completed" ||
        status === "partially_completed" ||
        status === "failed"
          ? { completedAt: now }
          : {}),
      })
      .where(eq(knowledgeBuilds.id, buildId));
  }

  async ensureJob(input: {
    buildId: string;
    tripId: string;
    jobType:
      | "destination_research"
      | "place_research"
      | "unlink_place"
      | "interest_research";
    idempotencyKey: string;
    targetEntityId?: string | null;
    targetPlaceId?: string | null;
  }): Promise<string> {
    const existing = await this.database
      .select({ id: knowledgeJobs.id })
      .from(knowledgeJobs)
      .where(eq(knowledgeJobs.idempotencyKey, input.idempotencyKey))
      .limit(1);
    if (existing[0]) {
      return existing[0].id;
    }
    const rows = await this.database
      .insert(knowledgeJobs)
      .values({
        buildId: input.buildId,
        tripId: input.tripId,
        jobType: input.jobType,
        idempotencyKey: input.idempotencyKey,
        targetEntityId: input.targetEntityId ?? null,
        targetPlaceId: input.targetPlaceId ?? null,
        status: "pending",
      })
      .onConflictDoNothing()
      .returning({ id: knowledgeJobs.id });
    if (rows[0]) {
      return rows[0].id;
    }
    const again = await this.database
      .select({ id: knowledgeJobs.id })
      .from(knowledgeJobs)
      .where(eq(knowledgeJobs.idempotencyKey, input.idempotencyKey))
      .limit(1);
    if (!again[0]) {
      throw new Error("Failed to ensure knowledge job");
    }
    return again[0].id;
  }

  async listRunnableJobs(limit = 10): Promise<
    Array<{
      id: string;
      buildId: string;
      tripId: string;
      jobType:
        | "destination_research"
        | "place_research"
        | "unlink_place"
        | "interest_research";
      targetEntityId: string | null;
      targetPlaceId: string | null;
      attempts: number;
      idempotencyKey: string;
    }>
  > {
    const now = new Date();
    const rows = await this.database
      .select()
      .from(knowledgeJobs)
      .where(eq(knowledgeJobs.status, "pending"))
      .orderBy(asc(knowledgeJobs.createdAt))
      .limit(limit * 2);
    return rows
      .filter(
        (row) =>
          row.nextRetryAt === null ||
          row.nextRetryAt.getTime() <= now.getTime(),
      )
      .slice(0, limit)
      .map((row) => ({
        id: row.id,
        buildId: row.buildId,
        tripId: row.tripId,
        jobType: row.jobType as
          | "destination_research"
          | "place_research"
          | "unlink_place"
          | "interest_research",
        targetEntityId: row.targetEntityId,
        targetPlaceId: row.targetPlaceId,
        attempts: row.attempts,
        idempotencyKey: row.idempotencyKey,
      }));
  }

  async markJobRunning(jobId: string, attempts: number): Promise<void> {
    await this.database
      .update(knowledgeJobs)
      .set({
        status: "running",
        attempts,
        updatedAt: new Date(),
        error: null,
      })
      .where(eq(knowledgeJobs.id, jobId));
  }

  async markJobCompleted(jobId: string): Promise<void> {
    await this.database
      .update(knowledgeJobs)
      .set({ status: "completed", updatedAt: new Date(), error: null })
      .where(eq(knowledgeJobs.id, jobId));
  }

  async markJobFailed(
    jobId: string,
    error: string,
    nextRetryAt: Date | null,
    terminal: boolean,
  ): Promise<void> {
    await this.database
      .update(knowledgeJobs)
      .set({
        status: terminal ? "failed" : "pending",
        error,
        nextRetryAt,
        updatedAt: new Date(),
      })
      .where(eq(knowledgeJobs.id, jobId));
  }

  async refreshBuildFromJobs(buildId: string): Promise<void> {
    const jobs = await this.database
      .select({ status: knowledgeJobs.status, error: knowledgeJobs.error })
      .from(knowledgeJobs)
      .where(eq(knowledgeJobs.buildId, buildId));
    if (jobs.length === 0) {
      return;
    }
    const pending = jobs.some(
      (job) => job.status === "pending" || job.status === "running",
    );
    if (pending) {
      await this.updateBuildStatus(buildId, "building");
      return;
    }
    const failed = jobs.filter((job) => job.status === "failed");
    const completed = jobs.filter((job) => job.status === "completed");
    if (failed.length === 0) {
      await this.updateBuildStatus(buildId, "completed", { error: null });
      return;
    }
    if (completed.length === 0) {
      await this.updateBuildStatus(buildId, "failed", {
        error: failed[0]?.error ?? "All knowledge jobs failed",
      });
      return;
    }
    await this.updateBuildStatus(buildId, "partially_completed", {
      error: failed
        .map((job) => job.error)
        .filter(Boolean)
        .join("; "),
    });
  }

  async upsertDestinationEntity(input: {
    tripId: string;
    name: string;
    latitude: number | null;
    longitude: number | null;
  }): Promise<string> {
    const existing = await this.database
      .select({
        entityId: tripKnowledge.entityId,
        name: knowledgeEntities.canonicalName,
      })
      .from(tripKnowledge)
      .innerJoin(
        knowledgeEntities,
        eq(tripKnowledge.entityId, knowledgeEntities.id),
      )
      .where(
        and(
          eq(tripKnowledge.tripId, input.tripId),
          eq(tripKnowledge.knowledgeRole, "destination"),
        ),
      )
      .limit(1);
    if (existing[0]) {
      await this.database
        .update(knowledgeEntities)
        .set({
          canonicalName: input.name,
          latitude: input.latitude,
          longitude: input.longitude,
          updatedAt: new Date(),
        })
        .where(eq(knowledgeEntities.id, existing[0].entityId));
      return existing[0].entityId;
    }

    const inserted = await this.database
      .insert(knowledgeEntities)
      .values({
        entityType: "destination",
        canonicalName: input.name,
        latitude: input.latitude,
        longitude: input.longitude,
      })
      .returning({ id: knowledgeEntities.id });
    const entityId = inserted[0]?.id;
    if (!entityId) {
      throw new Error("Failed to insert destination entity");
    }
    await this.database
      .insert(tripKnowledge)
      .values({
        tripId: input.tripId,
        entityId,
        knowledgeRole: "destination",
        relevance: 1,
      })
      .onConflictDoNothing();
    return entityId;
  }

  async upsertPlaceEntity(input: {
    tripId: string;
    placeId: string;
    name: string;
    category: string;
    latitude: number;
    longitude: number;
    address: string | null;
  }): Promise<string> {
    const byPlace = await this.database
      .select({ id: knowledgeEntities.id })
      .from(knowledgeEntities)
      .where(eq(knowledgeEntities.placeId, input.placeId))
      .limit(1);
    let entityId = byPlace[0]?.id;
    if (!entityId) {
      const inserted = await this.database
        .insert(knowledgeEntities)
        .values({
          entityType: "place",
          canonicalName: input.name,
          description: input.category,
          address: input.address,
          latitude: input.latitude,
          longitude: input.longitude,
          placeId: input.placeId,
          externalIds: { placeId: input.placeId },
        })
        .returning({ id: knowledgeEntities.id });
      entityId = inserted[0]?.id;
      if (!entityId) {
        throw new Error("Failed to insert place entity");
      }
    } else {
      await this.database
        .update(knowledgeEntities)
        .set({
          canonicalName: input.name,
          description: input.category,
          address: input.address,
          latitude: input.latitude,
          longitude: input.longitude,
          updatedAt: new Date(),
        })
        .where(eq(knowledgeEntities.id, entityId));
    }

    await this.database
      .insert(tripKnowledge)
      .values({
        tripId: input.tripId,
        entityId,
        knowledgeRole: "itinerary_place",
        relevance: 1,
      })
      .onConflictDoNothing();
    return entityId;
  }

  async unlinkPlaceFromTrip(tripId: string, placeId: string): Promise<void> {
    const entities = await this.database
      .select({ id: knowledgeEntities.id })
      .from(knowledgeEntities)
      .where(eq(knowledgeEntities.placeId, placeId));
    const entityIds = entities.map((row) => row.id);
    if (entityIds.length === 0) {
      return;
    }
    await this.database
      .delete(tripKnowledge)
      .where(
        and(
          eq(tripKnowledge.tripId, tripId),
          inArray(tripKnowledge.entityId, entityIds),
        ),
      );
    await this.database
      .delete(knowledgeChunks)
      .where(
        and(
          eq(knowledgeChunks.tripId, tripId),
          inArray(knowledgeChunks.entityId, entityIds),
        ),
      );
    await this.database
      .delete(knowledgeDocuments)
      .where(
        and(
          eq(knowledgeDocuments.tripId, tripId),
          inArray(knowledgeDocuments.entityId, entityIds),
        ),
      );
  }

  async persistDocument(input: PersistDocumentInput): Promise<string | null> {
    const content = input.content.trim();
    if (content.length < 20) {
      return null;
    }
    const hash = contentHash(`${input.documentType}:${content}`);
    const now = new Date();
    const ttl = ttlMsForDocumentType(input.documentType);
    const canonicalUrl = normalizeUrl(input.source.url);

    const sourceRows = await this.database
      .insert(knowledgeSources)
      .values({
        provider: input.source.provider,
        sourceType: input.source.sourceType,
        url: input.source.url,
        canonicalUrl,
        domain: domainOf(canonicalUrl),
        title: input.source.title,
        retrievedAt: now,
        lastVerifiedAt: now,
        reliability: input.source.reliability ?? 0.7,
      })
      .returning({ id: knowledgeSources.id });
    const sourceId = sourceRows[0]?.id;
    if (!sourceId) {
      throw new Error("Failed to insert knowledge source");
    }

    const existing = await this.database
      .select({ id: knowledgeDocuments.id })
      .from(knowledgeDocuments)
      .where(
        and(
          eq(knowledgeDocuments.tripId, input.tripId),
          eq(knowledgeDocuments.contentHash, hash),
        ),
      )
      .limit(1);
    if (existing[0]) {
      await this.database
        .update(knowledgeDocuments)
        .set({
          lastVerifiedAt: now,
          sourceId,
          updatedAt: now,
        })
        .where(eq(knowledgeDocuments.id, existing[0].id));
      return existing[0].id;
    }

    const docRows = await this.database
      .insert(knowledgeDocuments)
      .values({
        tripId: input.tripId,
        entityId: input.entityId,
        sourceId,
        documentType: input.documentType,
        title: input.title.slice(0, 200),
        content,
        language: input.language ?? "es",
        contentHash: hash,
        contentOrigin: input.contentOrigin ?? "extracted",
        retrievedAt: now,
        lastVerifiedAt: now,
        expiresAt: ttl === null ? null : new Date(now.getTime() + ttl),
      })
      .onConflictDoNothing()
      .returning({ id: knowledgeDocuments.id });
    const documentId = docRows[0]?.id;
    if (!documentId) {
      const again = await this.database
        .select({ id: knowledgeDocuments.id })
        .from(knowledgeDocuments)
        .where(
          and(
            eq(knowledgeDocuments.tripId, input.tripId),
            eq(knowledgeDocuments.contentHash, hash),
          ),
        )
        .limit(1);
      return again[0]?.id ?? null;
    }

    const chunks = chunkText(content, this.limits.maxChunksPerDocument);
    if (chunks.length === 0) {
      return documentId;
    }
    const vectors = await this.embeddings.embed(chunks);
    await this.database.insert(knowledgeChunks).values(
      chunks.map((chunk, index) => ({
        documentId,
        tripId: input.tripId,
        entityId: input.entityId,
        content: chunk,
        chunkIndex: index,
        embedding: vectors[index] ?? null,
        embeddingModel: this.embeddings.model,
        tokenCount: estimateTokenCount(chunk),
        metadata: { documentType: input.documentType },
      })),
    );
    return documentId;
  }

  async getTripStatus(tripId: string): Promise<TripKnowledgeStatus> {
    const builds = await this.database
      .select()
      .from(knowledgeBuilds)
      .where(eq(knowledgeBuilds.tripId, tripId))
      .orderBy(desc(knowledgeBuilds.createdAt))
      .limit(1);
    const build = builds[0];
    const docCount = await this.database
      .select({ count: sql<number>`count(*)::int` })
      .from(knowledgeDocuments)
      .where(eq(knowledgeDocuments.tripId, tripId));
    const chunkCount = await this.database
      .select({ count: sql<number>`count(*)::int` })
      .from(knowledgeChunks)
      .where(eq(knowledgeChunks.tripId, tripId));

    return tripKnowledgeStatusSchema.parse({
      tripId,
      status: build?.status ?? "none",
      buildId: build?.id ?? null,
      buildType: build?.buildType ?? null,
      documentCount: docCount[0]?.count ?? 0,
      chunkCount: chunkCount[0]?.count ?? 0,
      lastError: build?.error ?? null,
      startedAt: build?.startedAt?.toISOString() ?? null,
      completedAt: build?.completedAt?.toISOString() ?? null,
    });
  }

  async listEntityDocuments(input: {
    tripId: string;
    entityId: string;
    limit?: number;
  }): Promise<KnowledgeResult[]> {
    const limit = Math.min(Math.max(input.limit ?? 8, 1), 20);
    const rows = await this.database
      .select({
        chunkId: knowledgeChunks.id,
        documentId: knowledgeDocuments.id,
        entityId: knowledgeChunks.entityId,
        title: knowledgeDocuments.title,
        content: knowledgeChunks.content,
        documentType: knowledgeDocuments.documentType,
        contentOrigin: knowledgeDocuments.contentOrigin,
        retrievedAt: knowledgeDocuments.retrievedAt,
        lastVerifiedAt: knowledgeDocuments.lastVerifiedAt,
        expiresAt: knowledgeDocuments.expiresAt,
        sourceUrl: knowledgeSources.canonicalUrl,
        sourceProvider: knowledgeSources.provider,
      })
      .from(knowledgeChunks)
      .innerJoin(
        knowledgeDocuments,
        eq(knowledgeChunks.documentId, knowledgeDocuments.id),
      )
      .innerJoin(
        knowledgeSources,
        eq(knowledgeDocuments.sourceId, knowledgeSources.id),
      )
      .where(
        and(
          eq(knowledgeChunks.tripId, input.tripId),
          eq(knowledgeChunks.entityId, input.entityId),
        ),
      )
      .orderBy(asc(knowledgeChunks.chunkIndex))
      .limit(limit);
    return rows.map((row) => ({
      chunkId: row.chunkId,
      documentId: row.documentId,
      entityId: row.entityId,
      title: row.title,
      content: row.content,
      documentType: row.documentType,
      sourceUrl: row.sourceUrl,
      sourceProvider: row.sourceProvider,
      retrievedAt: row.retrievedAt.toISOString(),
      lastVerifiedAt: row.lastVerifiedAt.toISOString(),
      expiresAt: row.expiresAt?.toISOString() ?? null,
      score: 1,
      contentOrigin: row.contentOrigin,
    }));
  }

  async searchHybrid(input: {
    tripId: string;
    query: string;
    entityIds?: string[];
    documentTypes?: string[];
    limit: number;
    queryEmbedding: number[] | null;
  }): Promise<KnowledgeResult[]> {
    const limit = Math.min(Math.max(input.limit, 1), 20);
    const ftsRows = await this.database.execute<{
      chunk_id: string;
      document_id: string;
      entity_id: string | null;
      title: string;
      content: string;
      document_type: string;
      content_origin: string;
      retrieved_at: Date;
      last_verified_at: Date;
      expires_at: Date | null;
      source_url: string | null;
      source_provider: string;
      score: number;
    }>(sql`
      SELECT
        c.id AS chunk_id,
        d.id AS document_id,
        c.entity_id AS entity_id,
        d.title AS title,
        c.content AS content,
        d.document_type AS document_type,
        d.content_origin AS content_origin,
        d.retrieved_at AS retrieved_at,
        d.last_verified_at AS last_verified_at,
        d.expires_at AS expires_at,
        s.canonical_url AS source_url,
        s.provider AS source_provider,
        ts_rank(
          to_tsvector('simple', coalesce(d.title, '') || ' ' || coalesce(c.content, '')),
          plainto_tsquery('simple', ${input.query})
        )::float AS score
      FROM knowledge_chunks c
      INNER JOIN knowledge_documents d ON d.id = c.document_id
      INNER JOIN knowledge_sources s ON s.id = d.source_id
      WHERE c.trip_id = ${input.tripId}::uuid
        AND to_tsvector('simple', coalesce(d.title, '') || ' ' || coalesce(c.content, ''))
            @@ plainto_tsquery('simple', ${input.query})
        ${
          input.entityIds && input.entityIds.length > 0
            ? sql`AND c.entity_id IN (${sql.join(
                input.entityIds.map((id) => sql`${id}::uuid`),
                sql`, `,
              )})`
            : sql``
        }
        ${
          input.documentTypes && input.documentTypes.length > 0
            ? sql`AND d.document_type IN (${sql.join(
                input.documentTypes.map((t) => sql`${t}`),
                sql`, `,
              )})`
            : sql``
        }
      ORDER BY score DESC
      LIMIT ${limit}
    `);

    const byId = new Map<string, KnowledgeResult>();
    for (const row of ftsRows.rows) {
      byId.set(row.chunk_id, {
        chunkId: row.chunk_id,
        documentId: row.document_id,
        entityId: row.entity_id,
        title: row.title,
        content: row.content,
        documentType: row.document_type,
        sourceUrl: row.source_url,
        sourceProvider: row.source_provider,
        retrievedAt: new Date(row.retrieved_at).toISOString(),
        lastVerifiedAt: new Date(row.last_verified_at).toISOString(),
        expiresAt: row.expires_at
          ? new Date(row.expires_at).toISOString()
          : null,
        score: Number(row.score) || 0,
        contentOrigin: row.content_origin as KnowledgeResult["contentOrigin"],
      });
    }

    if (input.queryEmbedding && input.queryEmbedding.length > 0) {
      const vectorLiteral = `[${input.queryEmbedding.join(",")}]`;
      const vectorRows = await this.database.execute<{
        chunk_id: string;
        document_id: string;
        entity_id: string | null;
        title: string;
        content: string;
        document_type: string;
        content_origin: string;
        retrieved_at: Date;
        last_verified_at: Date;
        expires_at: Date | null;
        source_url: string | null;
        source_provider: string;
        score: number;
      }>(sql`
        SELECT
          c.id AS chunk_id,
          d.id AS document_id,
          c.entity_id AS entity_id,
          d.title AS title,
          c.content AS content,
          d.document_type AS document_type,
          d.content_origin AS content_origin,
          d.retrieved_at AS retrieved_at,
          d.last_verified_at AS last_verified_at,
          d.expires_at AS expires_at,
          s.canonical_url AS source_url,
          s.provider AS source_provider,
          (1 - (c.embedding <=> ${vectorLiteral}::vector))::float AS score
        FROM knowledge_chunks c
        INNER JOIN knowledge_documents d ON d.id = c.document_id
        INNER JOIN knowledge_sources s ON s.id = d.source_id
        WHERE c.trip_id = ${input.tripId}::uuid
          AND c.embedding IS NOT NULL
        ORDER BY c.embedding <=> ${vectorLiteral}::vector
        LIMIT ${limit}
      `);
      for (const row of vectorRows.rows) {
        const existing = byId.get(row.chunk_id);
        const score = Number(row.score) || 0;
        if (!existing || score > existing.score) {
          byId.set(row.chunk_id, {
            chunkId: row.chunk_id,
            documentId: row.document_id,
            entityId: row.entity_id,
            title: row.title,
            content: row.content,
            documentType: row.document_type,
            sourceUrl: row.source_url,
            sourceProvider: row.source_provider,
            retrievedAt: new Date(row.retrieved_at).toISOString(),
            lastVerifiedAt: new Date(row.last_verified_at).toISOString(),
            expiresAt: row.expires_at
              ? new Date(row.expires_at).toISOString()
              : null,
            score,
            contentOrigin:
              row.content_origin as KnowledgeResult["contentOrigin"],
          });
        }
      }
    }

    // Fallback ILIKE when FTS/vector yield nothing (short queries / mock data).
    if (byId.size === 0) {
      const like = `%${input.query.trim()}%`;
      const likeRows = await this.database
        .select({
          chunkId: knowledgeChunks.id,
          documentId: knowledgeDocuments.id,
          entityId: knowledgeChunks.entityId,
          title: knowledgeDocuments.title,
          content: knowledgeChunks.content,
          documentType: knowledgeDocuments.documentType,
          contentOrigin: knowledgeDocuments.contentOrigin,
          retrievedAt: knowledgeDocuments.retrievedAt,
          lastVerifiedAt: knowledgeDocuments.lastVerifiedAt,
          expiresAt: knowledgeDocuments.expiresAt,
          sourceUrl: knowledgeSources.canonicalUrl,
          sourceProvider: knowledgeSources.provider,
        })
        .from(knowledgeChunks)
        .innerJoin(
          knowledgeDocuments,
          eq(knowledgeChunks.documentId, knowledgeDocuments.id),
        )
        .innerJoin(
          knowledgeSources,
          eq(knowledgeDocuments.sourceId, knowledgeSources.id),
        )
        .where(
          and(
            eq(knowledgeChunks.tripId, input.tripId),
            sql`(${knowledgeChunks.content} ILIKE ${like} OR ${knowledgeDocuments.title} ILIKE ${like})`,
          ),
        )
        .limit(limit);
      for (const row of likeRows) {
        byId.set(row.chunkId, {
          chunkId: row.chunkId,
          documentId: row.documentId,
          entityId: row.entityId,
          title: row.title,
          content: row.content,
          documentType: row.documentType,
          sourceUrl: row.sourceUrl,
          sourceProvider: row.sourceProvider,
          retrievedAt: row.retrievedAt.toISOString(),
          lastVerifiedAt: row.lastVerifiedAt.toISOString(),
          expiresAt: row.expiresAt?.toISOString() ?? null,
          score: 0.2,
          contentOrigin: row.contentOrigin,
        });
      }
    }

    return [...byId.values()].sort((a, b) => b.score - a.score).slice(0, limit);
  }
}
