import { Inject, Injectable } from "@nestjs/common";
import {
  applyUserMessage,
  emptyDraft,
  replyAboutTrip,
  type AssistantTurnRequest,
  type AssistantTurnResponse,
  type LlmProviderName,
  type TripDraft,
} from "@intellitravel/contracts";
import {
  LanguageModelRequestError,
  type LanguageModel,
} from "./language-model.js";

export const LANGUAGE_MODEL = Symbol("LANGUAGE_MODEL");

@Injectable()
export class ReplyToTraveler {
  constructor(@Inject(LANGUAGE_MODEL) private readonly model: LanguageModel) {}

  async reply(input: AssistantTurnRequest): Promise<AssistantTurnResponse> {
    if (
      input.trip &&
      input.draft.destinationQuery === null &&
      input.draft.durationDays === null &&
      input.draft.interests === null
    ) {
      const about = replyAboutTrip(input.trip, input.text);
      if (about === "reset") {
        return {
          reply:
            "Dime la ciudad o la dirección y los días. Puedo guardar el viaje. No invento lugares ni rutas.",
          draft: emptyDraft,
          createTrip: null,
          reset: true,
          provider: this.model.provider,
          modelUsed: false,
        };
      }

      return this.phrase(about, input.text, input.draft, null, false);
    }

    const turn = applyUserMessage(input.draft, input.text);
    return this.phrase(turn.reply, input.text, turn.draft, turn.request, false);
  }

  private async phrase(
    facts: string,
    travelerText: string,
    draft: TripDraft,
    createTrip: AssistantTurnResponse["createTrip"],
    reset: boolean,
  ): Promise<AssistantTurnResponse> {
    if (this.model.provider === "mock") {
      return this.response(facts, draft, createTrip, reset, "mock", false);
    }

    try {
      const reply = await this.model.generateReply(facts, travelerText);
      return this.response(
        reply,
        draft,
        createTrip,
        reset,
        this.model.provider,
        true,
      );
    } catch (error) {
      const reason =
        error instanceof LanguageModelRequestError
          ? error.reason
          : "unavailable";
      console.error(`Language model reply failed: ${reason}`);
      return this.response(
        `${facts} El modelo de lenguaje no ha respondido.`,
        draft,
        createTrip,
        reset,
        this.model.provider,
        false,
      );
    }
  }

  private response(
    reply: string,
    draft: TripDraft,
    createTrip: AssistantTurnResponse["createTrip"],
    reset: boolean,
    provider: LlmProviderName,
    modelUsed: boolean,
  ): AssistantTurnResponse {
    return { reply, draft, createTrip, reset, provider, modelUsed };
  }
}
