import { Inject, Injectable } from "@nestjs/common";
import type { TripFeedbackSummary } from "@intellitravel/contracts";
import { GetTrip } from "../../trips/application/get-trip.js";
import {
  CONVERSATION_REPOSITORY,
  type ConversationRepository,
} from "./conversation.repository.js";

@Injectable()
export class SummarizeTripFeedback {
  constructor(
    @Inject(GetTrip) private readonly getTrip: GetTrip,
    @Inject(CONVERSATION_REPOSITORY)
    private readonly conversations: ConversationRepository,
  ) {}

  async execute(tripId: string): Promise<TripFeedbackSummary> {
    await this.getTrip.execute(tripId);
    return this.conversations.summarizeFeedback(tripId);
  }
}
