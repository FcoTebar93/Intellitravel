import { Inject, Injectable } from "@nestjs/common";
import type { Itinerary, TravelMode } from "@intellitravel/contracts";
import { ROUTING_PROVIDER } from "../../routing/routing.tokens.js";
import type { RoutingProvider } from "../../routing/routing-provider.js";

export type RouteLegSource = "persisted" | "routing" | "unavailable";

export interface RouteDirection {
  /** `null` when neither the stored itinerary nor the router has a time. */
  minutes: number | null;
  meters: number | null;
  source: RouteLegSource;
  /** True when the provider labels the figure as an estimate. */
  isEstimate: boolean;
}

export interface RouteOrderComparison {
  dayNumber: number;
  mode: TravelMode;
  from: { position: number; name: string };
  to: { position: number; name: string };
  forward: RouteDirection;
  backward: RouteDirection;
  faster: "forward" | "backward" | "same" | "unknown";
  differenceMinutes: number | null;
}

export type CompareRouteOrderResult =
  | { kind: "compared"; comparison: RouteOrderComparison }
  | { kind: "invalid"; reason: string };

const unavailableDirection: RouteDirection = {
  minutes: null,
  meters: null,
  source: "unavailable",
  isEstimate: false,
};

/**
 * Compares travelling from stop A to stop B against B to A, using the
 * persisted segment when the stored order already contains that direction and
 * the routing provider otherwise. A missing time stays missing: it is never
 * filled in with a guess.
 */
@Injectable()
export class CompareRouteOrder {
  constructor(
    @Inject(ROUTING_PROVIDER) private readonly routing: RoutingProvider,
  ) {}

  async execute(input: {
    itinerary: Itinerary;
    dayNumber: number;
    positionA: number;
    positionB: number;
    mode: TravelMode;
  }): Promise<CompareRouteOrderResult> {
    const day = input.itinerary.days.find(
      (item) => item.dayNumber === input.dayNumber,
    );
    if (day === undefined) {
      return {
        kind: "invalid",
        reason: "El día indicado no está en el itinerario.",
      };
    }
    if (input.positionA === input.positionB) {
      return { kind: "invalid", reason: "Hacen falta dos paradas distintas." };
    }
    const stopA = day.stops.find((stop) => stop.position === input.positionA);
    const stopB = day.stops.find((stop) => stop.position === input.positionB);
    if (stopA === undefined || stopB === undefined) {
      return {
        kind: "invalid",
        reason:
          "Alguna de las posiciones indicadas no tiene parada en ese día.",
      };
    }

    const persisted = (fromId: string, toId: string): RouteDirection | null => {
      const segment = day.segments.find(
        (item) => item.fromStopId === fromId && item.toStopId === toId,
      );
      const estimate = segment?.estimates[input.mode];
      if (
        segment === undefined ||
        estimate === undefined ||
        !estimate.available ||
        estimate.durationSeconds === null
      ) {
        return null;
      }
      return {
        minutes: toMinutes(estimate.durationSeconds),
        meters:
          estimate.distanceMeters === null
            ? null
            : Math.round(estimate.distanceMeters),
        source: "persisted",
        isEstimate: segment.isEstimate,
      };
    };

    const forward =
      persisted(stopA.id, stopB.id) ??
      (await this.route(input.mode, stopA.place, stopB.place));
    const backward =
      persisted(stopB.id, stopA.id) ??
      (await this.route(input.mode, stopB.place, stopA.place));

    let faster: RouteOrderComparison["faster"] = "unknown";
    let differenceMinutes: number | null = null;
    if (forward.minutes !== null && backward.minutes !== null) {
      differenceMinutes = Math.abs(forward.minutes - backward.minutes);
      faster =
        forward.minutes === backward.minutes
          ? "same"
          : forward.minutes < backward.minutes
            ? "forward"
            : "backward";
    }

    return {
      kind: "compared",
      comparison: {
        dayNumber: day.dayNumber,
        mode: input.mode,
        from: { position: stopA.position, name: stopA.place.name },
        to: { position: stopB.position, name: stopB.place.name },
        forward,
        backward,
        faster,
        differenceMinutes,
      },
    };
  }

  private async route(
    mode: TravelMode,
    from: { latitude: number; longitude: number },
    to: { latitude: number; longitude: number },
  ): Promise<RouteDirection> {
    try {
      const response = await this.routing.route({
        mode,
        waypoints: [
          { latitude: from.latitude, longitude: from.longitude },
          { latitude: to.latitude, longitude: to.longitude },
        ],
        includeGeometry: false,
      });
      if (response.durationSeconds === null) {
        return unavailableDirection;
      }
      return {
        minutes: toMinutes(response.durationSeconds),
        meters:
          response.distanceMeters === null
            ? null
            : Math.round(response.distanceMeters),
        source: "routing",
        isEstimate: response.isEstimate,
      };
    } catch {
      return unavailableDirection;
    }
  }
}

function toMinutes(seconds: number): number {
  return Math.max(1, Math.ceil(seconds / 60));
}
