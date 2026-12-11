import { HttpStatus } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import {
  apiErrorBodySchema,
  placeDetailsSchema,
  placeSchema,
  placeSearchResponseSchema,
} from "@intellitravel/contracts";
import type { Server } from "node:http";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { ApiExceptionFilter } from "../../../infrastructure/http/api-exception.filter.js";
import { GetPlace } from "../application/get-place.js";
import { SearchPlaces } from "../application/search-places.js";
import { PlaceCatalog } from "../place-catalog.js";
import { mockPlaces } from "../fixtures.js";
import { MockPlacesProvider } from "../places-provider.js";
import {
  OFFICIAL_SITE_PROVIDER,
  PLACE_CATALOG,
  PLACE_WEBSITE_PROVIDER,
  PLACES_PROVIDER,
  OPENING_HOURS_PROVIDER,
  WIKIDATA_PROVIDER,
  WIKIPEDIA_PROVIDER,
} from "../places.tokens.js";
import { MockOfficialSiteProvider } from "../official-site-provider.js";
import { MockOpeningHoursProvider } from "../opening-hours-provider.js";
import { MockPlaceWebsiteProvider } from "../place-website-provider.js";
import { MockWikipediaProvider } from "../wikipedia-provider.js";
import { MockWikidataProvider } from "../wikidata-provider.js";
import { GetPlaceDetails } from "../application/get-place-details.js";
import { PlacesController } from "./places.controller.js";

describe("places HTTP", () => {
  async function send(
    run: (server: Server) => Promise<request.Response>,
  ): Promise<request.Response> {
    const catalog = new PlaceCatalog();
    catalog.remember(mockPlaces);
    const moduleRef = await Test.createTestingModule({
      controllers: [PlacesController],
      providers: [
        SearchPlaces,
        GetPlace,
        GetPlaceDetails,
        { provide: WIKIPEDIA_PROVIDER, useClass: MockWikipediaProvider },
        { provide: WIKIDATA_PROVIDER, useClass: MockWikidataProvider },
        {
          provide: OPENING_HOURS_PROVIDER,
          useClass: MockOpeningHoursProvider,
        },
        {
          provide: OFFICIAL_SITE_PROVIDER,
          useClass: MockOfficialSiteProvider,
        },
        {
          provide: PLACE_WEBSITE_PROVIDER,
          useClass: MockPlaceWebsiteProvider,
        },
        { provide: PLACE_CATALOG, useValue: catalog },
        { provide: PLACES_PROVIDER, useClass: MockPlacesProvider },
      ],
    }).compile();
    const app = moduleRef.createNestApplication();
    app.useGlobalFilters(new ApiExceptionFilter());
    app.setGlobalPrefix("api/v1");
    await app.init();

    try {
      return await run(app.getHttpServer() as Server);
    } finally {
      await app.close();
    }
  }

  it("searches mock places near Valencia", async () => {
    const response = await send((server) =>
      request(server).get("/api/v1/places/search").query({
        lat: 39.47,
        lon: -0.37,
        categories: "museum,restaurant",
        radiusMeters: 2500,
      }),
    );

    expect(response.status).toBe(HttpStatus.OK);
    const body = placeSearchResponseSchema.parse(response.body);
    expect(body.provider).toBe("mock");
    expect(body.places.length).toBeGreaterThan(0);
    expect(body.places.every((place) => place.category !== "nightlife")).toBe(
      true,
    );
  });

  it("returns a remembered fixture by id", async () => {
    const place = mockPlaces[0]!;
    const response = await send((server) =>
      request(server).get(`/api/v1/places/${place.id}`),
    );

    expect(response.status).toBe(HttpStatus.OK);
    expect(placeSchema.parse(response.body).id).toBe(place.id);
  });

  it("returns details with a Wikipedia extract for a linked fixture", async () => {
    const place = mockPlaces.find((item) => item.name === "Kiyomizu-dera")!;
    const response = await send((server) =>
      request(server).get(`/api/v1/places/${place.id}/details`),
    );

    expect(response.status).toBe(HttpStatus.OK);
    const body = placeDetailsSchema.parse(response.body);
    expect(body.id).toBe(place.id);
    expect(body.enrichment).toMatchObject({
      sourceLabel: "Wikipedia",
      sourceUrl: "https://es.wikipedia.org/wiki/Kiyomizu-dera",
    });
    expect(body.enrichment?.extract).toContain("Kiyomizu-dera");
    expect(body.websitePage?.extract).toContain("Kiyomizu-dera");
  });

  it("returns details without enrichment when there is no Wikipedia link or website", async () => {
    const place = mockPlaces.find(
      (item) =>
        item.wikipediaUrl === null &&
        item.website === null &&
        item.category !== "museum",
    )!;
    const response = await send((server) =>
      request(server).get(`/api/v1/places/${place.id}/details`),
    );

    expect(response.status).toBe(HttpStatus.OK);
    const body = placeDetailsSchema.parse(response.body);
    expect(body.enrichment).toBeNull();
    expect(body.officialSite).toBeNull();
    expect(body.websitePage).toBeNull();
  });

  it("returns an official-site extract for a curated museum fixture", async () => {
    const place = mockPlaces.find(
      (item) => item.name === "Kyoto National Museum",
    )!;
    const response = await send((server) =>
      request(server).get(`/api/v1/places/${place.id}/details`),
    );

    expect(response.status).toBe(HttpStatus.OK);
    const body = placeDetailsSchema.parse(response.body);
    expect(body.officialSite?.sourceLabel).toContain("Kyoto National Museum");
    expect(body.officialSite?.extract).toContain("Current exhibitions");
  });

  it("returns not found for details of an unknown place id", async () => {
    const response = await send((server) =>
      request(server).get(
        "/api/v1/places/6b9f1c0e-1a2b-4c3d-8e9f-0a1b2c3d4e5f/details",
      ),
    );

    expect(response.status).toBe(HttpStatus.NOT_FOUND);
  });

  it("returns not found for an unknown place id", async () => {
    const response = await send((server) =>
      request(server).get(
        "/api/v1/places/6b9f1c0e-1a2b-4c3d-8e9f-0a1b2c3d4e5f",
      ),
    );

    expect(response.status).toBe(HttpStatus.NOT_FOUND);
    expect(apiErrorBodySchema.parse(response.body).error.code).toBe(
      "NOT_FOUND",
    );
  });

  it("rejects an unknown category", async () => {
    const response = await send((server) =>
      request(server).get("/api/v1/places/search").query({
        lat: 39.47,
        lon: -0.37,
        categories: "spa",
      }),
    );

    expect(response.status).toBe(HttpStatus.BAD_REQUEST);
    expect(apiErrorBodySchema.parse(response.body).error.code).toBe(
      "VALIDATION_ERROR",
    );
  });
});
