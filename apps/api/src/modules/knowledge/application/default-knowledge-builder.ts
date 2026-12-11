import { Inject, Injectable } from "@nestjs/common";
import { and, desc, eq } from "drizzle-orm";
import { DRIZZLE } from "../../../infrastructure/database/database.module.js";
import type { Database } from "../../../infrastructure/database/database.js";
import {
  itineraries,
  itineraryDays,
  itineraryRevisions,
  itineraryStops,
  trips,
} from "../../../infrastructure/database/schema.js";
import type { WikipediaProvider } from "../../places/wikipedia-provider.js";
import { WIKIPEDIA_PROVIDER } from "../../places/places.tokens.js";
import type { KnowledgeBuilder } from "../domain/knowledge-builder.js";
import type {
  ItineraryChange,
  KnowledgeBuildResult,
  KnowledgeLimits,
} from "../domain/types.js";
import type { WebSearchProvider } from "../domain/web-search-provider.js";
import { KNOWLEDGE_LIMITS, WEB_SEARCH_PROVIDER } from "../knowledge.tokens.js";
import {
  DrizzleKnowledgeRepository,
  type KnowledgeDocumentType,
} from "../infrastructure/drizzle-knowledge.repository.js";

@Injectable()
export class DefaultKnowledgeBuilder implements KnowledgeBuilder {
  constructor(
    @Inject(DrizzleKnowledgeRepository)
    private readonly knowledge: DrizzleKnowledgeRepository,
    @Inject(DRIZZLE) private readonly database: Database,
    @Inject(WIKIPEDIA_PROVIDER) private readonly wikipedia: WikipediaProvider,
    @Inject(WEB_SEARCH_PROVIDER) private readonly webSearch: WebSearchProvider,
    @Inject(KNOWLEDGE_LIMITS) private readonly limits: KnowledgeLimits,
  ) {}

  async buildTripKnowledge(tripId: string): Promise<KnowledgeBuildResult> {
    const buildId = await this.knowledge.createBuild({
      tripId,
      buildType: "destination",
    });
    await this.knowledge.ensureJob({
      buildId,
      tripId,
      jobType: "destination_research",
      idempotencyKey: `${tripId}:destination:${buildId}`,
    });
    await this.knowledge.updateBuildStatus(buildId, "pending");
    return {
      buildId,
      tripId,
      status: "pending",
      errors: [],
    };
  }

  async updateTripKnowledge(
    tripId: string,
    changes: ItineraryChange[],
  ): Promise<KnowledgeBuildResult> {
    const buildId = await this.knowledge.createBuild({
      tripId,
      buildType: "incremental",
    });
    for (const change of changes) {
      if (change.kind === "removed") {
        await this.knowledge.ensureJob({
          buildId,
          tripId,
          jobType: "unlink_place",
          targetPlaceId: change.placeId,
          idempotencyKey: `${tripId}:unlink:${change.placeId}:${buildId}`,
        });
        continue;
      }
      await this.knowledge.ensureJob({
        buildId,
        tripId,
        jobType: "place_research",
        targetPlaceId: change.placeId,
        idempotencyKey: `${tripId}:place:${change.placeId}:${change.kind}`,
      });
    }
    await this.knowledge.updateBuildStatus(buildId, "pending");
    return { buildId, tripId, status: "pending", errors: [] };
  }

  async rebuildEntityKnowledge(
    tripId: string,
    entityId: string,
  ): Promise<KnowledgeBuildResult> {
    const buildId = await this.knowledge.createBuild({
      tripId,
      buildType: "entity_rebuild",
    });
    await this.knowledge.ensureJob({
      buildId,
      tripId,
      jobType: "place_research",
      targetEntityId: entityId,
      idempotencyKey: `${tripId}:entity:${entityId}:rebuild`,
    });
    return { buildId, tripId, status: "pending", errors: [] };
  }

  async runDestinationJob(tripId: string): Promise<void> {
    const tripRows = await this.database
      .select()
      .from(trips)
      .where(eq(trips.id, tripId))
      .limit(1);
    const trip = tripRows[0];
    if (!trip) {
      throw new Error("Trip not found");
    }
    const name = trip.destinationName ?? trip.destinationQuery;
    const entityId = await this.knowledge.upsertDestinationEntity({
      tripId,
      name,
      latitude: trip.destinationLat,
      longitude: trip.destinationLon,
    });

    const wiki = await this.wikipedia.resolveAndFetch({
      name,
      localityHint: name,
    });
    if (wiki) {
      await this.knowledge.persistDocument({
        tripId,
        entityId,
        documentType: "destination_overview",
        title: `Resumen de ${name}`,
        content: wiki.extract,
        source: {
          provider: this.wikipedia.provider,
          sourceType: "wikipedia",
          url: wiki.canonicalUrl,
          title: name,
          reliability: 0.8,
        },
      });
      if (wiki.sections) {
        for (const section of wiki.sections.slice(0, 3)) {
          await this.knowledge.persistDocument({
            tripId,
            entityId,
            documentType: guessDocumentType(section.title),
            title: `${name}: ${section.title}`,
            content: section.extract,
            source: {
              provider: this.wikipedia.provider,
              sourceType: "wikipedia",
              url: wiki.canonicalUrl,
              title: section.title,
              reliability: 0.75,
            },
          });
        }
      }
    }

    let searches = 0;
    for (const interest of trip.interests.slice(0, 4)) {
      if (searches >= this.limits.maxSearchesPerBuild) {
        break;
      }
      const topic = `${interest} ${name}`;
      const wikiTopic = await this.wikipedia.resolveAndFetch({
        name: interest,
        localityHint: name,
      });
      if (wikiTopic) {
        await this.knowledge.persistDocument({
          tripId,
          entityId,
          documentType: "topic_research",
          title: `${interest} en ${name}`,
          content: wikiTopic.extract,
          source: {
            provider: this.wikipedia.provider,
            sourceType: "wikipedia",
            url: wikiTopic.canonicalUrl,
            title: interest,
            reliability: 0.7,
          },
        });
      }

      const web = await this.webSearch.search(topic, { maxResults: 2 });
      searches += 1;
      for (const hit of web.slice(0, this.limits.maxPagesPerEntity)) {
        if (hit.snippet.trim().length < 20) {
          continue;
        }
        await this.knowledge.persistDocument({
          tripId,
          entityId,
          documentType: "topic_research",
          title: hit.title,
          content: hit.snippet,
          source: {
            provider: hit.provider,
            sourceType: "web_search",
            url: hit.url,
            title: hit.title,
            reliability: 0.45,
          },
        });
      }
    }
  }

  async runPlaceJob(tripId: string, placeId: string): Promise<void> {
    const stop = await this.findLatestStop(tripId, placeId);
    if (!stop) {
      throw new Error("Place not found on trip itinerary");
    }
    const entityId = await this.knowledge.upsertPlaceEntity({
      tripId,
      placeId,
      name: stop.name,
      category: stop.category,
      latitude: stop.latitude,
      longitude: stop.longitude,
      address: stop.address,
    });

    const locality = await this.destinationName(tripId);
    const wiki = await this.wikipedia.resolveAndFetch({
      name: stop.name,
      localityHint: locality,
    });
    if (wiki) {
      await this.knowledge.persistDocument({
        tripId,
        entityId,
        documentType: documentTypeForCategory(stop.category),
        title: stop.name,
        content: wiki.extract,
        source: {
          provider: this.wikipedia.provider,
          sourceType: "wikipedia",
          url: wiki.canonicalUrl,
          title: stop.name,
          reliability: 0.8,
        },
      });
    }

    if (this.limits.maxSearchesPerBuild > 0) {
      const web = await this.webSearch.search(
        `${stop.name} ${locality ?? ""}`.trim(),
        { maxResults: 2 },
      );
      for (const hit of web.slice(0, this.limits.maxPagesPerEntity)) {
        if (hit.snippet.trim().length < 20) {
          continue;
        }
        await this.knowledge.persistDocument({
          tripId,
          entityId,
          documentType: "practical_information",
          title: hit.title,
          content: hit.snippet,
          source: {
            provider: hit.provider,
            sourceType: "web_search",
            url: hit.url,
            title: hit.title,
            reliability: 0.4,
          },
        });
      }
    }
  }

  async runUnlinkJob(tripId: string, placeId: string): Promise<void> {
    await this.knowledge.unlinkPlaceFromTrip(tripId, placeId);
  }

  private async destinationName(tripId: string): Promise<string | null> {
    const rows = await this.database
      .select({
        destinationName: trips.destinationName,
        destinationQuery: trips.destinationQuery,
      })
      .from(trips)
      .where(eq(trips.id, tripId))
      .limit(1);
    const trip = rows[0];
    return trip?.destinationName ?? trip?.destinationQuery ?? null;
  }

  private async findLatestStop(
    tripId: string,
    placeId: string,
  ): Promise<{
    name: string;
    category: string;
    latitude: number;
    longitude: number;
    address: string | null;
  } | null> {
    const rows = await this.database
      .select({
        name: itineraryStops.name,
        category: itineraryStops.category,
        latitude: itineraryStops.latitude,
        longitude: itineraryStops.longitude,
        address: itineraryStops.address,
        revisionNumber: itineraryRevisions.revisionNumber,
      })
      .from(itineraryStops)
      .innerJoin(itineraryDays, eq(itineraryStops.dayId, itineraryDays.id))
      .innerJoin(
        itineraryRevisions,
        eq(itineraryDays.revisionId, itineraryRevisions.id),
      )
      .innerJoin(
        itineraries,
        eq(itineraryRevisions.itineraryId, itineraries.id),
      )
      .where(
        and(
          eq(itineraries.tripId, tripId),
          eq(itineraryStops.placeId, placeId),
        ),
      )
      .orderBy(desc(itineraryRevisions.revisionNumber))
      .limit(1);
    const row = rows[0];
    if (!row) {
      return null;
    }
    return {
      name: row.name,
      category: row.category,
      latitude: row.latitude,
      longitude: row.longitude,
      address: row.address,
    };
  }
}

function documentTypeForCategory(category: string): KnowledgeDocumentType {
  switch (category) {
    case "restaurant":
      return "restaurant_information";
    case "museum":
      return "museum_information";
    default:
      return "practical_information";
  }
}

function guessDocumentType(title: string): KnowledgeDocumentType {
  if (/hist|historia|history/i.test(title)) {
    return "historical_context";
  }
  if (/cultura|culture|religi/i.test(title)) {
    return "cultural_information";
  }
  return "destination_overview";
}
