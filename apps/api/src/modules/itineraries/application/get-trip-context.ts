import { Inject, Injectable } from "@nestjs/common";
import type { Itinerary, Trip } from "@intellitravel/contracts";
import { GetTrip } from "../../trips/application/get-trip.js";
import { GetCurrentItinerary } from "./get-current-itinerary.js";
import { ItineraryNotFoundError } from "./itinerary-errors.js";
import {
  projectTripContext,
  type TripContext,
  type TripContextOptions,
} from "./trip-context.js";

/**
 * Compact, selective view of a trip and its current itinerary
 * (`summary | day | stops | segments | interests`). Reuses `GetTrip` and
 * `GetCurrentItinerary`; it adds no HTTP endpoint and no persistence.
 */
@Injectable()
export class GetTripContext {
  constructor(
    @Inject(GetTrip) private readonly getTrip: GetTrip,
    @Inject(GetCurrentItinerary)
    private readonly getCurrentItinerary: GetCurrentItinerary,
  ) {}

  /** Loads the trip (404 when unknown) and projects the requested fields. */
  async execute(
    tripId: string,
    options: TripContextOptions = {},
  ): Promise<TripContext> {
    const trip = await this.getTrip.execute(tripId);
    let itinerary: Itinerary | null = null;
    try {
      itinerary = await this.getCurrentItinerary.execute(tripId);
    } catch (error) {
      if (!(error instanceof ItineraryNotFoundError)) {
        throw error;
      }
    }
    return this.project(trip, itinerary, options);
  }

  /** Pure projection for callers that already hold the trip and itinerary. */
  project(
    trip: Trip,
    itinerary: Itinerary | null,
    options: TripContextOptions = {},
  ): TripContext {
    return projectTripContext(trip, itinerary, options);
  }
}
