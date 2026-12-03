import { Inject, Injectable } from "@nestjs/common";
import { TripNotFoundError } from "./trip-not-found.error.js";
import { TRIPS_REPOSITORY, type TripsRepository } from "./trips.repository.js";

@Injectable()
export class DeleteTrip {
  constructor(
    @Inject(TRIPS_REPOSITORY) private readonly trips: TripsRepository,
  ) {}

  async execute(tripId: string): Promise<void> {
    const deleted = await this.trips.deleteById(tripId);
    if (!deleted) {
      throw new TripNotFoundError(tripId);
    }
  }
}
