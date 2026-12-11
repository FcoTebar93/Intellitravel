import { Controller, Get, HttpCode, HttpStatus, Inject } from "@nestjs/common";
import {
  DEMO_TRIP_ID,
  appConfigSchema,
  type AppConfig,
} from "@intellitravel/contracts";
import { APP_ENV } from "../../infrastructure/config/app-env.token.js";
import type { AppEnv } from "../../infrastructure/config/env.js";

@Controller("app")
export class AppConfigController {
  constructor(@Inject(APP_ENV) private readonly env: AppEnv) {}

  @Get("config")
  @HttpCode(HttpStatus.OK)
  config(): AppConfig {
    return appConfigSchema.parse({
      demoReadOnly: this.env.DEMO_READ_ONLY,
      demoTripId: DEMO_TRIP_ID,
    });
  }
}
