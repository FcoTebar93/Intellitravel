import { Module, type DynamicModule } from "@nestjs/common";
import { CreateTrip } from "./application/create-trip.js";
import { DeleteTrip } from "./application/delete-trip.js";
import { GetTrip } from "./application/get-trip.js";
import { ListTrips } from "./application/list-trips.js";
import { TRIPS_REPOSITORY } from "./application/trips.repository.js";
import { DrizzleTripsRepository } from "./infrastructure/drizzle-trips.repository.js";
import { TripsController } from "./presentation/trips.controller.js";

@Module({})
export class TripsModule {
  /** Pass KnowledgeModule so CreateTrip can enqueue TripCreated. */
  static forRoot(dependencies: DynamicModule[] = []): DynamicModule {
    return {
      module: TripsModule,
      imports: [...dependencies],
      controllers: [TripsController],
      providers: [
        CreateTrip,
        GetTrip,
        ListTrips,
        DeleteTrip,
        { provide: TRIPS_REPOSITORY, useClass: DrizzleTripsRepository },
      ],
      exports: [GetTrip],
    };
  }
}
