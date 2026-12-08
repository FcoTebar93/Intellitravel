import { Module, type DynamicModule } from "@nestjs/common";
import { TripsModule } from "../trips/trips.module.js";
import { CONVERSATION_REPOSITORY } from "./application/conversation.repository.js";
import {
  HandleTripMessage,
  PENDING_PROPOSAL_STORE,
} from "./application/handle-trip-message.js";
import { ListTripMessages } from "./application/list-trip-messages.js";
import { RecordMessageFeedback } from "./application/record-message-feedback.js";
import { SummarizeTripFeedback } from "./application/summarize-trip-feedback.js";
import {
  DurablePendingProposalStore,
  type PendingProposalStore,
} from "./application/agent-tools/pending-proposals.js";
import { DrizzleConversationRepository } from "./infrastructure/drizzle-conversation.repository.js";
import { DrizzlePendingProposalPersister } from "./infrastructure/drizzle-pending-proposals.js";
import { ConversationsController } from "./presentation/conversations.controller.js";
import { TripFeedbackController } from "./presentation/trip-feedback.controller.js";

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
      controllers: [ConversationsController, TripFeedbackController],
      providers: [
        HandleTripMessage,
        ListTripMessages,
        RecordMessageFeedback,
        SummarizeTripFeedback,
        {
          provide: CONVERSATION_REPOSITORY,
          useClass: DrizzleConversationRepository,
        },
        DrizzlePendingProposalPersister,
        {
          provide: PENDING_PROPOSAL_STORE,
          inject: [DrizzlePendingProposalPersister],
          useFactory: (
            persister: DrizzlePendingProposalPersister,
          ): PendingProposalStore =>
            new DurablePendingProposalStore(persister),
        },
      ],
    };
  }
}
