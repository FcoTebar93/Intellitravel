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
  editItineraryRequestSchema,
  editItineraryResponseSchema,
  generateItineraryRequestSchema,
  tripIdSchema,
  type EditItineraryResponse,
  type Itinerary,
} from "@intellitravel/contracts";
import { RequestValidationError } from "../../../infrastructure/http/request-validation.error.js";
import { zodDetails } from "../../trips/presentation/zod-details.js";
import { ApplyItineraryEdit } from "../application/apply-itinerary-edit.js";
import { GenerateItinerary } from "../application/generate-itinerary.js";
import { GetCurrentItinerary } from "../application/get-current-itinerary.js";

@Controller("trips/:tripId/itineraries")
export class ItinerariesController {
  constructor(
    @Inject(GenerateItinerary)
    private readonly generateItinerary: GenerateItinerary,
    @Inject(GetCurrentItinerary)
    private readonly getCurrentItinerary: GetCurrentItinerary,
    @Inject(ApplyItineraryEdit)
    private readonly applyItineraryEdit: ApplyItineraryEdit,
  ) {}

  @Post("generate")
  @HttpCode(HttpStatus.CREATED)
  generate(
    @Param("tripId") tripId: string,
    @Body() body: unknown,
  ): Promise<Itinerary> {
    const id = parseTripId(tripId);
    const parsed = generateItineraryRequestSchema.safeParse(body ?? {});
    if (!parsed.success) {
      throw new RequestValidationError(zodDetails(parsed.error));
    }

    return this.generateItinerary.execute(id, parsed.data);
  }

  @Post("current/edit")
  @HttpCode(HttpStatus.OK)
  async edit(
    @Param("tripId") tripId: string,
    @Body() body: unknown,
  ): Promise<EditItineraryResponse> {
    const id = parseTripId(tripId);
    const parsed = editItineraryRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new RequestValidationError(zodDetails(parsed.error));
    }

    const result = await this.applyItineraryEdit.execute(id, parsed.data);
    return editItineraryResponseSchema.parse(result);
  }

  @Get("current")
  @HttpCode(HttpStatus.OK)
  current(@Param("tripId") tripId: string): Promise<Itinerary> {
    return this.getCurrentItinerary.execute(parseTripId(tripId));
  }
}

function parseTripId(tripId: string): string {
  const parsed = tripIdSchema.safeParse(tripId);
  if (!parsed.success) {
    throw new RequestValidationError(
      parsed.error.issues.map((issue) => ({
        field: "tripId",
        message: issue.message,
      })),
    );
  }

  return parsed.data;
}
