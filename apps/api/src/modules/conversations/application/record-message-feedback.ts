import { Inject, Injectable } from "@nestjs/common";
import type {
  MessageFeedbackRating,
  PostMessageFeedbackResponse,
} from "@intellitravel/contracts";
import { GetTrip } from "../../trips/application/get-trip.js";
import { ConversationMessageNotFoundError } from "./conversation-message-not-found.error.js";
import {
  CONVERSATION_REPOSITORY,
  type ConversationRepository,
} from "./conversation.repository.js";
import { MessageFeedbackNotAllowedError } from "./message-feedback-not-allowed.error.js";

@Injectable()
export class RecordMessageFeedback {
  constructor(
    @Inject(GetTrip) private readonly getTrip: GetTrip,
    @Inject(CONVERSATION_REPOSITORY)
    private readonly conversations: ConversationRepository,
  ) {}

  async execute(
    tripId: string,
    messageId: string,
    rating: MessageFeedbackRating,
  ): Promise<PostMessageFeedbackResponse> {
    await this.getTrip.execute(tripId);
    const existing = await this.conversations.findByIdForTrip(
      tripId,
      messageId,
    );
    if (!existing) {
      throw new ConversationMessageNotFoundError(messageId);
    }
    if (existing.role !== "assistant") {
      throw new MessageFeedbackNotAllowedError(messageId);
    }

    const updated = await this.conversations.updateMetadata(tripId, messageId, {
      ...existing.metadata,
      feedback: rating,
    });
    if (!updated) {
      throw new ConversationMessageNotFoundError(messageId);
    }

    return { message: updated };
  }
}
