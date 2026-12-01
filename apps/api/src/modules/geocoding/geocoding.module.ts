import { Module, type DynamicModule } from "@nestjs/common";
import type { AppEnv } from "../../infrastructure/config/env.js";
import { GoogleGeocodingProvider } from "./google-geocoding-provider.js";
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
          useFactory: (): GeocodingProvider => {
            switch (env.GEOCODING_PROVIDER) {
              case "nominatim":
                return new NominatimGeocodingProvider(
                  { userAgent: env.OSM_APP_USER_AGENT },
                  fetch,
                );
              case "google":
                return new GoogleGeocodingProvider(
                  { apiKey: env.GOOGLE_MAPS_API_KEY },
                  fetch,
                );
              case "mock":
                return new MockGeocodingProvider();
            }
          },
        },
      ],
      exports: [GEOCODING_PROVIDER],
    };
  }
}
