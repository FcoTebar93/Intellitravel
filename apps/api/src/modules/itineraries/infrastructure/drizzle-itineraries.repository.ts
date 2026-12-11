import { Inject, Injectable } from "@nestjs/common";
import {
  itinerarySchema,
  routeGeometrySchema,
  modeGeometriesSchema,
  type Itinerary,
  type ItineraryDay,
  type ItineraryStop,
  type ModeGeometries,
  type RouteSegment,
} from "@intellitravel/contracts";
import { desc, eq, inArray, max, sql } from "drizzle-orm";
import { DRIZZLE } from "../../../infrastructure/database/database.module.js";
import type { Database } from "../../../infrastructure/database/database.js";
import {
  itineraries,
  itineraryDays,
  itineraryRevisions,
  itineraryStops,
  places,
  routeSegments,
} from "../../../infrastructure/database/schema.js";
import type {
  ItinerariesRepository,
  NewItineraryRevision,
} from "../application/itineraries.repository.js";

type Reader = Pick<Database, "select">;
type ItineraryRow = typeof itineraries.$inferSelect;
type RevisionRow = typeof itineraryRevisions.$inferSelect;

@Injectable()
export class DrizzleItinerariesRepository implements ItinerariesRepository {
  constructor(@Inject(DRIZZLE) private readonly database: Database) {}

  saveRevision(input: NewItineraryRevision): Promise<Itinerary> {
    return this.database.transaction(async (tx) => {
      if (input.places.length > 0) {
        await tx
          .insert(places)
          .values(
            input.places.map((place) => ({
              id: place.id,
              provider: place.provider,
              providerPlaceId: place.providerPlaceId,
              name: place.name,
              category: place.category,
              latitude: place.latitude,
              longitude: place.longitude,
              sourceUrl: place.sourceUrl,
              attribution: place.attribution,
              lastFetchedAt: new Date(place.lastFetchedAt),
              tags: place.tags,
            })),
          )
          .onConflictDoUpdate({
            target: [places.provider, places.providerPlaceId],
            set: {
              name: sqlExcluded("name"),
              category: sqlExcluded("category"),
              latitude: sqlExcluded("lat"),
              longitude: sqlExcluded("lon"),
              sourceUrl: sqlExcluded("source_url"),
              attribution: sqlExcluded("attribution"),
              lastFetchedAt: sqlExcluded("last_fetched_at"),
              tags: sqlExcluded("tags"),
            },
          });
      }

      await tx
        .insert(itineraries)
        .values({ tripId: input.tripId, status: "ready" })
        .onConflictDoNothing({ target: itineraries.tripId });
      // Row lock serialises concurrent generations so revision numbers stay unique.
      const lockedRows = await tx
        .select()
        .from(itineraries)
        .where(eq(itineraries.tripId, input.tripId))
        .for("update");
      const itinerary = lockedRows[0];
      if (!itinerary) {
        throw new Error("Itinerary row was not created");
      }

      const latest = await tx
        .select({ value: max(itineraryRevisions.revisionNumber) })
        .from(itineraryRevisions)
        .where(eq(itineraryRevisions.itineraryId, itinerary.id));
      const revisionNumber = (latest[0]?.value ?? 0) + 1;

      const revisionRows = await tx
        .insert(itineraryRevisions)
        .values({
          itineraryId: itinerary.id,
          revisionNumber,
          planningSummary: input.planningSummary,
          createdBy: input.createdBy,
          warnings: input.warnings,
        })
        .returning();
      const revision = revisionRows[0];
      if (!revision) {
        throw new Error("Insert did not return a revision");
      }

      await tx.insert(itineraryDays).values(
        input.days.map((day) => ({
          id: day.id,
          revisionId: revision.id,
          dayNumber: day.dayNumber,
          title: day.title,
          notes: day.notes,
        })),
      );

      const stopValues = input.days.flatMap((day) =>
        day.stops.map((stop) => ({
          id: stop.id,
          dayId: day.id,
          placeId: stop.placeId,
          position: stop.position,
          estimatedVisitMinutes: stop.estimatedVisitMinutes,
          reason: stop.reason,
          openingStatus: stop.openingStatus,
          name: stop.place.name,
          category: stop.place.category,
          latitude: stop.place.latitude,
          longitude: stop.place.longitude,
          provider: stop.place.provider,
          providerPlaceId: stop.place.providerPlaceId,
          address: stop.place.address,
          sourceUrl: stop.place.sourceUrl,
        })),
      );
      if (stopValues.length > 0) {
        await tx.insert(itineraryStops).values(stopValues);
      }

      const segmentValues = input.days.flatMap((day) =>
        day.segments.map((segment) => ({
          id: segment.id,
          dayId: day.id,
          fromStopId: segment.fromStopId,
          toStopId: segment.toStopId,
          estimates: segment.estimates,
          transitSummary: segment.transitSummary,
          geometry: segment.geometries,
          provider: segment.provider,
          calculatedAt: new Date(segment.calculatedAt),
          isEstimate: segment.isEstimate,
        })),
      );
      if (segmentValues.length > 0) {
        await tx.insert(routeSegments).values(segmentValues);
      }

      const touched = await tx
        .update(itineraries)
        .set({ status: "ready", updatedAt: new Date() })
        .where(eq(itineraries.id, itinerary.id))
        .returning();

      return loadRevision(tx, touched[0] ?? itinerary, revision);
    });
  }

  async findCurrentByTripId(tripId: string): Promise<Itinerary | null> {
    const itineraryRows = await this.database
      .select()
      .from(itineraries)
      .where(eq(itineraries.tripId, tripId))
      .limit(1);
    const itinerary = itineraryRows[0];
    if (!itinerary) {
      return null;
    }

    const revisionRows = await this.database
      .select()
      .from(itineraryRevisions)
      .where(eq(itineraryRevisions.itineraryId, itinerary.id))
      .orderBy(desc(itineraryRevisions.revisionNumber))
      .limit(1);
    const revision = revisionRows[0];
    return revision ? loadRevision(this.database, itinerary, revision) : null;
  }
}

/** Column names are compile-time literals from this file, never user input. */
function sqlExcluded(column: string) {
  return sql.raw(`excluded."${column}"`);
}

const emptyGeometries: ModeGeometries = {
  walking: null,
  cycling: null,
  driving: null,
  transit: null,
};

/** Accepts ModeGeometries or a legacy single LineString in the jsonb column. */
function normalizeStoredGeometries(stored: unknown): {
  geometries: ModeGeometries;
  geometry: RouteSegment["geometry"];
} {
  const geometriesParsed = modeGeometriesSchema.safeParse(stored);
  if (geometriesParsed.success) {
    return {
      geometries: geometriesParsed.data,
      geometry: geometriesParsed.data.walking,
    };
  }

  const legacy = routeGeometrySchema.safeParse(stored);
  if (legacy.success) {
    return {
      geometries: { ...emptyGeometries, walking: legacy.data },
      geometry: legacy.data,
    };
  }

  return {
    geometries: emptyGeometries,
    geometry: null,
  };
}

async function loadRevision(
  reader: Reader,
  itinerary: ItineraryRow,
  revision: RevisionRow,
): Promise<Itinerary> {
  const dayRows = await reader
    .select()
    .from(itineraryDays)
    .where(eq(itineraryDays.revisionId, revision.id))
    .orderBy(itineraryDays.dayNumber);
  const dayIds = dayRows.map((day) => day.id);

  const stopRows =
    dayIds.length > 0
      ? await reader
          .select()
          .from(itineraryStops)
          .where(inArray(itineraryStops.dayId, dayIds))
          .orderBy(itineraryStops.position)
      : [];
  const segmentRows =
    dayIds.length > 0
      ? await reader
          .select()
          .from(routeSegments)
          .where(inArray(routeSegments.dayId, dayIds))
      : [];

  const positionByStopId = new Map(
    stopRows.map((stop) => [stop.id, stop.position]),
  );

  const days: ItineraryDay[] = dayRows.map((day) => ({
    id: day.id,
    dayNumber: day.dayNumber,
    title: day.title,
    notes: day.notes,
    stops: stopRows
      .filter((stop) => stop.dayId === day.id)
      .map((stop): ItineraryStop => ({
        id: stop.id,
        placeId: stop.placeId,
        position: stop.position,
        estimatedVisitMinutes: stop.estimatedVisitMinutes,
        reason: stop.reason,
        openingStatus: stop.openingStatus,
        place: {
          id: stop.placeId,
          provider: stop.provider,
          providerPlaceId: stop.providerPlaceId,
          name: stop.name,
          category: stop.category,
          latitude: stop.latitude,
          longitude: stop.longitude,
          address: stop.address ?? null,
          sourceUrl: stop.sourceUrl,
        },
      })),
    segments: segmentRows
      .filter((segment) => segment.dayId === day.id)
      .sort(
        (left, right) =>
          (positionByStopId.get(left.toStopId) ?? 0) -
          (positionByStopId.get(right.toStopId) ?? 0),
      )
      .map((segment): RouteSegment => ({
        id: segment.id,
        fromStopId: segment.fromStopId,
        toStopId: segment.toStopId,
        // Segments saved before transit support have no transit estimate.
        estimates: {
          ...segment.estimates,
          transit: segment.estimates.transit ?? {
            distanceMeters: null,
            durationSeconds: null,
            available: false,
          },
        },
        transitSummary: segment.transitSummary,
        ...normalizeStoredGeometries(segment.geometry),
        provider: segment.provider,
        calculatedAt: segment.calculatedAt.toISOString(),
        isEstimate: segment.isEstimate,
      })),
  }));

  return itinerarySchema.parse({
    id: itinerary.id,
    tripId: itinerary.tripId,
    status: itinerary.status,
    revisionNumber: revision.revisionNumber,
    planningSummary: revision.planningSummary,
    createdBy: revision.createdBy,
    days,
    warnings: revision.warnings,
    createdAt: itinerary.createdAt.toISOString(),
    updatedAt: itinerary.updatedAt.toISOString(),
  });
}
