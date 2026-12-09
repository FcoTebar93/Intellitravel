import { Module, type DynamicModule } from "@nestjs/common";
import { ApplyItineraryEdit } from "./application/apply-itinerary-edit.js";
import { CompareRouteOrder } from "./application/compare-route-order.js";
import { SearchAlternatives } from "./application/search-alternatives.js";
import { GenerateItinerary } from "./application/generate-itinerary.js";
import { GetCurrentItinerary } from "./application/get-current-itinerary.js";
import { GetTripContext } from "./application/get-trip-context.js";
import { ModifyItinerary } from "./application/modify-itinerary.js";
import { ITINERARIES_REPOSITORY } from "./application/itineraries.repository.js";
import { DrizzleItinerariesRepository } from "./infrastructure/drizzle-itineraries.repository.js";
import { ItinerariesController } from "./presentation/itineraries.controller.js";

@Module({})
export class ItinerariesModule {
  /**
   * `dependencies` must be the same dynamic module instances registered in
   * AppModule (TripsModule, PlacesModule, RoutingModule, AssistantModule,
   * KnowledgeModule) so providers are shared.
   */
  static forRoot(dependencies: DynamicModule[]): DynamicModule {
    return {
      module: ItinerariesModule,
      imports: [...dependencies],
      controllers: [ItinerariesController],
      providers: [
        GenerateItinerary,
        ModifyItinerary,
        ApplyItineraryEdit,
        GetCurrentItinerary,
        GetTripContext,
        CompareRouteOrder,
        SearchAlternatives,
        {
          provide: ITINERARIES_REPOSITORY,
          useClass: DrizzleItinerariesRepository,
        },
      ],
      exports: [
        GetCurrentItinerary,
        GetTripContext,
        ModifyItinerary,
        CompareRouteOrder,
        SearchAlternatives,
        GenerateItinerary,
      ],
    };
  }
}
