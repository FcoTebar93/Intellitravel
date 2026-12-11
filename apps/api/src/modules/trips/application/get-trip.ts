import { Inject, Injectable } from "@nestjs/common";
import type { Trip } from "@intellitravel/contracts";
import {
  GeocodingRequestError,
  type GeocodingProvider,
} from "../../geocoding/geocoding-provider.js";
import { GEOCODING_PROVIDER } from "../../geocoding/geocoding.module.js";
import { TripNotFoundError } from "./trip-not-found.error.js";
import { TRIPS_REPOSITORY, type TripsRepository } from "./trips.repository.js";

@Injectable()
export class GetTrip {
  constructor(
    @Inject(TRIPS_REPOSITORY) private readonly trips: TripsRepository,
    @Inject(GEOCODING_PROVIDER)
    private readonly geocoding: GeocodingProvider,
  ) {}

  async execute(tripId: string): Promise<Trip> {
    const trip = await this.trips.findById(tripId);
    if (!trip) {
      throw new TripNotFoundError(tripId);
    }

    if (trip.destinationLat !== null && trip.destinationLon !== null) {
      return trip;
    }

    return (await this.backfillDestination(trip)) ?? trip;
  }

  private async backfillDestination(trip: Trip): Promise<Trip | null> {
    try {
      const hit = await this.geocoding.geocode(trip.destinationQuery);
      if (!hit) {
        return trip;
      }

      return await this.trips.rememberDestination(trip.id, {
        destinationName: hit.name,
        destinationLat: hit.lat,
        destinationLon: hit.lon,
      });
    } catch (error) {
      const reason =
        error instanceof GeocodingRequestError ? error.reason : "unavailable";
      console.error(`Geocoding failed: ${reason}`);
      return trip;
    }
  }
}
