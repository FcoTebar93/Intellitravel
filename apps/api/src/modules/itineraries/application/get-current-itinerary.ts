import { Inject, Injectable } from "@nestjs/common";
import type { Itinerary } from "@intellitravel/contracts";
import { GetTrip } from "../../trips/application/get-trip.js";
import { rememberItineraryPlaces } from "../../places/application/remember-itinerary-places.js";
import { PlaceCatalog } from "../../places/place-catalog.js";
import { PLACE_CATALOG } from "../../places/places.tokens.js";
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
    @Inject(PLACE_CATALOG) private readonly catalog: PlaceCatalog,
  ) {}

  async execute(tripId: string): Promise<Itinerary> {
    await this.getTrip.execute(tripId);
    const itinerary = await this.itineraries.findCurrentByTripId(tripId);
    if (!itinerary) {
      throw new ItineraryNotFoundError(tripId);
    }

    rememberItineraryPlaces(this.catalog, itinerary);
    return itinerary;
  }
}
