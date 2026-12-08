import { describe, expect, it, vi } from "vitest";
import { RoutingRequestError } from "./routing-provider.js";
import {
  GoogleRoutingProvider,
  readGoogleRoute,
} from "./google-routing-provider.js";

const encoded = "_p~iF~ps|U_ulLnnqC_mqNvxq`@";

describe("GoogleRoutingProvider", () => {
  it("reads distance, duration, geometry and a transit line", () => {
    const route = readGoogleRoute(
      {
        routes: [
          {
            distanceMeters: 420,
            duration: "300s",
            polyline: { encodedPolyline: encoded },
            legs: [
              {
                steps: [
                  {
                    transitDetails: {
                      transitLine: { nameShort: "18" },
                    },
                  },
                ],
              },
            ],
          },
        ],
      },
      "transit",
      true,
    );

    expect(route).toMatchObject({
      provider: "google",
      mode: "transit",
      distanceMeters: 420,
      durationSeconds: 300,
      isEstimate: true,
      transitSummary: "18",
    });
    expect(route.geometry?.coordinates[0]).toEqual([-120.2, 38.5]);
  });

  it("treats an empty route list as unavailable", () => {
    expect(() => readGoogleRoute({ routes: [] }, "walking", false)).toThrow(
      RoutingRequestError,
    );
  });

  it("keeps estimates when the polyline is missing", () => {
    const route = readGoogleRoute(
      {
        routes: [
          {
            distanceMeters: 100,
            duration: "80s",
          },
        ],
      },
      "walking",
      true,
    );
    expect(route.distanceMeters).toBe(100);
    expect(route.durationSeconds).toBe(80);
    expect(route.geometry).toBeNull();
  });

  it("posts computeRoutes and does not log the key into the body", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({
        routes: [
          {
            distanceMeters: 100,
            duration: "80s",
            polyline: { encodedPolyline: encoded },
          },
        ],
      }),
    );
    const provider = new GoogleRoutingProvider(
      { apiKey: "test-key" },
      fetchImpl,
    );

    const route = await provider.route({
      mode: "walking",
      waypoints: [
        { latitude: 35, longitude: 135 },
        { latitude: 35.01, longitude: 135.01 },
      ],
      includeGeometry: true,
    });

    expect(route.provider).toBe("google");
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(String(url)).toBe(
      "https://routes.googleapis.com/directions/v2:computeRoutes",
    );
    expect(new Headers(init?.headers).get("X-Goog-Api-Key")).toBe("test-key");
    expect(String(init?.body)).toContain('"travelMode":"WALK"');
    expect(String(init?.body)).not.toContain("test-key");
  });
});
