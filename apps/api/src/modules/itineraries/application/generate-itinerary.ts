import { Inject, Injectable, Logger } from "@nestjs/common";
import {
  categoriesFromInterests,
  itinerarySchema,
  type GenerateItineraryRequest,
  type Itinerary,
  type ItineraryDay,
  type ItineraryProposal,
  type ItineraryStop,
  type ModeEstimate,
  type Place,
  type PlaceCategory,
  type RouteResponse,
  type RouteSegment,
  type TravelMode,
  type Trip,
} from "@travelmind/contracts";
import { randomUUID } from "node:crypto";
import {
  GeminiRequestError,
  type LanguageModel,
} from "../../assistant/language-model.js";
import { LANGUAGE_MODEL } from "../../assistant/reply-to-traveler.js";
import { SearchPlaces } from "../../places/application/search-places.js";
import type { RoutingProvider } from "../../routing/routing-provider.js";
import { ROUTING_PROVIDER } from "../../routing/routing.tokens.js";
import { GetTrip } from "../../trips/application/get-trip.js";
import {
  estimateWalkingSeconds,
  evaluateDayBudget,
  trimStopsToBudget,
} from "../domain/day-budget.js";
import type { GeoPoint } from "../domain/geo.js";
import {
  distributeAcrossDays,
  orderStopsNearestNeighbor,
} from "../domain/order-stops.js";
import {
  DAY_BUDGET_MINUTES,
  MAX_STOPS_PER_DAY,
  stopsPerDayForPace,
  visitMinutesFor,
} from "../domain/pace.js";
import {
  rankPlacesByInterests,
  type RankedPlace,
} from "../domain/rank-places.js";
import { ItineraryValidationFailedError } from "./itinerary-errors.js";
import {
  ITINERARIES_REPOSITORY,
  type ItinerariesRepository,
} from "./itineraries.repository.js";

const searchRadiusMeters = 2500;
const searchLimit = 40;
const maxSearchCategories = 6;
const fallbackCategories: PlaceCategory[] = [
  "museum",
  "park",
  "temple",
  "restaurant",
  "viewpoint",
];
const travelModes: readonly TravelMode[] = [
  "walking",
  "cycling",
  "driving",
  "transit",
];
const maxWarnings = 20;

interface Candidate extends GeoPoint {
  place: Place;
  visitMinutes: number;
  reason: string;
}

interface PlannedStop extends GeoPoint {
  place: Place;
  reason: string;
}

interface StopPlan {
  /** One entry per trip day; index 0 is day 1. */
  days: PlannedStop[][];
  /** Model-written summary, or null when the deterministic path was used. */
  summary: string | null;
}

const fallbackWarning =
  "Assistant proposal was incomplete; used ranked candidates.";

@Injectable()
export class GenerateItinerary {
  constructor(
    @Inject(GetTrip) private readonly getTrip: GetTrip,
    @Inject(SearchPlaces) private readonly searchPlaces: SearchPlaces,
    @Inject(ROUTING_PROVIDER) private readonly routing: RoutingProvider,
    @Inject(ITINERARIES_REPOSITORY)
    private readonly itineraries: ItinerariesRepository,
    @Inject(LANGUAGE_MODEL) private readonly model: LanguageModel,
  ) {}

  async execute(
    tripId: string,
    request: GenerateItineraryRequest,
  ): Promise<Itinerary> {
    const trip = await this.getTrip.execute(tripId);
    const center = centerOf(trip);

    const categories = searchCategories(trip.interests);
    const found = await this.searchPlaces.execute({
      lat: center.latitude,
      lon: center.longitude,
      radiusMeters: searchRadiusMeters,
      categories,
      limit: searchLimit,
    });
    const candidates = uniqueById(found.places);
    if (candidates.length === 0) {
      throw new ItineraryValidationFailedError(
        "No candidate places were found near the destination.",
        [{ field: "destination", message: "No places matched the interests." }],
      );
    }

    const ranked = rankPlacesByInterests(candidates, {
      interests: trip.interests,
      categories,
      extraTerms: [trip.freeTextPreferences, request.additionalInstructions],
      center,
    });
    const perDay = stopsPerDayForPace(trip.pace);

    const warnings: string[] = [
      "Opening hours were not verified for these places.",
    ];
    const plan = await this.selectStops({
      trip,
      request,
      ranked,
      perDay,
      center,
      warnings,
    });
    const unavailableModes = new Map<TravelMode, number>();
    const days: ItineraryDay[] = [];

    for (const [index, plannedDay] of plan.days.entries()) {
      const dayNumber = index + 1;
      const dayCandidates: Candidate[] = orderStopsNearestNeighbor(
        plannedDay,
        center,
      ).map((entry) => ({
        place: entry.place,
        latitude: entry.latitude,
        longitude: entry.longitude,
        visitMinutes: visitMinutesFor(entry.place.category, trip.pace),
        reason: entry.reason,
      }));

      const { kept, dropped } = trimStopsToBudget(dayCandidates);
      if (dropped.length > 0) {
        warnings.push(
          `Day ${dayNumber} was shortened by ${dropped.length} stop(s) to fit an ${DAY_BUDGET_MINUTES / 60}-hour budget.`,
        );
      }
      if (kept.length === 0) {
        warnings.push(
          `Day ${dayNumber} has no stops: not enough candidate places were found.`,
        );
      }

      days.push(
        await this.buildDay(dayNumber, kept, warnings, unavailableModes),
      );
    }

    for (const [mode, count] of unavailableModes) {
      warnings.push(
        `${mode} estimates were unavailable for ${count} segment(s).`,
      );
    }

    const usedPlaces = days.flatMap((day) =>
      day.stops.map((stop) => stop.place.id),
    );
    const placesById = new Map(candidates.map((place) => [place.id, place]));
    const places = [...new Set(usedPlaces)].flatMap((id) => {
      const place = placesById.get(id);
      return place ? [place] : [];
    });
    const stopCount = usedPlaces.length;

    const saved = await this.itineraries.saveRevision({
      tripId: trip.id,
      planningSummary:
        plan.summary ?? summarize(trip, stopCount, this.routing.provider),
      createdBy: "assistant",
      warnings: warnings.slice(0, maxWarnings).map(clampWarning),
      places,
      days,
    });

    return itinerarySchema.parse(saved);
  }

  /**
   * Asks the language model to pick stops among the candidates. Anything the
   * model returns is untrusted: unknown ids, duplicates, out-of-range days and
   * surplus stops are dropped. With no valid stop, or if the model fails, the
   * deterministic ranking decides instead.
   */
  private async selectStops(input: {
    trip: Trip;
    request: GenerateItineraryRequest;
    ranked: readonly RankedPlace[];
    perDay: number;
    center: GeoPoint;
    warnings: string[];
  }): Promise<StopPlan> {
    const { trip, request, ranked, perDay, center, warnings } = input;
    const byId = new Map(ranked.map((entry) => [entry.place.id, entry]));

    let proposal: ItineraryProposal | null = null;
    try {
      proposal = await this.model.proposeItinerary({
        destination: trip.destinationName ?? trip.destinationQuery,
        durationDays: trip.durationDays,
        pace: trip.pace,
        maxStopsPerDay: perDay,
        interests: trip.interests,
        freeTextPreferences: trip.freeTextPreferences,
        additionalInstructions: request.additionalInstructions,
        candidates: ranked.map((entry) => ({
          id: entry.place.id,
          name: entry.place.name,
          category: entry.place.category,
          latitude: entry.place.latitude,
          longitude: entry.place.longitude,
        })),
      });
    } catch (error) {
      const reason =
        error instanceof GeminiRequestError ? error.reason : "unavailable";
      Logger.warn(
        `Itinerary proposal failed: ${reason}`,
        GenerateItinerary.name,
      );
    }

    if (proposal) {
      const validated = validateProposal(
        proposal,
        byId,
        trip.durationDays,
        perDay,
      );
      if (validated.stopCount > 0) {
        if (validated.discarded > 0) {
          warnings.push(
            `${validated.discarded} proposed stop(s) were ignored because they were unknown, repeated or over the daily limit.`,
          );
        }
        return {
          days: validated.days,
          summary: truncate(proposal.planningSummary.trim(), 500),
        };
      }
    }

    warnings.push(fallbackWarning);
    return { days: rankedPlan(ranked, trip, perDay, center), summary: null };
  }

  private async buildDay(
    dayNumber: number,
    candidates: readonly Candidate[],
    warnings: string[],
    unavailableModes: Map<TravelMode, number>,
  ): Promise<ItineraryDay> {
    const stops: ItineraryStop[] = candidates.map((candidate, index) => ({
      id: randomUUID(),
      placeId: candidate.place.id,
      position: index + 1,
      estimatedVisitMinutes: candidate.visitMinutes,
      reason: candidate.reason,
      openingStatus: "unknown",
      place: {
        id: candidate.place.id,
        provider: candidate.place.provider,
        providerPlaceId: candidate.place.providerPlaceId,
        name: candidate.place.name,
        category: candidate.place.category,
        latitude: candidate.place.latitude,
        longitude: candidate.place.longitude,
        sourceUrl: candidate.place.sourceUrl,
      },
    }));

    const segments: RouteSegment[] = [];
    const walkingSeconds: number[] = [];
    for (let index = 1; index < stops.length; index += 1) {
      const from = stops[index - 1];
      const to = stops[index];
      if (!from || !to) {
        continue;
      }
      const segment = await this.buildSegment(from, to, unavailableModes);
      segments.push(segment);
      walkingSeconds.push(
        segment.estimates.walking.durationSeconds ??
          estimateWalkingSeconds(from.place, to.place),
      );
    }

    const budget = evaluateDayBudget(
      stops.map((stop) => stop.estimatedVisitMinutes),
      walkingSeconds,
    );
    if (!budget.withinBudget) {
      warnings.push(
        `Day ${dayNumber} is estimated at ${formatMinutes(budget.totalMinutes)}, above the ${DAY_BUDGET_MINUTES / 60}-hour budget.`,
      );
    }

    return {
      id: randomUUID(),
      dayNumber,
      title: `Day ${dayNumber}`,
      notes:
        stops.length === 0
          ? "No stops could be planned for this day."
          : `Estimated ${formatMinutes(budget.totalMinutes)} including visits and walking.`,
      stops: stops.slice(0, MAX_STOPS_PER_DAY),
      segments,
    };
  }

  private async buildSegment(
    from: ItineraryStop,
    to: ItineraryStop,
    unavailableModes: Map<TravelMode, number>,
  ): Promise<RouteSegment> {
    const waypoints = [from.place, to.place].map((place) => ({
      latitude: place.latitude,
      longitude: place.longitude,
    }));
    const responses = await Promise.all(
      travelModes.map((mode) => this.tryRoute(mode, waypoints)),
    );

    const estimates: Record<TravelMode, ModeEstimate> = {
      walking: unavailable(),
      cycling: unavailable(),
      driving: unavailable(),
      transit: unavailable(),
    };
    travelModes.forEach((mode, index) => {
      const estimate = toEstimate(responses[index] ?? null);
      estimates[mode] = estimate;
      if (!estimate.available) {
        unavailableModes.set(mode, (unavailableModes.get(mode) ?? 0) + 1);
      }
    });

    const available = responses.filter(
      (response): response is RouteResponse => response !== null,
    );
    return {
      id: randomUUID(),
      fromStopId: from.id,
      toStopId: to.id,
      estimates,
      transitSummary: transitSummaryOf(responses, estimates.transit),
      geometry: responses[0]?.geometry ?? null,
      provider: this.routing.provider,
      calculatedAt: new Date().toISOString(),
      isEstimate: available.every((response) => response.isEstimate),
    };
  }

  private async tryRoute(
    mode: TravelMode,
    waypoints: Array<{ latitude: number; longitude: number }>,
  ): Promise<RouteResponse | null> {
    try {
      return await this.routing.route({
        mode,
        waypoints,
        includeGeometry: mode === "walking",
      });
    } catch {
      // A failing mode is reported as unavailable; it never aborts the plan.
      return null;
    }
  }
}

function centerOf(trip: Trip): GeoPoint {
  if (trip.destinationLat === null || trip.destinationLon === null) {
    throw new ItineraryValidationFailedError(
      "The trip destination has no coordinates, so places cannot be searched.",
      [
        {
          field: "destination",
          message: "Destination coordinates are required to plan an itinerary.",
        },
      ],
    );
  }

  return { latitude: trip.destinationLat, longitude: trip.destinationLon };
}

function searchCategories(interests: readonly string[]): PlaceCategory[] {
  const derived = categoriesFromInterests([...interests]);
  const chosen = derived.length > 0 ? derived : fallbackCategories;
  return chosen.slice(0, maxSearchCategories);
}

function uniqueById(places: readonly Place[]): Place[] {
  const seen = new Set<string>();
  const unique: Place[] = [];
  for (const place of places) {
    if (!seen.has(place.id)) {
      seen.add(place.id);
      unique.push(place);
    }
  }
  return unique;
}

function validateProposal(
  proposal: ItineraryProposal,
  byId: ReadonlyMap<string, RankedPlace>,
  durationDays: number,
  perDay: number,
): { days: PlannedStop[][]; stopCount: number; discarded: number } {
  const days: PlannedStop[][] = Array.from({ length: durationDays }, () => []);
  const used = new Set<string>();
  let stopCount = 0;

  for (const stop of proposal.stops) {
    const entry = byId.get(stop.placeId);
    const day = days[stop.dayNumber - 1];
    if (!entry || !day || used.has(stop.placeId) || day.length >= perDay) {
      continue;
    }

    used.add(stop.placeId);
    stopCount += 1;
    day.push({
      place: entry.place,
      latitude: entry.place.latitude,
      longitude: entry.place.longitude,
      reason: stop.reason.trim() || reasonFor(entry),
    });
  }

  return {
    days,
    stopCount,
    discarded: proposal.stops.length - stopCount,
  };
}

/** Deterministic path: top-ranked places, ordered by proximity, split by day. */
function rankedPlan(
  ranked: readonly RankedPlace[],
  trip: Trip,
  perDay: number,
  center: GeoPoint,
): PlannedStop[][] {
  const selected = ranked.slice(0, trip.durationDays * perDay);
  const ordered = orderStopsNearestNeighbor(
    selected.map((entry) => ({
      place: entry.place,
      latitude: entry.place.latitude,
      longitude: entry.place.longitude,
      reason: reasonFor(entry),
    })),
    center,
  );
  return distributeAcrossDays(ordered, trip.durationDays);
}

function reasonFor(entry: {
  place: Place;
  matchedInterest: string | null;
}): string {
  if (entry.matchedInterest) {
    return truncate(
      `Matches your interest in "${entry.matchedInterest}".`,
      300,
    );
  }

  return defaultReason(entry.place);
}

function defaultReason(place: Place): string {
  return `Nearby ${place.category} that complements the plan.`;
}

function toEstimate(response: RouteResponse | null): ModeEstimate {
  if (
    !response ||
    response.distanceMeters === null ||
    response.durationSeconds === null
  ) {
    return unavailable();
  }

  return {
    distanceMeters: response.distanceMeters,
    durationSeconds: response.durationSeconds,
    available: true,
  };
}

function transitSummaryOf(
  responses: ReadonlyArray<RouteResponse | null>,
  transit: ModeEstimate,
): string | null {
  if (!transit.available) {
    return null;
  }

  const index = travelModes.indexOf("transit");
  return responses[index]?.transitSummary ?? null;
}

function unavailable(): ModeEstimate {
  return { distanceMeters: null, durationSeconds: null, available: false };
}

function summarize(
  trip: Trip,
  stopCount: number,
  provider: RoutingProvider["provider"],
): string {
  const where = trip.destinationName ?? trip.destinationQuery;
  return truncate(
    `${stopCount} stop(s) over ${trip.durationDays} day(s) around ${where}, ${trip.pace} pace. Distances and durations are ${provider} estimates.`,
    500,
  );
}

function formatMinutes(total: number): string {
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  return hours > 0 ? `${hours}h ${minutes}min` : `${minutes}min`;
}

function clampWarning(warning: string): string {
  return truncate(warning, 300);
}

function truncate(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}
