import { Module, type DynamicModule } from "@nestjs/common";
import { APP_ENV } from "../../infrastructure/config/app-env.token.js";
import type { AppEnv } from "../../infrastructure/config/env.js";
import { MapController } from "./map.controller.js";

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
