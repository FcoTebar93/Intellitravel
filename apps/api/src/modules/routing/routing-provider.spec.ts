import { describe, expect, it, vi } from "vitest";
import {
  MockRoutingProvider,
  OsrmRoutingProvider,
  ValhallaRoutingProvider,
  readOsrmRoute,
  readValhallaRoute,
} from "./routing-provider.js";

const madridWaypoints = [
  { latitude: 40.4, longitude: -3.7 },
  { latitude: 40.41, longitude: -3.69 },
];

/** Minimal Valhalla /route response; shapes are polyline6 (lon -3.70..-3.68). */
const valhallaPedestrianFixture = {
  trip: {
    status: 0,
    status_message: "Found route between points",
    units: "kilometers",
    summary: { length: 1.234, time: 900 },
    legs: [
      {
        summary: { length: 1.234, time: 900 },
        shape: "_gy`lA~py`F_pR_pR",
        maneuvers: [
          { type: 1, travel_mode: "pedestrian", travel_type: "foot" },
        ],
      },
    ],
  },
};

const valhallaTransitFixture = {
  trip: {
    status: 0,
    summary: { length: 3.5, time: 1500 },
    legs: [
      {
        summary: { length: 1.5, time: 700 },
        shape: "_gy`lA~py`F_pR_pR",
        maneuvers: [
          { type: 1, travel_mode: "pedestrian", travel_type: "foot" },
          {
            type: 30,
            travel_mode: "transit",
            travel_type: "bus",
            transit_info: { short_name: "27", long_name: "Plaza - Atocha" },
          },
          {
            type: 32,
            travel_mode: "transit",
            travel_type: "bus",
            transit_info: { short_name: "27" },
          },
          {
            type: 30,
            travel_mode: "transit",
            travel_type: "metro",
            transit_info: { long_name: "Linea 1" },
          },
        ],
      },
      {
        summary: { length: 2, time: 800 },
        shape: "_xlalA~_f`F_pR_pR",
        maneuvers: [
          { type: 4, travel_mode: "pedestrian", travel_type: "foot" },
        ],
      },
    ],
  },
};

describe("MockRoutingProvider", () => {
  it("estimates transit slower than walking and labels it as a mock", async () => {
    const provider = new MockRoutingProvider();
    const walking = await provider.route({
      mode: "walking",
      waypoints: madridWaypoints,
      includeGeometry: false,
    });
    const transit = await provider.route({
      mode: "transit",
      waypoints: madridWaypoints,
      includeGeometry: false,
    });

    expect(transit.mode).toBe("transit");
    expect(transit.provider).toBe("mock");
    expect(transit.isEstimate).toBe(true);
    expect(transit.durationSeconds!).toBeGreaterThan(walking.durationSeconds!);
    expect(transit.transitSummary).toEqual(expect.any(String));
    expect(walking.transitSummary).toBeNull();
  });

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
      { userAgent: "Intellitravel/0.1 (contact: test@example.com)" },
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

  it("rejects transit without calling the network", async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    const provider = new OsrmRoutingProvider(
      { userAgent: "Intellitravel/0.1 (contact: test@example.com)" },
      fetchImpl,
    );

    await expect(
      provider.route({
        mode: "transit",
        waypoints: madridWaypoints,
        includeGeometry: false,
      }),
    ).rejects.toMatchObject({ reason: "unavailable" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe("readValhallaRoute", () => {
  it("converts kilometres to metres and decodes polyline6 geometry", () => {
    const route = readValhallaRoute(valhallaPedestrianFixture, "walking", true);

    expect(route).toMatchObject({
      provider: "valhalla",
      mode: "walking",
      distanceMeters: 1234,
      durationSeconds: 900,
      isEstimate: true,
      transitSummary: null,
    });
    expect(route.geometry?.coordinates).toEqual([
      [-3.7, 40.4],
      [-3.69, 40.41],
    ]);
  });

  it("omits geometry when it is not requested", () => {
    const route = readValhallaRoute(
      valhallaPedestrianFixture,
      "walking",
      false,
    );

    expect(route.geometry).toBeNull();
    expect(route.distanceMeters).toBe(1234);
  });

  it("falls back to the sum of leg summaries", () => {
    const route = readValhallaRoute(
      {
        trip: {
          legs: [
            { summary: { length: 1, time: 60 } },
            { summary: { length: 0.5, time: 30 } },
          ],
        },
      },
      "driving",
      false,
    );

    expect(route).toMatchObject({ distanceMeters: 1500, durationSeconds: 90 });
  });

  it("builds a short transit summary from transit maneuvers", () => {
    const route = readValhallaRoute(valhallaTransitFixture, "transit", true);

    expect(route.mode).toBe("transit");
    expect(route.distanceMeters).toBe(3500);
    expect(route.durationSeconds).toBe(1500);
    expect(route.transitSummary).toBe("Bus 27 → Metro Linea 1");
    expect(route.geometry?.coordinates).toEqual([
      [-3.7, 40.4],
      [-3.69, 40.41],
      [-3.68, 40.42],
    ]);
  });

  it("returns a null transit summary when no leg uses transit", () => {
    expect(
      readValhallaRoute(valhallaPedestrianFixture, "transit", false)
        .transitSummary,
    ).toBeNull();
  });

  it("caps the transit summary at 200 characters", () => {
    const maneuvers = Array.from({ length: 40 }, (_, index) => ({
      travel_mode: "transit",
      travel_type: "bus",
      transit_info: { short_name: `Line-${index}-with-a-long-name` },
    }));
    const route = readValhallaRoute(
      {
        trip: {
          summary: { length: 1, time: 1 },
          legs: [{ summary: { length: 1, time: 1 }, maneuvers }],
        },
      },
      "transit",
      false,
    );

    expect(route.transitSummary).toHaveLength(200);
  });

  it("keeps a missing shape as null geometry except for walking", () => {
    const body = {
      trip: {
        summary: { length: 1, time: 1 },
        legs: [{ summary: { length: 1, time: 1 } }],
      },
    };

    expect(readValhallaRoute(body, "driving", true).geometry).toBeNull();
    expect(() => readValhallaRoute(body, "walking", true)).toThrowError(
      expect.objectContaining({ reason: "malformed" }),
    );
  });

  it("rejects bodies that are not routes", () => {
    expect(() => readValhallaRoute("nope", "walking", false)).toThrowError(
      expect.objectContaining({ reason: "malformed" }),
    );
    expect(() =>
      readValhallaRoute({ trip: {} }, "walking", false),
    ).toThrowError(expect.objectContaining({ reason: "malformed" }));
    expect(() =>
      readValhallaRoute(
        { error_code: 442, error: "No path" },
        "walking",
        false,
      ),
    ).toThrowError(expect.objectContaining({ reason: "unavailable" }));
  });
});

describe("ValhallaRoutingProvider", () => {
  const settings = {
    baseUrl: "https://valhalla.example.com",
    userAgent: "Intellitravel/0.1 (contact: test@example.com)",
  };

  it("posts a multimodal request for transit and caches the result", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockImplementation(() =>
        Promise.resolve(Response.json(valhallaTransitFixture)),
      );
    const provider = new ValhallaRoutingProvider(settings, fetchImpl);
    const request = {
      mode: "transit",
      waypoints: madridWaypoints,
      includeGeometry: false,
    } as const;

    const first = await provider.route(request);
    const second = await provider.route(request);

    expect(first.provider).toBe("valhalla");
    expect(first.transitSummary).toBe("Bus 27 → Metro Linea 1");
    expect(second).toBe(first);
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    const [url, init] = fetchImpl.mock.calls[0] ?? [];
    expect(url).toBe("https://valhalla.example.com/route");
    expect(init?.method).toBe("POST");
    expect(init?.headers).toMatchObject({
      "user-agent": settings.userAgent,
      "x-client-id": "Intellitravel",
    });
    expect(init?.signal).toBeInstanceOf(AbortSignal);
    expect(JSON.parse(String(init?.body))).toEqual({
      locations: [
        { lat: 40.4, lon: -3.7 },
        { lat: 40.41, lon: -3.69 },
      ],
      costing: "multimodal",
      units: "kilometers",
      shape_format: "polyline6",
      date_time: { type: 0 },
      costing_options: { transit: { use_bus: 0.8, use_rail: 0.8 } },
    });
  });

  it.each([
    ["walking", "pedestrian"],
    ["cycling", "bicycle"],
    ["driving", "auto"],
  ] as const)("maps %s to the %s costing", async (mode, costing) => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockImplementation(() =>
        Promise.resolve(Response.json(valhallaPedestrianFixture)),
      );
    const provider = new ValhallaRoutingProvider(settings, fetchImpl);

    const route = await provider.route({
      mode,
      waypoints: madridWaypoints,
      includeGeometry: true,
    });

    const body = JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body)) as {
      costing: string;
      date_time?: unknown;
    };
    expect(body.costing).toBe(costing);
    expect(body.date_time).toBeUndefined();
    expect(route.geometry?.coordinates).toHaveLength(2);
  });

  it("maps HTTP 429 to rate-limited", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response("slow", { status: 429 }));
    const provider = new ValhallaRoutingProvider(settings, fetchImpl);

    await expect(
      provider.routeWalking({ waypoints: madridWaypoints }),
    ).rejects.toMatchObject({ reason: "rate-limited" });
  });

  it("maps other HTTP failures and network errors to unavailable", async () => {
    const failing = new ValhallaRoutingProvider(
      settings,
      vi
        .fn<typeof fetch>()
        .mockResolvedValue(new Response("boom", { status: 500 })),
    );
    const offline = new ValhallaRoutingProvider(
      settings,
      vi.fn<typeof fetch>().mockRejectedValue(new TypeError("offline")),
    );

    await expect(
      failing.routeWalking({ waypoints: madridWaypoints }),
    ).rejects.toMatchObject({ reason: "unavailable" });
    await expect(
      offline.routeWalking({ waypoints: madridWaypoints }),
    ).rejects.toMatchObject({ reason: "unavailable" });
  });

  it("maps a non-JSON body to malformed", async () => {
    const provider = new ValhallaRoutingProvider(
      settings,
      vi.fn<typeof fetch>().mockResolvedValue(new Response("<html>")),
    );

    await expect(
      provider.routeWalking({ waypoints: madridWaypoints }),
    ).rejects.toMatchObject({ reason: "malformed" });
  });
});
