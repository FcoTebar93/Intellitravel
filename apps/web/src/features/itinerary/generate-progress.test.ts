import { describe, expect, it } from "vitest";
import {
  generateFailureMessage,
  generateProgressLabel,
} from "./generate-progress.js";

describe("generateProgressLabel", () => {
  it("advances through stages by elapsed time", () => {
    expect(generateProgressLabel(0)).toMatch(/lugares/i);
    expect(generateProgressLabel(8_000)).toMatch(/asistente/i);
    expect(generateProgressLabel(25_000)).toMatch(/trayectos/i);
    expect(generateProgressLabel(60_000)).toMatch(/lentos/i);
  });
});

describe("generateFailureMessage", () => {
  it("maps provider codes to Spanish copy", () => {
    expect(generateFailureMessage("PROVIDER_UNAVAILABLE")).toMatch(/lugares/i);
    expect(generateFailureMessage("ITINERARY_VALIDATION_FAILED")).toMatch(
      /itinerario/i,
    );
    expect(generateFailureMessage(undefined)).toMatch(/Inténtalo/i);
  });
});
