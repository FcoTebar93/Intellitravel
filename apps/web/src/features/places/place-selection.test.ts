import type { Itinerary, Place } from "@intellitravel/contracts";
import { describe, expect, it } from "vitest";
import {
  askAboutPlaceText,
  httpLink,
  resolveSelectablePlace,
  truncateExtract,
  visibleTags,
} from "./place-selection.js";

const placeId = "6b9f1c0e-1a2b-4c3d-8e9f-0a1b2c3d4e5f";
const otherId = "7c0a2d1f-2b3c-4d4e-9fa0-1b2c3d4e5f60";

const place: Place = {
  id: placeId,
  provider: "mock",
  providerPlaceId: "node:1",
  name: "Museo",
  category: "museum",
  tags: ["tourism=museum"],
  latitude: 39.47,
  longitude: -0.37,
  address: "Calle 1",
  website: null,
  wikipediaUrl: null,
  sourceUrl: "https://www.openstreetmap.org/node/1",
  attribution: "OSM",
  lastFetchedAt: "2026-01-01T00:00:00.000Z",
};

const itinerary = {
  updatedAt: "2026-02-02T00:00:00.000Z",
  days: [
    {
      stops: [
        {
          placeId: otherId,
          place: {
            id: otherId,
            provider: "mock",
            providerPlaceId: "node:2",
            name: "Templo",
            category: "temple",
            latitude: 1,
            longitude: 2,
            address: "Calle del templo",
            sourceUrl: null,
          },
        },
      ],
    },
  ],
} as unknown as Itinerary;

describe("resolveSelectablePlace", () => {
  it("prefiere el lugar completo de la búsqueda", () => {
    expect(resolveSelectablePlace(placeId, [place], itinerary)).toBe(place);
  });

  it("sintetiza un lugar mínimo desde la parada del itinerario", () => {
    const resolved = resolveSelectablePlace(otherId, [place], itinerary);

    expect(resolved).toMatchObject({
      id: otherId,
      name: "Templo",
      category: "temple",
      address: "Calle del templo",
      tags: [],
      wikipediaUrl: null,
      lastFetchedAt: "2026-02-02T00:00:00.000Z",
    });
  });

  it("devuelve null si el id no existe", () => {
    expect(resolveSelectablePlace("x", [place], null)).toBeNull();
  });
});

describe("helpers de la tarjeta", () => {
  it("limita las etiquetas visibles", () => {
    expect(visibleTags(["a", "b", "c", "d", "e", "f", "g"])).toHaveLength(5);
  });

  it("recorta extractos largos sin partir palabras", () => {
    expect(truncateExtract("  corto  ")).toBe("corto");
    const text = `${"palabra ".repeat(200)}final`;
    const result = truncateExtract(text, 50);
    expect(result.length).toBeLessThanOrEqual(51);
    expect(result.endsWith("…")).toBe(true);
    expect(result).not.toMatch(/palab…$/);
  });

  it("solo acepta enlaces http(s)", () => {
    expect(httpLink("https://es.wikipedia.org/wiki/X")).toBe(
      "https://es.wikipedia.org/wiki/X",
    );
    expect(httpLink("javascript:alert(1)")).toBeNull();
    expect(httpLink("no es url")).toBeNull();
    expect(httpLink(null)).toBeNull();
  });

  it("compone la pregunta para el asistente", () => {
    expect(askAboutPlaceText("Kiyomizu-dera")).toBe(
      "Cuéntame sobre Kiyomizu-dera",
    );
  });
});
