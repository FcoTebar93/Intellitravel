import { describe, expect, it, vi } from "vitest";
import {
  MockPlacesProvider,
  OverpassPlacesProvider,
  PlacesRequestError,
  buildOverpassQuery,
  normalizeOverpassPlaces,
} from "./places-provider.js";
import { filtersForCategories } from "./category-filters.js";

describe("MockPlacesProvider", () => {
  it("returns Kyoto museum fixtures near Kyoto", async () => {
    const result = await new MockPlacesProvider().search({
      lat: 35.0,
      lon: 135.78,
      radiusMeters: 2500,
      categories: ["museum", "temple"],
      limit: 20,
    });

    expect(result.provider).toBe("mock");
    expect(result.places.map((place) => place.name)).toEqual(
      expect.arrayContaining(["Kyoto National Museum", "Kiyomizu-dera"]),
    );
  });

  it("returns no Valencia fixtures when searching Kyoto", async () => {
    const result = await new MockPlacesProvider().search({
      lat: 35.0,
      lon: 135.78,
      radiusMeters: 2500,
      categories: ["museum"],
      limit: 20,
    });

    expect(result.places.some((place) => place.name.includes("Valencia"))).toBe(
      false,
    );
  });
});

describe("OverpassPlacesProvider", () => {
  const settings = {
    userAgent: "TravelMind/0.1 (contact: test@example.com)",
  };

  it("normalizes named OSM elements and deduplicates", () => {
    const places = normalizeOverpassPlaces(
      {
        elements: [
          {
            type: "node",
            id: 1,
            lat: 40.4,
            lon: -3.7,
            tags: { name: "Museo A", tourism: "museum" },
          },
          {
            type: "node",
            id: 1,
            lat: 40.4,
            lon: -3.7,
            tags: { name: "Museo A", tourism: "museum" },
          },
          {
            type: "node",
            id: 2,
            lat: 40.41,
            lon: -3.71,
            tags: { tourism: "museum" },
          },
        ],
      },
      ["museum"],
      20,
    );

    expect(places).toHaveLength(1);
    expect(places[0]).toMatchObject({
      provider: "osm",
      providerPlaceId: "node:1",
      name: "Museo A",
      category: "museum",
    });
  });

  it("builds a bounded Overpass query", () => {
    const query = buildOverpassQuery(
      {
        lat: 40.4,
        lon: -3.7,
        radiusMeters: 1200,
        categories: ["museum", "restaurant"],
        limit: 10,
      },
      filtersForCategories(["museum", "restaurant"]),
    );

    expect(query).toContain('nwr["tourism"="museum"](around:1200,40.4,-3.7)');
    expect(query).toContain(
      'nwr["amenity"="restaurant"](around:1200,40.4,-3.7)',
    );
    expect(query).toContain("out center;");
  });

  it("maps HTTP 429 to rate-limited", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response("slow", { status: 429 }));
    const provider = new OverpassPlacesProvider(settings, fetchImpl);

    await expect(
      provider.search({
        lat: 40.4,
        lon: -3.7,
        radiusMeters: 1200,
        categories: ["museum"],
        limit: 5,
      }),
    ).rejects.toMatchObject({
      reason: "rate-limited",
    } satisfies Partial<PlacesRequestError>);
  });

  it("caches repeated searches", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          elements: [
            {
              type: "node",
              id: 9,
              lat: 40.4,
              lon: -3.7,
              tags: { name: "Museo Cache", tourism: "museum" },
            },
          ],
        }),
        { status: 200 },
      ),
    );
    const provider = new OverpassPlacesProvider(settings, fetchImpl);
    const query = {
      lat: 40.4,
      lon: -3.7,
      radiusMeters: 1200,
      categories: ["museum"] as const,
      limit: 5,
    };

    await provider.search({ ...query, categories: [...query.categories] });
    await provider.search({ ...query, categories: [...query.categories] });
    expect(fetchImpl).toHaveBeenCalledOnce();
  });
});
