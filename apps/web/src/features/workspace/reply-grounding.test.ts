import { describe, expect, it } from "vitest";
import {
  groundingChrome,
  inferReplyGrounding,
  segmentReplyText,
} from "./reply-grounding.js";

describe("inferReplyGrounding", () => {
  it("marks replies with linked sources as sourced", () => {
    expect(
      inferReplyGrounding("Kiyomizu-dera es un templo.", [
        { label: "Wikipedia", url: "https://es.wikipedia.org/wiki/Kiyomizu" },
      ]),
    ).toBe("sourced");
  });

  it("prefers estimated when «No verificado» appears, even with sources", () => {
    expect(
      inferReplyGrounding(
        "Día 1: ~180 min. No verificado: horarios de apertura.",
        [{ label: "Datos del itinerario.", url: null }],
      ),
    ).toBe("estimated");
  });

  it("uses trip_data for itinerary-only attribution", () => {
    expect(
      inferReplyGrounding("Tu día 1 tiene 2 paradas.", [
        { label: "Datos del itinerario.", url: null },
      ]),
    ).toBe("trip_data");
  });

  it("falls back to general without sources", () => {
    expect(inferReplyGrounding("Puedo ayudarte a planificar.", [])).toBe(
      "general",
    );
  });
});

describe("segmentReplyText", () => {
  it("isolates «No verificado» clauses", () => {
    const segments = segmentReplyText(
      "Día 1 ok. No verificado: horarios de apertura de Kiyomizu. Fin.",
    );
    expect(segments).toEqual([
      { kind: "text", value: "Día 1 ok. " },
      {
        kind: "unverified",
        value: "No verificado: horarios de apertura de Kiyomizu.",
      },
      { kind: "text", value: " Fin." },
    ]);
  });

  it("returns a single text segment when there is no cue", () => {
    expect(segmentReplyText("Solo explicación.")).toEqual([
      { kind: "text", value: "Solo explicación." },
    ]);
  });
});

describe("groundingChrome", () => {
  it("exposes distinct labels for each kind", () => {
    expect(groundingChrome("sourced").label).toMatch(/fuente/i);
    expect(groundingChrome("estimated").label).toMatch(/no verificados/i);
    expect(groundingChrome("trip_data").label).toMatch(/viaje/i);
    expect(groundingChrome("general").label).toMatch(/Explicación/i);
  });
});
