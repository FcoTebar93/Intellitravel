import type { Itinerary, ItineraryDay, Place } from "@intellitravel/contracts";

export interface NewItineraryRevision {
  tripId: string;
  planningSummary: string;
  createdBy: Itinerary["createdBy"];
  warnings: string[];
  /** Places referenced by the stops; stored so stops keep a valid FK. */
  places: Place[];
  days: ItineraryDay[];
}

export interface ItinerariesRepository {
  /**
   * Appends a new revision (revision_number = previous + 1) to the trip's
   * itinerary, creating the itinerary on first use. Never mutates earlier
   * revisions.
   */
  saveRevision(input: NewItineraryRevision): Promise<Itinerary>;
  findCurrentByTripId(tripId: string): Promise<Itinerary | null>;
}

export const ITINERARIES_REPOSITORY = Symbol("ITINERARIES_REPOSITORY");
