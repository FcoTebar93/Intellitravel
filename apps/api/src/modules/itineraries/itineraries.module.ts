import { Module, type DynamicModule } from "@nestjs/common";
import { TripsModule } from "../trips/trips.module.js";
import { ApplyItineraryEdit } from "./application/apply-itinerary-edit.js";
import { GenerateItinerary } from "./application/generate-itinerary.js";
import { GetCurrentItinerary } from "./application/get-current-itinerary.js";
import { ModifyItinerary } from "./application/modify-itinerary.js";
import { ITINERARIES_REPOSITORY } from "./application/itineraries.repository.js";
import { DrizzleItinerariesRepository } from "./infrastructure/drizzle-itineraries.repository.js";
import { ItinerariesController } from "./presentation/itineraries.controller.js";

@Module({})
export class ItinerariesModule {
  /**
   * `dependencies` must be the same dynamic module instances registered in
   * AppModule (PlacesModule, RoutingModule, AssistantModule) so providers are
   * shared. AssistantModule supplies the LANGUAGE_MODEL token.
   */
  static forRoot(dependencies: DynamicModule[]): DynamicModule {
    return {
      module: ItinerariesModule,
      imports: [TripsModule, ...dependencies],
      controllers: [ItinerariesController],
      providers: [
        GenerateItinerary,
        ModifyItinerary,
        ApplyItineraryEdit,
        GetCurrentItinerary,
        {
          provide: ITINERARIES_REPOSITORY,
          useClass: DrizzleItinerariesRepository,
        },
      ],
      exports: [GetCurrentItinerary, ModifyItinerary],
    };
  }
}
