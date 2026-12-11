import { Inject, Injectable } from "@nestjs/common";
import type {
  WalkingRouteRequest,
  WalkingRouteResponse,
} from "@intellitravel/contracts";
import {
  RoutingRequestError,
  type RoutingProvider,
} from "../routing-provider.js";
import { ROUTING_PROVIDER } from "../routing.tokens.js";

@Injectable()
export class PlanWalkingRoute {
  constructor(
    @Inject(ROUTING_PROVIDER) private readonly routing: RoutingProvider,
  ) {}

  async execute(input: WalkingRouteRequest): Promise<WalkingRouteResponse> {
    try {
      return await this.routing.routeWalking(input);
    } catch (error) {
      if (error instanceof RoutingRequestError) {
        throw error;
      }
      throw new RoutingRequestError("unavailable");
    }
  }
}
