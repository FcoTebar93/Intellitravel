import { Module, type DynamicModule } from "@nestjs/common";
import type { AppEnv } from "./infrastructure/config/env.js";
import { DatabaseModule } from "./infrastructure/database/database.module.js";
import { AssistantModule } from "./modules/assistant/assistant.module.js";
import { GeocodingModule } from "./modules/geocoding/geocoding.module.js";
import { HealthModule } from "./modules/health/health.module.js";
import { MapModule } from "./modules/map/map.module.js";
import { PlacesModule } from "./modules/places/places.module.js";
import { RoutingModule } from "./modules/routing/routing.module.js";
import { TripsModule } from "./modules/trips/trips.module.js";

@Module({})
export class AppModule {
  static forRoot(env: AppEnv): DynamicModule {
    return {
      module: AppModule,
      imports: [
        DatabaseModule.forRoot(env.DATABASE_URL),
        GeocodingModule.forRoot(env),
        PlacesModule.forRoot(env),
        RoutingModule.forRoot(env),
        MapModule.forRoot(env),
        HealthModule,
        TripsModule,
        AssistantModule.forRoot(env),
      ],
    };
  }
}
