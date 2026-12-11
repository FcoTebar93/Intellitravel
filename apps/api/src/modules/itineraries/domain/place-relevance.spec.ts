import { describe, expect, it } from "vitest";
import { buildPlace } from "../itineraries.testing.js";
import {
  filterAndRankSearchPlaces,
  isLikelyIndoorCategory,
  isMegaTouristName,
  isNoisePlace,
  itineraryPlaceExclusions,
  normalizePlaceName,
} from "./place-relevance.js";

describe("place-relevance", () => {
  it("detects rental / prayer-room style noise", () => {
    expect(
      isNoisePlace(
        buildPlace("n1", { name: "Rental Space Choya", category: "temple" }),
      ),
    ).toBe(true);
    expect(
      isNoisePlace(
        buildPlace("n2", { name: "Prayer room@Mabrur", category: "temple" }),
      ),
    ).toBe(true);
    expect(
      isNoisePlace(buildPlace("n3", { name: "Kodai-ji", category: "temple" })),
    ).toBe(false);
  });

  it("excludes itinerary stops by id and folded name", () => {
    const museum = buildPlace("m1", { name: "Kyoto National Museum" });
    const temple = buildPlace("t1", { name: "Kodai-ji" });
    const castle = buildPlace("c1", { name: "Nijo Castle" });
    const exclusions = itineraryPlaceExclusions([
      { placeId: museum.id, name: museum.name },
    ]);

    const ranked = filterAndRankSearchPlaces([museum, temple, castle], {
      question: "¿Qué otros lugares de samuráis debería visitar?",
      excludeIds: exclusions.ids,
      excludeNames: exclusions.names,
    });

    expect(ranked.map((place) => place.name)).toEqual([
      "Nijo Castle",
      "Kodai-ji",
    ]);
  });

  it("prefers castle/samurai names for Sengoku questions", () => {
    const art = buildPlace("a1", {
      name: "Museo Municipal de Arte de Kioto",
      category: "museum",
    });
    const castle = buildPlace("c1", {
      name: "Nijo Castle",
      category: "museum",
    });
    const ranked = filterAndRankSearchPlaces([art, castle], {
      question:
        "Me interesa la historia de los samuráis y el período Sengoku. ¿Qué lugares visitar?",
    });
    expect(ranked[0]?.name).toBe("Nijo Castle");
  });

  it("drops mega-tourist names for «menos turístico» ranking", () => {
    expect(isMegaTouristName("Kyoto National Museum")).toBe(true);
    const national = buildPlace("m1", { name: "Kyoto National Museum" });
    const quiet = buildPlace("t1", { name: "Kodai-ji", category: "temple" });
    const ranked = filterAndRankSearchPlaces([national, quiet], {
      question:
        "¿Un lugar menos turístico de Kioto relacionado con su historia?",
    });
    expect(ranked[0]?.name).toBe("Kodai-ji");
  });

  it("filters non-temple religion when asking for temples", () => {
    const church = buildPlace("x1", {
      name: "The Salvation Army Kyoto Corps",
      category: "temple",
    });
    const temple = buildPlace("t1", {
      name: "Sanjusangen-do",
      category: "temple",
    });
    const ranked = filterAndRankSearchPlaces([church, temple], {
      question: "¿Hay algún templo cerca de Kiyomizu-dera?",
      anchorPlaceId: null,
    });
    expect(ranked.map((place) => place.name)).toEqual(["Sanjusangen-do"]);
  });

  it("penalizes generic art museums for Sengoku recommendations", () => {
    const art = buildPlace("a1", {
      name: "Museo Municipal de Arte de Kioto",
      category: "museum",
    });
    const temple = buildPlace("t1", {
      name: "Sanjusangen-do",
      category: "temple",
    });
    const ranked = filterAndRankSearchPlaces([art, temple], {
      question: "Lugares relacionados con samuráis y Sengoku",
    });
    expect(ranked[0]?.name).toBe("Sanjusangen-do");
  });

  it("classifies indoor categories for rain heuristics", () => {
    expect(isLikelyIndoorCategory("museum")).toBe(true);
    expect(isLikelyIndoorCategory("temple")).toBe(false);
  });

  it("normalizes names for exclusion matching", () => {
    expect(normalizePlaceName("Kiyomizu-dera")).toBe(
      normalizePlaceName("KIYOMIZU-DERA"),
    );
  });
});
