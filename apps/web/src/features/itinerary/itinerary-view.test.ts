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
  const stop = (
    id: string,
    latitude: number,
    longitude: number,
  ) => ({
    id,
    place: { latitude, longitude },
  });

  it("conserva el día de cada geometría", () => {
    const a = stop("11111111-1111-4111-8111-111111111111", 0, 0);
    const b = stop("22222222-2222-4222-8222-222222222222", 1, 1);
    const c = stop("33333333-3333-4333-8333-333333333333", 2, 2);
    const d = stop("44444444-4444-4444-8444-444444444444", 3, 3);
    const itinerary = {
      days: [
        {
          dayNumber: 1,
          stops: [a, b],
          segments: [
            {
              fromStopId: a.id,
              toStopId: b.id,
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
          stops: [c, d],
          segments: [
            {
              fromStopId: c.id,
              toStopId: d.id,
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
    const a = stop("11111111-1111-4111-8111-111111111111", 0, 0);
    const b = stop("22222222-2222-4222-8222-222222222222", 1, 1);
    const c = stop("33333333-3333-4333-8333-333333333333", 2, 2);
    const d = stop("44444444-4444-4444-8444-444444444444", 3, 3);
    const itinerary = {
      days: [
        {
          dayNumber: 1,
          stops: [a, b],
          segments: [
            {
              fromStopId: a.id,
              toStopId: b.id,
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
          stops: [c, d],
          segments: [
            {
              fromStopId: c.id,
              toStopId: d.id,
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
  it("elige la polilínea del modo pedido y usa línea recta si falta", () => {
    const stopA = {
      id: "11111111-1111-4111-8111-111111111111",
      place: { latitude: 40.4, longitude: -3.7 },
    };
    const stopB = {
      id: "22222222-2222-4222-8222-222222222222",
      place: { latitude: 40.41, longitude: -3.71 },
    };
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
          stops: [stopA, stopB],
          segments: [
            {
              fromStopId: stopA.id,
              toStopId: stopB.id,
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
    expect(collectModeLines(itinerary, "driving", 1)).toEqual([
      {
        dayNumber: 1,
        isFallback: true,
        geometry: {
          type: "LineString",
          coordinates: [
            [-3.7, 40.4],
            [-3.71, 40.41],
          ],
        },
      },
    ]);
  });
});
