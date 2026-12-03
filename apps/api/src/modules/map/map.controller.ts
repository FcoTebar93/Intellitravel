import { Controller, Get, HttpCode, HttpStatus, Inject } from "@nestjs/common";
import { mapConfigSchema, type MapConfig } from "@travelmind/contracts";
import { APP_ENV } from "../../infrastructure/config/app-env.token.js";
import type { AppEnv } from "../../infrastructure/config/env.js";

@Controller("map")
export class MapController {
  constructor(@Inject(APP_ENV) private readonly env: AppEnv) {}

  @Get("config")
  @HttpCode(HttpStatus.OK)
  config(): MapConfig {
    return mapConfigSchema.parse({
      styleUrl: this.env.mapStyleUrl,
      attribution:
        "© OpenStreetMap contributors. Tiles according to the configured style provider.",
    });
  }
}
