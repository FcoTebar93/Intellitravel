import { describe, expect, it, vi } from "vitest";
import {
  MockRoutingProvider,
  OsrmRoutingProvider,
  readOsrmRoute,
} from "./routing-provider.js";

describe("MockRoutingProvider", () => {
  it("returns an estimated straight line for walking", async () => {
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

  it("estimates cycling faster than walking", async () => {
    const provider = new MockRoutingProvider();
    const waypoints = [
      { latitude: 40.4, longitude: -3.7 },
      { latitude: 40.41, longitude: -3.69 },
    ];
    const walking = await provider.route({
      mode: "walking",
      waypoints,
      includeGeometry: false,
    });
    const cycling = await provider.route({
      mode: "cycling",
      waypoints,
      includeGeometry: false,
    });
    const driving = await provider.route({
      mode: "driving",
      waypoints,
      includeGeometry: false,
    });

    expect(cycling.mode).toBe("cycling");
    expect(driving.mode).toBe("driving");
    expect(cycling.durationSeconds!).toBeLessThan(walking.durationSeconds!);
    expect(driving.durationSeconds!).toBeLessThan(cycling.durationSeconds!);
  });

  it.each(["cycling", "driving"] as const)(
    "returns an estimated %s route with geometry only when requested",
    async (mode) => {
      const provider = new MockRoutingProvider();
      const waypoints = [
        { latitude: 40.4, longitude: -3.7 },
        { latitude: 40.41, longitude: -3.69 },
      ];

      const withGeometry = await provider.route({
        mode,
        waypoints,
        includeGeometry: true,
      });
      const withoutGeometry = await provider.route({
        mode,
        waypoints,
        includeGeometry: false,
      });

      expect(withGeometry).toMatchObject({
        provider: "mock",
        mode,
        isEstimate: true,
      });
      expect(withGeometry.geometry?.coordinates).toEqual([
        [-3.7, 40.4],
        [-3.69, 40.41],
      ]);
      expect(withGeometry.distanceMeters).toBeGreaterThan(0);
      expect(withoutGeometry.geometry).toBeNull();
      expect(withoutGeometry.durationSeconds).toBe(
        withGeometry.durationSeconds,
      );
    },
  );
});

describe("OsrmRoutingProvider", () => {
  it("reads a successful OSRM payload", () => {
    const route = readOsrmRoute(
      {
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
      },
      "walking",
      true,
    );

    expect(route).toMatchObject({
      provider: "osrm",
      mode: "walking",
      distanceMeters: 120,
      durationSeconds: 90,
      isEstimate: true,
    });
  });

  it("omits geometry when it is not requested", () => {
    const route = readOsrmRoute(
      { code: "Ok", routes: [{ distance: 500, duration: 60 }] },
      "driving",
      false,
    );

    expect(route).toMatchObject({
      provider: "osrm",
      mode: "driving",
      distanceMeters: 500,
      durationSeconds: 60,
      geometry: null,
    });
  });

  it("rejects an OSRM payload without a route", () => {
    expect(() =>
      readOsrmRoute({ code: "NoRoute", routes: [] }, "cycling", false),
    ).toThrowError(expect.objectContaining({ reason: "unavailable" }));
  });

  it("rejects a malformed geometry when it is required", () => {
    expect(() =>
      readOsrmRoute(
        { code: "Ok", routes: [{ distance: 1, duration: 1, geometry: {} }] },
        "walking",
        true,
      ),
    ).toThrowError(expect.objectContaining({ reason: "malformed" }));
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
