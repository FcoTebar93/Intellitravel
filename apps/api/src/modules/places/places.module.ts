import { Module, type DynamicModule } from "@nestjs/common";
import type { AppEnv } from "../../infrastructure/config/env.js";
import { GetPlace } from "./application/get-place.js";
import { SearchPlaces } from "./application/search-places.js";
import { PlaceCatalog } from "./place-catalog.js";
import { mockPlaces } from "./fixtures.js";
import {
  MockPlacesProvider,
  OverpassPlacesProvider,
  type PlacesProvider,
} from "./places-provider.js";
import { PLACE_CATALOG, PLACES_PROVIDER } from "./places.tokens.js";
import { PlacesController } from "./presentation/places.controller.js";

@Module({})
export class PlacesModule {
  static forRoot(env: AppEnv): DynamicModule {
    return {
      module: PlacesModule,
      controllers: [PlacesController],
      providers: [
        {
          provide: PLACE_CATALOG,
          useFactory: (): PlaceCatalog => {
            const catalog = new PlaceCatalog();
            catalog.remember(mockPlaces);
            return catalog;
          },
        },
        {
          provide: PLACES_PROVIDER,
          useFactory: (): PlacesProvider =>
            env.PLACES_PROVIDER === "overpass"
              ? new OverpassPlacesProvider(
                  {
                    userAgent: env.OSM_APP_USER_AGENT,
                    endpoints: env.overpassEndpoints,
                  },
                  fetch,
                )
              : new MockPlacesProvider(),
        },
        SearchPlaces,
        GetPlace,
      ],
      exports: [SearchPlaces, GetPlace],
    };
  }
}
