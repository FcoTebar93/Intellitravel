import { Module, type DynamicModule } from "@nestjs/common";
import type { AppEnv } from "../../infrastructure/config/env.js";
import { PlanWalkingRoute } from "./application/plan-walking-route.js";
import { RoutingController } from "./presentation/routing.controller.js";
import {
  MockRoutingProvider,
  OsrmRoutingProvider,
  type RoutingProvider,
} from "./routing-provider.js";
import { ROUTING_PROVIDER } from "./routing.tokens.js";

@Module({})
export class RoutingModule {
  static forRoot(env: AppEnv): DynamicModule {
    return {
      module: RoutingModule,
      controllers: [RoutingController],
      providers: [
        {
          provide: ROUTING_PROVIDER,
          useFactory: (): RoutingProvider =>
            env.ROUTING_PROVIDER === "osrm"
              ? new OsrmRoutingProvider(
                  { userAgent: env.OSM_APP_USER_AGENT },
                  fetch,
                )
              : new MockRoutingProvider(),
        },
        PlanWalkingRoute,
      ],
      exports: [ROUTING_PROVIDER],
    };
  }
}
