import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Inject,
  Post,
} from "@nestjs/common";
import {
  walkingRouteRequestSchema,
  type WalkingRouteResponse,
} from "@intellitravel/contracts";
import { RequestValidationError } from "../../../infrastructure/http/request-validation.error.js";
import { zodDetails } from "../../trips/presentation/zod-details.js";
import { PlanWalkingRoute } from "../application/plan-walking-route.js";

@Controller("routes")
export class RoutingController {
  constructor(
    @Inject(PlanWalkingRoute)
    private readonly planWalkingRoute: PlanWalkingRoute,
  ) {}

  @Post("walking")
  @HttpCode(HttpStatus.OK)
  walking(@Body() body: unknown): Promise<WalkingRouteResponse> {
    const parsed = walkingRouteRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new RequestValidationError(zodDetails(parsed.error));
    }

    return this.planWalkingRoute.execute(parsed.data);
  }
}
