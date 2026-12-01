import { Inject, Injectable } from "@nestjs/common";
import type { CreateTripRequest, Trip } from "@travelmind/contracts";
import {
  GeocodingRequestError,
  type GeocodingProvider,
} from "../../geocoding/geocoding-provider.js";
import { GEOCODING_PROVIDER } from "../../geocoding/geocoding.module.js";
import { TRIPS_REPOSITORY, type TripsRepository } from "./trips.repository.js";

@Injectable()
export class CreateTrip {
  constructor(
    @Inject(TRIPS_REPOSITORY) private readonly trips: TripsRepository,
    @Inject(GEOCODING_PROVIDER)
    private readonly geocoding: GeocodingProvider,
  ) {}

  async execute(input: CreateTripRequest): Promise<Trip> {
    const resolved = await this.resolveDestination(input.destinationQuery);
    return this.trips.create({
      ...input,
      destinationName: resolved?.name ?? null,
      destinationLat: resolved?.lat ?? null,
      destinationLon: resolved?.lon ?? null,
    });
  }

  private async resolveDestination(query: string): Promise<{
    name: string;
    lat: number;
    lon: number;
  } | null> {
    try {
      return await this.geocoding.geocode(query);
    } catch (error) {
      const reason =
        error instanceof GeocodingRequestError ? error.reason : "unavailable";
      console.error(`Geocoding failed: ${reason}`);
      return null;
    }
  }
}
