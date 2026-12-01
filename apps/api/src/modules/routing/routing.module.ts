import { Module, type DynamicModule } from "@nestjs/common";
import type { AppEnv } from "../../infrastructure/config/env.js";
import { GoogleRoutingProvider } from "./google-routing-provider.js";
import { PlanWalkingRoute } from "./application/plan-walking-route.js";
import { RoutingController } from "./presentation/routing.controller.js";
import {
  MockRoutingProvider,
  OsrmRoutingProvider,
  ValhallaRoutingProvider,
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
          useFactory: (): RoutingProvider => {
            switch (env.ROUTING_PROVIDER) {
              case "osrm":
                return new OsrmRoutingProvider(
                  { userAgent: env.OSM_APP_USER_AGENT },
                  fetch,
                );
              case "valhalla":
                return new ValhallaRoutingProvider(
                  {
                    baseUrl: env.VALHALLA_BASE_URL,
                    userAgent: env.OSM_APP_USER_AGENT,
                  },
                  fetch,
                );
              case "google":
                return new GoogleRoutingProvider(
                  { apiKey: env.GOOGLE_MAPS_API_KEY },
                  fetch,
                );
              case "mock":
                return new MockRoutingProvider();
            }
          },
        },
        PlanWalkingRoute,
      ],
      exports: [ROUTING_PROVIDER],
    };
  }
}
