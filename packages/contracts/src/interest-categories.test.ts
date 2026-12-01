import { describe, expect, it } from "vitest";
import { categoriesFromInterests } from "./interest-categories.js";

describe("categoriesFromInterests", () => {
  it("maps Spanish trip interests to place categories", () => {
    expect(
      categoriesFromInterests(["Restaurantes", "fiesta", "museos"]),
    ).toEqual(["restaurant", "nightlife", "museum"]);
  });

  it("returns an empty list when nothing matches", () => {
    expect(categoriesFromInterests(["relax"])).toEqual([]);
  });
});
