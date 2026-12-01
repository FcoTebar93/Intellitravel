import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Post,
} from "@nestjs/common";
import {
  postTripMessageRequestSchema,
  tripIdSchema,
  type PostTripMessageResponse,
} from "@travelmind/contracts";
import { RequestValidationError } from "../../../infrastructure/http/request-validation.error.js";
import { zodDetails } from "../../trips/presentation/zod-details.js";
import { HandleTripMessage } from "../application/handle-trip-message.js";

@Controller("trips/:tripId/messages")
export class ConversationsController {
  constructor(
    @Inject(HandleTripMessage) private readonly handle: HandleTripMessage,
  ) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  post(
    @Param("tripId") tripId: string,
    @Body() body: unknown,
  ): Promise<PostTripMessageResponse> {
    const id = tripIdSchema.safeParse(tripId);
    if (!id.success) {
      throw new RequestValidationError(
        id.error.issues.map((issue) => ({
          field: "tripId",
          message: issue.message,
        })),
      );
    }

    const parsed = postTripMessageRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new RequestValidationError(zodDetails(parsed.error));
    }

    return this.handle.execute(id.data, parsed.data);
  }
}
