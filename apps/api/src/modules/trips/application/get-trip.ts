import { Inject, Injectable } from "@nestjs/common";
import type { Trip } from "@travelmind/contracts";
import { TripNotFoundError } from "./trip-not-found.error.js";
import {
  TRIPS_REPOSITORY,
  type TripsRepository,
} from "./trips.repository.js";

@Injectable()
export class GetTrip {
  constructor(
    @Inject(TRIPS_REPOSITORY) private readonly trips: TripsRepository,
  ) {}

  async execute(tripId: string): Promise<Trip> {
    const trip = await this.trips.findById(tripId);
    if (!trip) {
      throw new TripNotFoundError(tripId);
    }

    return trip;
  }
}
