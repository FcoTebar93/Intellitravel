import { describe, expect, it } from "vitest";
import { mapTilerKeyFromStyleUrl } from "./map-3d-enhancements.js";

describe("mapTilerKeyFromStyleUrl", () => {
  it("reads the key query param from a MapTiler style URL", () => {
    expect(
      mapTilerKeyFromStyleUrl(
        "https://api.maptiler.com/maps/streets-v4/style.json?key=abc123",
      ),
    ).toBe("abc123");
  });

  it("returns null when the key is missing", () => {
    expect(
      mapTilerKeyFromStyleUrl(
        "https://api.maptiler.com/maps/streets-v4/style.json",
      ),
    ).toBeNull();
  });
});
