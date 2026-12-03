import { Module, type DynamicModule } from "@nestjs/common";
import { APP_ENV } from "../../infrastructure/config/app-env.token.js";
import type { AppEnv } from "../../infrastructure/config/env.js";
import { AppConfigController } from "./app-config.controller.js";

@Module({})
export class AppConfigModule {
  static forRoot(env: AppEnv): DynamicModule {
    return {
      module: AppConfigModule,
      controllers: [AppConfigController],
      providers: [{ provide: APP_ENV, useValue: env }],
    };
  }
}
