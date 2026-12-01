import { describe, expect, it } from "vitest";
import {
  formatDurationMinutes,
  formatModeEstimates,
} from "./itinerary-view.js";

const available = (durationSeconds: number) => ({
  distanceMeters: 100,
  durationSeconds,
  available: true,
});

describe("formatDurationMinutes", () => {
  it("redondea a minutos y no muestra 0 para duraciones positivas", () => {
    expect(formatDurationMinutes(720)).toBe("12 min");
    expect(formatDurationMinutes(10)).toBe("1 min");
    expect(formatDurationMinutes(0)).toBe("0 min");
  });
});

describe("formatModeEstimates", () => {
  it("muestra los tres modos disponibles", () => {
    expect(
      formatModeEstimates({
        walking: available(720),
        cycling: available(240),
        driving: available(120),
      }),
    ).toBe("A pie 12 min · Bici 4 min · Coche 2 min");
  });

  it("marca como N/D los modos no disponibles o sin duración", () => {
    expect(
      formatModeEstimates({
        walking: available(720),
        cycling: {
          distanceMeters: null,
          durationSeconds: null,
          available: false,
        },
        driving: { distanceMeters: 5, durationSeconds: null, available: true },
      }),
    ).toBe("A pie 12 min · Bici N/D · Coche N/D");
  });
});
