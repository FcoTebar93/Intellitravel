import type { CreateTripRequest, Trip } from "@travelmind/contracts";

export type NewTrip = CreateTripRequest & {
  destinationName: string | null;
  destinationLat: number | null;
  destinationLon: number | null;
};

export interface TripsRepository {
  create(input: NewTrip): Promise<Trip>;
  findById(id: string): Promise<Trip | null>;
  rememberDestination(
    id: string,
    destination: {
      destinationName: string;
      destinationLat: number;
      destinationLon: number;
    },
  ): Promise<Trip | null>;
}

export const TRIPS_REPOSITORY = Symbol("TRIPS_REPOSITORY");
