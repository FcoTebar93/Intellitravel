import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Post,
} from "@nestjs/common";
import {
  listTripMessagesResponseSchema,
  postTripMessageRequestSchema,
  tripIdSchema,
  type ListTripMessagesResponse,
  type PostTripMessageResponse,
} from "@travelmind/contracts";
import { RequestValidationError } from "../../../infrastructure/http/request-validation.error.js";
import { zodDetails } from "../../trips/presentation/zod-details.js";
import { HandleTripMessage } from "../application/handle-trip-message.js";
import { ListTripMessages } from "../application/list-trip-messages.js";

@Controller("trips/:tripId/messages")
export class ConversationsController {
  constructor(
    @Inject(HandleTripMessage) private readonly handle: HandleTripMessage,
    @Inject(ListTripMessages) private readonly listMessages: ListTripMessages,
  ) {}

  @Get()
  @HttpCode(HttpStatus.OK)
  async list(
    @Param("tripId") tripId: string,
  ): Promise<ListTripMessagesResponse> {
    const id = parseTripId(tripId);
    const result = await this.listMessages.execute(id);
    return listTripMessagesResponseSchema.parse(result);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  post(
    @Param("tripId") tripId: string,
    @Body() body: unknown,
  ): Promise<PostTripMessageResponse> {
    const id = parseTripId(tripId);
    const parsed = postTripMessageRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new RequestValidationError(zodDetails(parsed.error));
    }

    return this.handle.execute(id, parsed.data);
  }
}

function parseTripId(tripId: string): string {
  const id = tripIdSchema.safeParse(tripId);
  if (!id.success) {
    throw new RequestValidationError(
      id.error.issues.map((issue) => ({
        field: "tripId",
        message: issue.message,
      })),
    );
  }
  return id.data;
}
