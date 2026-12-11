import type { CreateTripRequest, Trip } from "@intellitravel/contracts";

export type NewTrip = CreateTripRequest & {
  destinationName: string | null;
  destinationLat: number | null;
  destinationLon: number | null;
};

export interface TripsRepository {
  create(input: NewTrip): Promise<Trip>;
  findById(id: string): Promise<Trip | null>;
  /** Newest first, capped for the local workspace list. */
  listRecent(limit?: number): Promise<Trip[]>;
  /** Hard delete; related itineraries/messages cascade in Postgres. */
  deleteById(id: string): Promise<boolean>;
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
