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
  const endpoints = [
    "https://one.example.com/api/interpreter",
    "https://two.example.com/api/interpreter",
  ];
  const settings = {
    userAgent: "Intellitravel/0.1 (contact: test@example.com)",
    endpoints,
  };
  const museumQuery = {
    lat: 40.4,
    lon: -3.7,
    radiusMeters: 1200,
    categories: ["museum" as const],
    limit: 5,
  };
  const museumBody = JSON.stringify({
    elements: [
      {
        type: "node",
        id: 5,
        lat: 40.4,
        lon: -3.7,
        tags: { name: "Museo Mirror", tourism: "museum" },
      },
    ],
  });
  const noWait = () => Promise.resolve();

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
    const provider = new OverpassPlacesProvider(settings, fetchImpl, {
      sleep: noWait,
    });

    await expect(
      provider.search({ ...museumQuery, categories: ["museum"] }),
    ).rejects.toMatchObject({
      reason: "rate-limited",
    } satisfies Partial<PlacesRequestError>);
    expect(fetchImpl).toHaveBeenCalledTimes(4);
  });

  it("falls back to the next mirror when the first answers 502", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("bad gateway", { status: 502 }))
      .mockResolvedValueOnce(new Response("bad gateway", { status: 502 }))
      .mockResolvedValueOnce(new Response(museumBody, { status: 200 }));
    const sleep = vi.fn<(milliseconds: number) => Promise<void>>(noWait);
    const provider = new OverpassPlacesProvider(settings, fetchImpl, { sleep });

    const result = await provider.search({
      ...museumQuery,
      categories: ["museum"],
    });

    expect(result.places.map((place) => place.name)).toEqual(["Museo Mirror"]);
    expect(fetchImpl.mock.calls.map(([url]) => url)).toEqual([
      endpoints[0],
      endpoints[0],
      endpoints[1],
    ]);
    expect(sleep.mock.calls.map(([ms]) => ms)).toEqual([1000, 2000]);
  });

  it("retries once on the same endpoint before succeeding", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new Error("network"))
      .mockResolvedValueOnce(new Response(museumBody, { status: 200 }));
    const provider = new OverpassPlacesProvider(settings, fetchImpl, {
      sleep: noWait,
    });

    const result = await provider.search({
      ...museumQuery,
      categories: ["museum"],
    });

    expect(result.places).toHaveLength(1);
    expect(fetchImpl.mock.calls.map(([url]) => url)).toEqual([
      endpoints[0],
      endpoints[0],
    ]);
  });

  it("reports unavailable when every mirror fails", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response("down", { status: 503 }));
    const provider = new OverpassPlacesProvider(settings, fetchImpl, {
      sleep: noWait,
    });

    await expect(
      provider.search({ ...museumQuery, categories: ["museum"] }),
    ).rejects.toMatchObject({
      reason: "unavailable",
    } satisfies Partial<PlacesRequestError>);
    expect(fetchImpl).toHaveBeenCalledTimes(4);
  });

  it("prefers unavailable over rate-limited when failures are mixed", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("slow", { status: 429 }))
      .mockResolvedValueOnce(new Response("slow", { status: 429 }))
      .mockResolvedValue(new Response("down", { status: 502 }));
    const provider = new OverpassPlacesProvider(settings, fetchImpl, {
      sleep: noWait,
    });

    await expect(
      provider.search({ ...museumQuery, categories: ["museum"] }),
    ).rejects.toMatchObject({
      reason: "unavailable",
    } satisfies Partial<PlacesRequestError>);
  });

  it("does not cache failed searches", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("down", { status: 503 }))
      .mockResolvedValueOnce(new Response("down", { status: 503 }))
      .mockResolvedValueOnce(new Response("down", { status: 503 }))
      .mockResolvedValueOnce(new Response("down", { status: 503 }))
      .mockResolvedValue(new Response(museumBody, { status: 200 }));
    const provider = new OverpassPlacesProvider(settings, fetchImpl, {
      sleep: noWait,
    });

    await expect(
      provider.search({ ...museumQuery, categories: ["museum"] }),
    ).rejects.toBeInstanceOf(PlacesRequestError);
    // The 2 s gate between external searches is real, hence the longer timeout.
    const second = await provider.search({
      ...museumQuery,
      categories: ["museum"],
    });
    expect(second.places).toHaveLength(1);
  }, 10_000);

  it("requires at least one endpoint", () => {
    expect(
      () =>
        new OverpassPlacesProvider(
          { userAgent: settings.userAgent, endpoints: [] },
          vi.fn<typeof fetch>(),
        ),
    ).toThrow(/endpoint/i);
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
    const provider = new OverpassPlacesProvider(settings, fetchImpl, {
      sleep: noWait,
    });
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
