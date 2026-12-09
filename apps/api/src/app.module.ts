import { Module, type DynamicModule } from "@nestjs/common";
import type { AppEnv } from "./infrastructure/config/env.js";
import { DatabaseModule } from "./infrastructure/database/database.module.js";
import { AppConfigModule } from "./modules/app-config/app-config.module.js";
import { AssistantModule } from "./modules/assistant/assistant.module.js";
import { ConversationsModule } from "./modules/conversations/conversations.module.js";
import { GeocodingModule } from "./modules/geocoding/geocoding.module.js";
import { HealthModule } from "./modules/health/health.module.js";
import { ItinerariesModule } from "./modules/itineraries/itineraries.module.js";
import { KnowledgeModule } from "./modules/knowledge/knowledge.module.js";
import { MapModule } from "./modules/map/map.module.js";
import { PlacesModule } from "./modules/places/places.module.js";
import { RoutingModule } from "./modules/routing/routing.module.js";
import { TripsModule } from "./modules/trips/trips.module.js";

@Module({})
export class AppModule {
  static forRoot(env: AppEnv): DynamicModule {
    const places = PlacesModule.forRoot(env);
    const routing = RoutingModule.forRoot(env);
    const assistant = AssistantModule.forRoot(env);
    const knowledge = KnowledgeModule.forRoot(env, [places]);
    const trips = TripsModule.forRoot([knowledge]);
    const itineraries = ItinerariesModule.forRoot([
      trips,
      places,
      routing,
      assistant,
      knowledge,
    ]);

    return {
      module: AppModule,
      imports: [
        DatabaseModule.forRoot(env.DATABASE_URL),
        GeocodingModule.forRoot(env),
        places,
        routing,
        MapModule.forRoot(env),
        AppConfigModule.forRoot(env),
        HealthModule,
        trips,
        assistant,
        knowledge,
        itineraries,
        ConversationsModule.forRoot([
          trips,
          places,
          assistant,
          itineraries,
          knowledge,
        ]),
      ],
    };
  }
}
