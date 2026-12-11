import { Inject, Injectable } from "@nestjs/common";
import type {
  Itinerary,
  Place,
  PlaceCategory,
  Trip,
} from "@intellitravel/contracts";
import { SearchPlaces } from "../../places/application/search-places.js";
import { haversineMeters, type GeoPoint } from "../domain/geo.js";
import {
  isLikelyIndoorCategory,
  isNoisePlace,
} from "../domain/place-relevance.js";
import { rankPlacesByInterests } from "../domain/rank-places.js";

/**
 * Categories that normally happen under a roof. This is a category heuristic,
 * not data about a given place: the provider does not say whether a venue is
 * indoors. Kept in sync with `isLikelyIndoorCategory`.
 */
export const indoorCategories: readonly PlaceCategory[] = [
  "museum",
  "restaurant",
  "nightlife",
] as const satisfies readonly PlaceCategory[];

/** Categories treated as outdoors for rain / replaceable-stop heuristics (Q16). */
export const outdoorCategories: readonly PlaceCategory[] = [
  "park",
  "viewpoint",
  "temple",
];

export { isLikelyIndoorCategory };

const searchRadiusMeters = 5000;
const providerSearchLimit = 40;

export interface AlternativeCandidate {
  place: Place;
  /** Straight-line distance from the reference point (day stops or destination). */
  distanceMeters: number;
}

export class TripWithoutCoordinatesError extends Error {
  constructor() {
    super("The trip destination has no coordinates.");
    this.name = "TripWithoutCoordinatesError";
  }
}

/**
 * Candidates near the day (or the destination) in the requested categories,
 * excluding what the itinerary already visits, ranked like the planner does.
 * Reuses `SearchPlaces`, so results enter the place catalog.
 */
@Injectable()
export class SearchAlternatives {
  constructor(
    @Inject(SearchPlaces) private readonly searchPlaces: SearchPlaces,
  ) {}

  async execute(input: {
    trip: Trip;
    itinerary: Itinerary | null;
    categories: readonly PlaceCategory[];
    dayNumber?: number;
    limit: number;
  }): Promise<AlternativeCandidate[]> {
    const { trip, itinerary } = input;
    if (trip.destinationLat === null || trip.destinationLon === null) {
      throw new TripWithoutCoordinatesError();
    }

    const scoped = (itinerary?.days ?? []).filter(
      (day) =>
        input.dayNumber === undefined || day.dayNumber === input.dayNumber,
    );
    const center = centroid(
      scoped.flatMap((day) => day.stops.map((stop) => stop.place)),
    ) ?? {
      latitude: trip.destinationLat,
      longitude: trip.destinationLon,
    };

    const used = new Set<string>();
    const usedNames = new Set<string>();
    for (const day of itinerary?.days ?? []) {
      for (const stop of day.stops) {
        used.add(stop.placeId);
        usedNames.add(normalizeName(stop.place.name));
      }
    }

    const found = await this.searchPlaces.execute({
      lat: center.latitude,
      lon: center.longitude,
      radiusMeters: searchRadiusMeters,
      categories: [...input.categories],
      limit: providerSearchLimit,
    });

    const candidates = found.places.filter(
      (place) =>
        input.categories.includes(place.category) &&
        !used.has(place.id) &&
        !usedNames.has(normalizeName(place.name)) &&
        !isNoisePlace(place),
    );

    return rankPlacesByInterests(uniqueById(candidates), {
      interests: trip.interests,
      categories: input.categories,
      center,
      useProviderOrder: true,
    })
      .slice(0, input.limit)
      .map(({ place }) => ({
        place,
        distanceMeters: Math.round(haversineMeters(center, place)),
      }));
  }
}

function centroid(points: readonly GeoPoint[]): GeoPoint | null {
  if (points.length === 0) {
    return null;
  }
  const sum = points.reduce(
    (total, point) => ({
      latitude: total.latitude + point.latitude,
      longitude: total.longitude + point.longitude,
    }),
    { latitude: 0, longitude: 0 },
  );
  return {
    latitude: sum.latitude / points.length,
    longitude: sum.longitude / points.length,
  };
}

function uniqueById(places: readonly Place[]): Place[] {
  const seen = new Set<string>();
  return places.filter((place) => {
    if (seen.has(place.id)) {
      return false;
    }
    seen.add(place.id);
    return true;
  });
}

function normalizeName(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}
