import { Module, type DynamicModule } from "@nestjs/common";
import type { AppEnv } from "../../infrastructure/config/env.js";
import { MapController } from "./map.controller.js";
import { APP_ENV } from "./map.tokens.js";

@Module({})
export class MapModule {
  static forRoot(env: AppEnv): DynamicModule {
    return {
      module: MapModule,
      controllers: [MapController],
      providers: [{ provide: APP_ENV, useValue: env }],
    };
  }
}
