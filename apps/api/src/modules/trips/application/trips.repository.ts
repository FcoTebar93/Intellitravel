import type { CreateTripRequest, Trip } from "@travelmind/contracts";

export interface TripsRepository {
  create(input: CreateTripRequest): Promise<Trip>;
  findById(id: string): Promise<Trip | null>;
}

export const TRIPS_REPOSITORY = Symbol("TRIPS_REPOSITORY");
