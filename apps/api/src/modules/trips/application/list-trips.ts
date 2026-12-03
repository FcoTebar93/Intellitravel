import { Inject, Injectable } from "@nestjs/common";
import type { ListTripsResponse } from "@travelmind/contracts";
import { TRIPS_REPOSITORY, type TripsRepository } from "./trips.repository.js";

@Injectable()
export class ListTrips {
  constructor(
    @Inject(TRIPS_REPOSITORY) private readonly trips: TripsRepository,
  ) {}

  execute(): Promise<ListTripsResponse> {
    return this.trips.listRecent().then((trips) => ({ trips }));
  }
}
