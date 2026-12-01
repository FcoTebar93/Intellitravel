import { Module, type DynamicModule } from "@nestjs/common";
import type { AppEnv } from "./infrastructure/config/env.js";
import { DatabaseModule } from "./infrastructure/database/database.module.js";
import { AssistantModule } from "./modules/assistant/assistant.module.js";
import { HealthModule } from "./modules/health/health.module.js";
import { TripsModule } from "./modules/trips/trips.module.js";

@Module({})
export class AppModule {
  static forRoot(env: AppEnv): DynamicModule {
    return {
      module: AppModule,
      imports: [
        DatabaseModule.forRoot(env.DATABASE_URL),
        HealthModule,
        TripsModule,
        AssistantModule.forRoot(env),
      ],
    };
  }
}
