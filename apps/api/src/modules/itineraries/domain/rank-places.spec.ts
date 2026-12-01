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

  it("prefers closer places when relevance ties", () => {
    const near = buildPlace("node:1", { name: "Near" });
    const far = buildPlace("node:2", {
      name: "Far",
      latitude: testCenter.latitude + 0.03,
    });

    const ranked = rankPlacesByInterests([far, near], {
      interests: ["museums"],
      categories: ["museum"],
      center: testCenter,
    });

    expect(ranked.map((entry) => entry.place.id)).toEqual([near.id, far.id]);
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
