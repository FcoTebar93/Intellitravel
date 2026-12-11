import { Inject, Injectable } from "@nestjs/common";
import type { ListTripMessagesResponse } from "@intellitravel/contracts";
import { GetTrip } from "../../trips/application/get-trip.js";
import {
  CONVERSATION_REPOSITORY,
  defaultConversationLimit,
  type ConversationRepository,
} from "./conversation.repository.js";

@Injectable()
export class ListTripMessages {
  constructor(
    @Inject(GetTrip) private readonly getTrip: GetTrip,
    @Inject(CONVERSATION_REPOSITORY)
    private readonly conversations: ConversationRepository,
  ) {}

  async execute(tripId: string): Promise<ListTripMessagesResponse> {
    await this.getTrip.execute(tripId);
    const messages = await this.conversations.listByTrip(
      tripId,
      defaultConversationLimit,
    );
    return { messages };
  }
}
