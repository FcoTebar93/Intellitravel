import { Module, type DynamicModule } from "@nestjs/common";
import { TripsModule } from "../trips/trips.module.js";
import { CONVERSATION_REPOSITORY } from "./application/conversation.repository.js";
import { HandleTripMessage } from "./application/handle-trip-message.js";
import { DrizzleConversationRepository } from "./infrastructure/drizzle-conversation.repository.js";
import { ConversationsController } from "./presentation/conversations.controller.js";

@Module({})
export class ConversationsModule {
  /**
   * `dependencies` must be the dynamic module instances registered in
   * AppModule: PlacesModule (GetPlace, SearchPlaces), AssistantModule
   * (LANGUAGE_MODEL), ItinerariesModule (GetCurrentItinerary, ModifyItinerary).
   */
  static forRoot(dependencies: DynamicModule[]): DynamicModule {
    return {
      module: ConversationsModule,
      imports: [TripsModule, ...dependencies],
      controllers: [ConversationsController],
      providers: [
        HandleTripMessage,
        {
          provide: CONVERSATION_REPOSITORY,
          useClass: DrizzleConversationRepository,
        },
      ],
    };
  }
}
