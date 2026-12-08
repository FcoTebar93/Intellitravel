import { Module, type DynamicModule } from "@nestjs/common";
import type { AppEnv } from "../../infrastructure/config/env.js";
import { GetPlace } from "./application/get-place.js";
import { GetPlaceDetails } from "./application/get-place-details.js";
import { SearchPlaces } from "./application/search-places.js";
import { PlaceCatalog } from "./place-catalog.js";
import { mockPlaces } from "./fixtures.js";
import { GooglePlacesProvider } from "./google-places-provider.js";
import {
  MockPlacesProvider,
  OverpassPlacesProvider,
  type PlacesProvider,
} from "./places-provider.js";
import {
  OFFICIAL_SITE_PROVIDER,
  PLACE_CATALOG,
  PLACE_WEBSITE_PROVIDER,
  PLACES_PROVIDER,
  WIKIPEDIA_PROVIDER,
} from "./places.tokens.js";
import { PlacesController } from "./presentation/places.controller.js";
import {
  defaultOfficialSiteUserAgent,
  HttpOfficialSiteProvider,
  MockOfficialSiteProvider,
  type OfficialSiteProvider,
} from "./official-site-provider.js";
import {
  defaultPlaceWebsiteUserAgent,
  HttpPlaceWebsiteProvider,
  MockPlaceWebsiteProvider,
  type PlaceWebsiteProvider,
} from "./place-website-provider.js";
import {
  defaultWikipediaUserAgent,
  MediawikiWikipediaProvider,
  MockWikipediaProvider,
  type WikipediaProvider,
} from "./wikipedia-provider.js";

@Module({})
export class PlacesModule {
  static forRoot(env: AppEnv): DynamicModule {
    const userAgent =
      env.OSM_APP_USER_AGENT.length > 0
        ? env.OSM_APP_USER_AGENT
        : defaultWikipediaUserAgent;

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
          useFactory: (): PlacesProvider => {
            switch (env.PLACES_PROVIDER) {
              case "overpass":
                return new OverpassPlacesProvider(
                  {
                    userAgent: env.OSM_APP_USER_AGENT,
                    endpoints: env.overpassEndpoints,
                  },
                  fetch,
                );
              case "google":
                return new GooglePlacesProvider(
                  { apiKey: env.GOOGLE_MAPS_API_KEY },
                  fetch,
                );
              case "mock":
                return new MockPlacesProvider();
            }
          },
        },
        {
          provide: WIKIPEDIA_PROVIDER,
          useFactory: (): WikipediaProvider =>
            env.WIKIPEDIA_PROVIDER === "mediawiki"
              ? new MediawikiWikipediaProvider({ userAgent }, fetch)
              : new MockWikipediaProvider(),
        },
        {
          provide: OFFICIAL_SITE_PROVIDER,
          useFactory: (): OfficialSiteProvider =>
            env.OFFICIAL_SITE_PROVIDER === "http"
              ? new HttpOfficialSiteProvider(
                  {
                    userAgent:
                      env.OSM_APP_USER_AGENT.length > 0
                        ? env.OSM_APP_USER_AGENT
                        : defaultOfficialSiteUserAgent,
                  },
                  fetch,
                )
              : new MockOfficialSiteProvider(),
        },
        {
          provide: PLACE_WEBSITE_PROVIDER,
          useFactory: (): PlaceWebsiteProvider =>
            env.PLACE_WEBSITE_PROVIDER === "http"
              ? new HttpPlaceWebsiteProvider(
                  {
                    userAgent:
                      env.OSM_APP_USER_AGENT.length > 0
                        ? env.OSM_APP_USER_AGENT
                        : defaultPlaceWebsiteUserAgent,
                  },
                  fetch,
                )
              : new MockPlaceWebsiteProvider(),
        },
        SearchPlaces,
        GetPlace,
        GetPlaceDetails,
      ],
      exports: [
        SearchPlaces,
        GetPlace,
        GetPlaceDetails,
        WIKIPEDIA_PROVIDER,
        PLACE_CATALOG,
      ],
    };
  }
}
