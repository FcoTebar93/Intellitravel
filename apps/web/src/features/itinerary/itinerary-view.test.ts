import { describe, expect, it } from "vitest";
import type { Itinerary, ItineraryDay } from "@travelmind/contracts";
import {
  collectModeLines,
  collectWalkingLines,
  DAY_ROUTE_COLORS,
  formatDurationMinutes,
  formatModeEstimates,
  formatModeTravel,
  routeColorForDay,
  sumDayModeTravelSeconds,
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

describe("formatModeTravel", () => {
  it("devuelve solo el tiempo del modo elegido", () => {
    const estimates = {
      walking: available(720),
      cycling: available(240),
      driving: notAvailable,
      transit: available(1200),
    };
    expect(formatModeTravel(estimates, "cycling")).toBe("4 min");
    expect(formatModeTravel(estimates, "driving")).toBe("N/D");
  });
});

describe("sumDayModeTravelSeconds", () => {
  it("suma los tramos entre paradas del modo elegido", () => {
    const stopA = "11111111-1111-4111-8111-111111111111";
    const stopB = "22222222-2222-4222-8222-222222222222";
    const stopC = "33333333-3333-4333-8333-333333333333";
    const day = {
      stops: [{ id: stopA }, { id: stopB }, { id: stopC }],
      segments: [
        {
          fromStopId: stopA,
          toStopId: stopB,
          estimates: {
            walking: available(600),
            cycling: available(180),
            driving: available(120),
            transit: notAvailable,
          },
        },
        {
          fromStopId: stopB,
          toStopId: stopC,
          estimates: {
            walking: available(300),
            cycling: available(90),
            driving: available(60),
            transit: notAvailable,
          },
        },
      ],
    } as ItineraryDay;

    expect(sumDayModeTravelSeconds(day, "walking")).toBe(900);
    expect(sumDayModeTravelSeconds(day, "cycling")).toBe(270);
    expect(sumDayModeTravelSeconds(day, "transit")).toBeNull();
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

  it("filtra las geometrías del día seleccionado", () => {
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
          ],
        },
      ],
    } as Itinerary;

    expect(collectWalkingLines(itinerary, 2)).toEqual([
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

describe("collectModeLines", () => {
  it("elige la polilínea del modo pedido", () => {
    const walking = {
      type: "LineString" as const,
      coordinates: [
        [0, 0],
        [1, 1],
      ] as [number, number][],
    };
    const cycling = {
      type: "LineString" as const,
      coordinates: [
        [0, 0],
        [2, 2],
      ] as [number, number][],
    };
    const itinerary = {
      days: [
        {
          dayNumber: 1,
          segments: [
            {
              geometry: walking,
              geometries: {
                walking,
                cycling,
                driving: null,
                transit: null,
              },
            },
          ],
        },
      ],
    } as Itinerary;

    expect(collectModeLines(itinerary, "cycling", 1)).toEqual([
      { dayNumber: 1, geometry: cycling },
    ]);
    expect(collectModeLines(itinerary, "driving", 1)).toEqual([]);
  });
});
