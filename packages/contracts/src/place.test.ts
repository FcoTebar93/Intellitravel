import { describe, expect, it } from "vitest";
import {
  placeDetailsSchema,
  placeEnrichmentSchema,
  placeSchema,
  placeSearchQuerySchema,
  placeSearchResponseSchema,
} from "./place.js";

const place = {
  id: "6b9f1c0e-1a2b-4c3d-8e9f-0a1b2c3d4e5f",
  provider: "mock" as const,
  providerPlaceId: "node:1",
  name: "Museo de ejemplo",
  category: "museum" as const,
  tags: ["tourism=museum"],
  latitude: 39.47,
  longitude: -0.37,
  address: null,
  website: null,
  wikipediaUrl: null,
  sourceUrl: "https://www.openstreetmap.org/node/1",
  attribution: "Datos © OpenStreetMap contributors, ODbL.",
  lastFetchedAt: "2026-01-01T00:00:00.000Z",
};

describe("place contracts", () => {
  it("accepts a normalized place", () => {
    expect(placeSchema.parse(place).name).toBe("Museo de ejemplo");
  });

  it("parses search query categories", () => {
    const parsed = placeSearchQuerySchema.parse({
      lat: "40.4",
      lon: "-3.7",
      categories: "museum, restaurant, museum",
      limit: "10",
    });
    expect(parsed).toMatchObject({
      lat: 40.4,
      lon: -3.7,
      categories: ["museum", "restaurant"],
      limit: 10,
      radiusMeters: 1200,
    });
  });

  it("rejects unknown categories", () => {
    expect(() =>
      placeSearchQuerySchema.parse({
        lat: 40.4,
        lon: -3.7,
        categories: "spa",
      }),
    ).toThrow(/Unknown category/);
  });

  it("accepts place details with and without enrichment", () => {
    expect(
      placeDetailsSchema.parse({
        ...place,
        enrichment: null,
        officialSite: null,
        websitePage: null,
        wikidata: null,
        openingHours: null,
      }).enrichment,
    ).toBeNull();
    const enrichment = {
      extract: "Texto",
      sourceUrl: "https://es.wikipedia.org/wiki/Valencia",
      sourceLabel: "Wikipedia",
      fetchedAt: "2026-01-01T00:00:00.000Z",
      image: {
        url: "https://upload.wikimedia.org/wikipedia/commons/thumb/a/a0/Example.jpg/320px-Example.jpg",
        attribution: "Imagen: Wikipedia / Wikimedia Commons (CC BY-SA).",
        width: 320,
        height: 200,
      },
    };
    expect(
      placeDetailsSchema.parse({
        ...place,
        enrichment,
        officialSite: null,
        websitePage: null,
        wikidata: null,
        openingHours: null,
      }).enrichment?.image?.url,
    ).toMatch(/upload\.wikimedia\.org/);
    expect(() =>
      placeEnrichmentSchema.parse({ ...enrichment, extract: "x".repeat(2001) }),
    ).toThrow();
  });

  it("accepts a search response", () => {
    expect(
      placeSearchResponseSchema.parse({
        places: [place],
        provider: "mock",
      }).places,
    ).toHaveLength(1);
  });
});
