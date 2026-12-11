import { Body, Controller, HttpCode, HttpStatus, Post } from "@nestjs/common";
import {
  assistantTurnRequestSchema,
  type AssistantTurnResponse,
} from "@intellitravel/contracts";
import { RequestValidationError } from "../../infrastructure/http/request-validation.error.js";
import { zodDetails } from "../trips/presentation/zod-details.js";
import { ReplyToTraveler } from "./reply-to-traveler.js";

@Controller("assistant")
export class AssistantController {
  constructor(private readonly replies: ReplyToTraveler) {}

  @Post("messages")
  @HttpCode(HttpStatus.OK)
  reply(@Body() body: unknown): Promise<AssistantTurnResponse> {
    const parsed = assistantTurnRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new RequestValidationError(zodDetails(parsed.error));
    }

    return this.replies.reply(parsed.data);
  }
}
