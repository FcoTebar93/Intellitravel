import { Controller, Get, HttpCode, HttpStatus, Inject } from "@nestjs/common";
import { mapConfigSchema, type MapConfig } from "@travelmind/contracts";
import type { AppEnv } from "../../infrastructure/config/env.js";
import { APP_ENV } from "./map.tokens.js";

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
