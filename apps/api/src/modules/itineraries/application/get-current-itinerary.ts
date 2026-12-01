import { Inject, Injectable } from "@nestjs/common";
import type { Itinerary } from "@travelmind/contracts";
import { GetTrip } from "../../trips/application/get-trip.js";
import { ItineraryNotFoundError } from "./itinerary-errors.js";
import {
  ITINERARIES_REPOSITORY,
  type ItinerariesRepository,
} from "./itineraries.repository.js";

@Injectable()
export class GetCurrentItinerary {
  constructor(
    @Inject(GetTrip) private readonly getTrip: GetTrip,
    @Inject(ITINERARIES_REPOSITORY)
    private readonly itineraries: ItinerariesRepository,
  ) {}

  async execute(tripId: string): Promise<Itinerary> {
    await this.getTrip.execute(tripId);
    const itinerary = await this.itineraries.findCurrentByTripId(tripId);
    if (!itinerary) {
      throw new ItineraryNotFoundError(tripId);
    }

    return itinerary;
  }
}
