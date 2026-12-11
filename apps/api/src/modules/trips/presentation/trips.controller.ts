import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
} from "@nestjs/common";
import {
  createTripRequestSchema,
  listTripsResponseSchema,
  tripIdSchema,
  type ListTripsResponse,
  type Trip,
} from "@intellitravel/contracts";
import { CreateTrip } from "../application/create-trip.js";
import { DeleteTrip } from "../application/delete-trip.js";
import { GetTrip } from "../application/get-trip.js";
import { ListTrips } from "../application/list-trips.js";
import { RequestValidationError } from "../../../infrastructure/http/request-validation.error.js";
import { zodDetails } from "./zod-details.js";

@Controller("trips")
export class TripsController {
  constructor(
    private readonly createTrip: CreateTrip,
    private readonly getTrip: GetTrip,
    private readonly listTrips: ListTrips,
    private readonly deleteTrip: DeleteTrip,
  ) {}

  @Get()
  @HttpCode(HttpStatus.OK)
  async list(): Promise<ListTripsResponse> {
    const result = await this.listTrips.execute();
    return listTripsResponseSchema.parse(result);
  }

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
    return this.getTrip.execute(parseTripId(tripId));
  }

  @Delete(":tripId")
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@Param("tripId") tripId: string): Promise<void> {
    await this.deleteTrip.execute(parseTripId(tripId));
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
