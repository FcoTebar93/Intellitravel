import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
} from "@nestjs/common";
import {
  createTripRequestSchema,
  tripIdSchema,
  type Trip,
} from "@travelmind/contracts";
import { CreateTrip } from "../application/create-trip.js";
import { GetTrip } from "../application/get-trip.js";
import { RequestValidationError } from "../../../infrastructure/http/request-validation.error.js";
import { zodDetails } from "./zod-details.js";

@Controller("trips")
export class TripsController {
  constructor(
    private readonly createTrip: CreateTrip,
    private readonly getTrip: GetTrip,
  ) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  create(@Body() body: unknown): Promise<Trip> {
    const parsed = createTripRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new RequestValidationError(zodDetails(parsed.error));
    }

    return this.createTrip.execute(parsed.data);
  }

  @Get(":tripId")
  get(@Param("tripId") tripId: string): Promise<Trip> {
    const parsed = tripIdSchema.safeParse(tripId);
    if (!parsed.success) {
      throw new RequestValidationError(
        parsed.error.issues.map((issue) => ({
          field: "tripId",
          message: issue.message,
        })),
      );
    }

    return this.getTrip.execute(parsed.data);
  }
}
