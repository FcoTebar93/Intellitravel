import type { RouteRequest, RouteResponse } from "@intellitravel/contracts";
import { describe, expect, it, vi } from "vitest";
import { buildItineraryFixture, buildPlace } from "../itineraries.testing.js";
import {
  RoutingRequestError,
  type RoutingProvider,
} from "../../routing/routing-provider.js";
import { CompareRouteOrder } from "./compare-route-order.js";

const a = buildPlace("a", { name: "Parada A", latitude: 35 });
const b = buildPlace("b", { name: "Parada B", latitude: 35.01 });

function response(seconds: number | null): RouteResponse {
  return {
    provider: "mock",
    mode: "walking",
    distanceMeters: seconds === null ? null : seconds * 1.25,
    durationSeconds: seconds,
    geometry: null,
    isEstimate: true,
    transitSummary: null,
  };
}

function provider(
  route: (input: RouteRequest) => Promise<RouteResponse>,
): RoutingProvider {
  return {
    provider: "mock",
    route,
    routeWalking: () => Promise.reject(new RoutingRequestError("unavailable")),
  };
}

describe("CompareRouteOrder", () => {
  const itinerary = buildItineraryFixture({
    days: [{ dayNumber: 1, places: [a, b], walkingSeconds: [600] }],
  });

  it("uses the persisted time forward and asks the router only for the reverse", async () => {
    const route = vi.fn<(input: RouteRequest) => Promise<RouteResponse>>(() =>
      Promise.resolve(response(900)),
    );
    const result = await new CompareRouteOrder(provider(route)).execute({
      itinerary,
      dayNumber: 1,
      positionA: 1,
      positionB: 2,
      mode: "walking",
    });

    expect(route).toHaveBeenCalledOnce();
    expect(route.mock.calls[0]?.[0].waypoints[0]?.latitude).toBe(b.latitude);
    expect(result).toMatchObject({
      kind: "compared",
      comparison: {
        forward: { minutes: 10, source: "persisted" },
        backward: { minutes: 15, source: "routing" },
        faster: "forward",
        differenceMinutes: 5,
      },
    });
  });

  it("does not invent a time when the router cannot answer", async () => {
    const result = await new CompareRouteOrder(
      provider(() => Promise.reject(new RoutingRequestError("unavailable"))),
    ).execute({
      itinerary,
      dayNumber: 1,
      positionA: 1,
      positionB: 2,
      mode: "walking",
    });

    expect(result).toMatchObject({
      kind: "compared",
      comparison: {
        forward: { minutes: 10 },
        backward: { minutes: null, meters: null, source: "unavailable" },
        faster: "unknown",
        differenceMinutes: null,
      },
    });
  });

  it("treats a null duration as unavailable and reports equal times", async () => {
    const nothing = await new CompareRouteOrder(
      provider(() => Promise.resolve(response(null))),
    ).execute({
      itinerary,
      dayNumber: 1,
      positionA: 1,
      positionB: 2,
      mode: "walking",
    });
    expect(nothing).toMatchObject({
      comparison: { backward: { source: "unavailable" }, faster: "unknown" },
    });

    const same = await new CompareRouteOrder(
      provider(() => Promise.resolve(response(600))),
    ).execute({
      itinerary,
      dayNumber: 1,
      positionA: 1,
      positionB: 2,
      mode: "walking",
    });
    expect(same).toMatchObject({ comparison: { faster: "same" } });
  });

  it("rejects unknown days, identical positions and missing stops", async () => {
    const compare = new CompareRouteOrder(
      provider(() => Promise.resolve(response(60))),
    );
    const base = { itinerary, mode: "walking" as const };

    expect(
      await compare.execute({
        ...base,
        dayNumber: 9,
        positionA: 1,
        positionB: 2,
      }),
    ).toMatchObject({ kind: "invalid" });
    expect(
      await compare.execute({
        ...base,
        dayNumber: 1,
        positionA: 1,
        positionB: 1,
      }),
    ).toMatchObject({ kind: "invalid" });
    expect(
      await compare.execute({
        ...base,
        dayNumber: 1,
        positionA: 1,
        positionB: 7,
      }),
    ).toMatchObject({ kind: "invalid" });
  });
});
