import { describe, expect, it } from "vitest";
import type { Itinerary } from "@travelmind/contracts";
import {
  collectWalkingLines,
  DAY_ROUTE_COLORS,
  formatDurationMinutes,
  formatModeEstimates,
  routeColorForDay,
} from "./itinerary-view.js";

const available = (durationSeconds: number) => ({
  distanceMeters: 100,
  durationSeconds,
  available: true,
});

const notAvailable = {
  distanceMeters: null,
  durationSeconds: null,
  available: false,
};

describe("formatDurationMinutes", () => {
  it("redondea a minutos y no muestra 0 para duraciones positivas", () => {
    expect(formatDurationMinutes(720)).toBe("12 min");
    expect(formatDurationMinutes(10)).toBe("1 min");
    expect(formatDurationMinutes(0)).toBe("0 min");
  });
});

describe("formatModeEstimates", () => {
  it("muestra los cuatro modos disponibles", () => {
    expect(
      formatModeEstimates({
        walking: available(720),
        cycling: available(240),
        driving: available(120),
        transit: available(1200),
      }),
    ).toBe("A pie 12 min · Bici 4 min · Coche 2 min · Transporte 20 min");
  });

  it("marca como N/D los modos no disponibles o sin duración", () => {
    expect(
      formatModeEstimates({
        walking: available(720),
        cycling: notAvailable,
        driving: { distanceMeters: 5, durationSeconds: null, available: true },
        transit: notAvailable,
      }),
    ).toBe("A pie 12 min · Bici N/D · Coche N/D · Transporte N/D");
  });
});

describe("routeColorForDay", () => {
  it("asigna un color estable por número de día", () => {
    expect(routeColorForDay(1)).toBe(DAY_ROUTE_COLORS[0]);
    expect(routeColorForDay(2)).toBe(DAY_ROUTE_COLORS[1]);
    expect(routeColorForDay(8)).toBe(DAY_ROUTE_COLORS[0]);
  });
});

describe("collectWalkingLines", () => {
  it("conserva el día de cada geometría", () => {
    const itinerary = {
      days: [
        {
          dayNumber: 1,
          segments: [
            {
              geometry: {
                type: "LineString",
                coordinates: [
                  [0, 0],
                  [1, 1],
                ],
              },
            },
          ],
        },
        {
          dayNumber: 2,
          segments: [
            {
              geometry: {
                type: "LineString",
                coordinates: [
                  [2, 2],
                  [3, 3],
                ],
              },
            },
            { geometry: null },
          ],
        },
      ],
    } as Itinerary;

    expect(collectWalkingLines(itinerary)).toEqual([
      {
        dayNumber: 1,
        geometry: {
          type: "LineString",
          coordinates: [
            [0, 0],
            [1, 1],
          ],
        },
      },
      {
        dayNumber: 2,
        geometry: {
          type: "LineString",
          coordinates: [
            [2, 2],
            [3, 3],
          ],
        },
      },
    ]);
  });
});
