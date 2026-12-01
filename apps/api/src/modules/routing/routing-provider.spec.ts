import { describe, expect, it, vi } from "vitest";
import {
  MockRoutingProvider,
  OsrmRoutingProvider,
  readOsrmRoute,
} from "./routing-provider.js";

describe("MockRoutingProvider", () => {
  it("returns an estimated straight line", async () => {
    const route = await new MockRoutingProvider().routeWalking({
      waypoints: [
        { latitude: 40.4, longitude: -3.7 },
        { latitude: 40.41, longitude: -3.69 },
      ],
    });

    expect(route.provider).toBe("mock");
    expect(route.isEstimate).toBe(true);
    expect(route.geometry?.coordinates).toHaveLength(2);
    expect(route.distanceMeters).toBeGreaterThan(0);
  });
});

describe("OsrmRoutingProvider", () => {
  it("reads a successful OSRM payload", () => {
    const route = readOsrmRoute({
      code: "Ok",
      routes: [
        {
          distance: 120,
          duration: 90,
          geometry: {
            type: "LineString",
            coordinates: [
              [-3.7, 40.4],
              [-3.69, 40.41],
            ],
          },
        },
      ],
    });

    expect(route).toMatchObject({
      provider: "osrm",
      distanceMeters: 120,
      durationSeconds: 90,
      isEstimate: true,
    });
  });

  it("maps HTTP 429 to rate-limited", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response("slow", { status: 429 }));
    const provider = new OsrmRoutingProvider(
      { userAgent: "TravelMind/0.1 (contact: test@example.com)" },
      fetchImpl,
    );

    await expect(
      provider.routeWalking({
        waypoints: [
          { latitude: 40.4, longitude: -3.7 },
          { latitude: 40.41, longitude: -3.69 },
        ],
      }),
    ).rejects.toMatchObject({ reason: "rate-limited" });
  });
});
