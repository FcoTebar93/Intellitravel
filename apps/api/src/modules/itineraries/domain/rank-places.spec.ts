import { describe, expect, it } from "vitest";
import { buildPlace, testCenter } from "../itineraries.testing.js";
import { rankPlacesByInterests } from "./rank-places.js";

describe("rankPlacesByInterests", () => {
  it("ranks categories earlier in the priority list first", () => {
    const museum = buildPlace("node:1", { category: "museum", name: "A" });
    const park = buildPlace("node:2", { category: "park", name: "B" });

    const ranked = rankPlacesByInterests([park, museum], {
      interests: ["museos", "parques"],
      categories: ["museum", "park"],
      center: null,
    });

    expect(ranked.map((entry) => entry.place.id)).toEqual([museum.id, park.id]);
    expect(ranked[0]?.matchedInterest).toBe("museos");
    expect(ranked[1]?.matchedInterest).toBe("parques");
  });

  it("boosts text matches in names and tags", () => {
    const plain = buildPlace("node:1", { category: "temple", name: "Plain" });
    const buddhist = buildPlace("node:2", {
      category: "temple",
      name: "Hall",
      tags: ["religion=buddhist"],
    });

    const ranked = rankPlacesByInterests([plain, buddhist], {
      interests: ["Buddhism"],
      categories: ["temple"],
      center: null,
    });

    expect(ranked[0]?.place.id).toBe(buddhist.id);
    expect(ranked[0]?.score).toBeGreaterThan(ranked[1]?.score ?? 0);
  });

  it("uses extra terms for text matching without changing categories", () => {
    const castle = buildPlace("node:1", { category: "other", name: "Castle" });
    const other = buildPlace("node:2", { category: "other", name: "Zoo" });

    const ranked = rankPlacesByInterests([other, castle], {
      interests: ["anything"],
      categories: [],
      extraTerms: ["Sengoku castle"],
      center: null,
    });

    expect(ranked[0]?.place.id).toBe(castle.id);
    expect(ranked[1]?.matchedInterest).toBeNull();
  });

  it("prefers recognized landmarks over nearer anonymous places", () => {
    const near = buildPlace("node:1", {
      name: "Local Gallery",
      latitude: testCenter.latitude,
      longitude: testCenter.longitude,
    });
    const farNational = buildPlace("node:2", {
      name: "National Museum",
      latitude: testCenter.latitude + 0.05,
      wikipediaUrl: "https://es.wikipedia.org/wiki/National_Museum",
    });

    const ranked = rankPlacesByInterests([near, farNational], {
      interests: ["museums"],
      categories: ["museum"],
      center: testCenter,
    });

    expect(ranked.map((entry) => entry.place.id)).toEqual([
      farNational.id,
      near.id,
    ]);
  });

  it("boosts wikipedia, website and landmark names", () => {
    const plain = buildPlace("node:1", { name: "Small Museum" });
    const known = buildPlace("node:2", {
      name: "Kyoto National Museum",
      wikipediaUrl: "https://es.wikipedia.org/wiki/Kyoto_National_Museum",
      website: "https://www.kyohaku.go.jp/",
    });

    const ranked = rankPlacesByInterests([plain, known], {
      interests: ["museums"],
      categories: ["museum"],
      center: null,
    });

    expect(ranked[0]?.place.id).toBe(known.id);
    expect(ranked[0]?.score).toBeGreaterThan(ranked[1]?.score ?? 0);
  });

  it("boosts earlier provider results when useProviderOrder is set", () => {
    const first = buildPlace("node:1", { name: "Alpha Museum" });
    const second = buildPlace("node:2", { name: "Beta Museum" });

    const ranked = rankPlacesByInterests([first, second], {
      interests: ["museums"],
      categories: ["museum"],
      center: null,
      useProviderOrder: true,
    });

    expect(ranked.map((entry) => entry.place.id)).toEqual([
      first.id,
      second.id,
    ]);
    expect(ranked[0]?.score).toBeGreaterThan(ranked[1]?.score ?? 0);
  });

  it("is deterministic regardless of input order", () => {
    const places = ["node:3", "node:1", "node:2"].map((id) =>
      buildPlace(id, { name: "Same" }),
    );
    const criteria = {
      interests: ["museums"],
      categories: ["museum" as const],
      center: null,
    };

    const forward = rankPlacesByInterests(places, criteria);
    const reversed = rankPlacesByInterests([...places].reverse(), criteria);

    expect(forward.map((entry) => entry.place.id)).toEqual(
      reversed.map((entry) => entry.place.id),
    );
  });
});
