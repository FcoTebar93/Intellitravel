import { Inject, Injectable } from "@nestjs/common";
import type { CreateTripRequest, Trip } from "@travelmind/contracts";
import {
  TRIPS_REPOSITORY,
  type TripsRepository,
} from "./trips.repository.js";

@Injectable()
export class CreateTrip {
  constructor(
    @Inject(TRIPS_REPOSITORY) private readonly trips: TripsRepository,
  ) {}

  execute(input: CreateTripRequest): Promise<Trip> {
    return this.trips.create(input);
  }
}
