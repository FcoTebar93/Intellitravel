import { describe, expect, it, vi } from "vitest";
import { PlacesRequestError } from "./places-provider.js";
import {
  GooglePlacesProvider,
  categoryFromGoogleTypes,
  readGooglePlaces,
  typesForCategories,
} from "./google-places-provider.js";

const fetchedAt = "2026-01-01T00:00:00.000Z";

describe("GooglePlacesProvider", () => {
  it("maps our categories to Google included types", () => {
    expect(typesForCategories(["museum", "nightlife", "other"])).toEqual([
      "museum",
      "bar",
      "night_club",
    ]);
    expect(categoryFromGoogleTypes(["point_of_interest", "museum"])).toBe(
      "museum",
    );
    expect(categoryFromGoogleTypes(["tourist_attraction"])).toBe("viewpoint");
  });

  it("normalizes a nearby place and skips an entry without coordinates", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(fetchedAt));
    const places = readGooglePlaces({
      places: [
        {
          id: "ChIJkyoto",
          displayName: { text: "Museo Nacional de Kioto" },
          formattedAddress: "Kioto, Japón",
          location: { latitude: 34.99, longitude: 135.77 },
          types: ["museum", "point_of_interest"],
          websiteUri: "https://www.kyohaku.go.jp/",
        },
        { id: "missing" },
      ],
    });
    vi.useRealTimers();

    expect(places).toHaveLength(1);
    expect(places[0]).toMatchObject({
      provider: "google",
      providerPlaceId: "ChIJkyoto",
      name: "Museo Nacional de Kioto",
      category: "museum",
      latitude: 34.99,
      longitude: 135.77,
      website: "https://www.kyohaku.go.jp/",
      attribution: "Datos de Google Maps Platform.",
      sourceUrl:
        "https://www.google.com/maps/search/?api=1&query_place_id=ChIJkyoto",
    });
  });

  it("does not call Google when no category has a type", async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    const provider = new GooglePlacesProvider(
      { apiKey: "test-key" },
      fetchImpl,
    );

    await expect(
      provider.search({
        lat: 35,
        lon: 135,
        radiusMeters: 1000,
        categories: ["other"],
        limit: 10,
      }),
    ).resolves.toEqual({ places: [], provider: "google" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("sends a field mask and treats 429 as rate limited", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response("{}", { status: 429 }));
    const provider = new GooglePlacesProvider(
      { apiKey: "test-key" },
      fetchImpl,
    );

    await expect(
      provider.search({
        lat: 35,
        lon: 135,
        radiusMeters: 800,
        categories: ["park"],
        limit: 5,
      }),
    ).rejects.toMatchObject({
      reason: "rate-limited",
    } satisfies Partial<PlacesRequestError>);

    const [, init] = fetchImpl.mock.calls[0]!;
    const headers = new Headers(init?.headers);
    expect(headers.get("X-Goog-Api-Key")).toBe("test-key");
    expect(headers.get("X-Goog-FieldMask")).toBe(
      "places.id,places.displayName,places.formattedAddress,places.location,places.types,places.websiteUri",
    );
    expect(String(init?.body)).toContain('"includedTypes":["park"]');
    expect(String(init?.body)).toContain('"rankPreference":"POPULARITY"');
  });
});
