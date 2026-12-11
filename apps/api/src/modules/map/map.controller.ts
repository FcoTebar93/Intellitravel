import { Controller, Get, HttpCode, HttpStatus, Inject } from "@nestjs/common";
import { mapConfigSchema, type MapConfig } from "@intellitravel/contracts";
import { APP_ENV } from "../../infrastructure/config/app-env.token.js";
import type { AppEnv } from "../../infrastructure/config/env.js";
import { buildMapConfig } from "./build-map-styles.js";

const MAP_ATTRIBUTION =
  "© OpenStreetMap contributors. Tiles according to the configured style provider.";

@Controller("map")
export class MapController {
  constructor(@Inject(APP_ENV) private readonly env: AppEnv) {}

  @Get("config")
  @HttpCode(HttpStatus.OK)
  config(): MapConfig {
    const googleKey =
      this.env.GOOGLE_MAPS_API_KEY.trim().length > 0
        ? this.env.GOOGLE_MAPS_API_KEY.trim()
        : null;
    return mapConfigSchema.parse(
      buildMapConfig(this.env.mapStyleUrl, MAP_ATTRIBUTION, googleKey),
    );
  }
}
