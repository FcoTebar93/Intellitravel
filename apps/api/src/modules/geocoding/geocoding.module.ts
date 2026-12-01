import { Module, type DynamicModule } from "@nestjs/common";
import type { AppEnv } from "../../infrastructure/config/env.js";
import {
  MockGeocodingProvider,
  NominatimGeocodingProvider,
  type GeocodingProvider,
} from "./geocoding-provider.js";

export const GEOCODING_PROVIDER = Symbol("GEOCODING_PROVIDER");

@Module({})
export class GeocodingModule {
  static forRoot(env: AppEnv): DynamicModule {
    return {
      module: GeocodingModule,
      global: true,
      providers: [
        {
          provide: GEOCODING_PROVIDER,
          useFactory: (): GeocodingProvider =>
            env.GEOCODING_PROVIDER === "nominatim"
              ? new NominatimGeocodingProvider(
                  { userAgent: env.OSM_APP_USER_AGENT },
                  fetch,
                )
              : new MockGeocodingProvider(),
        },
      ],
      exports: [GEOCODING_PROVIDER],
    };
  }
}
