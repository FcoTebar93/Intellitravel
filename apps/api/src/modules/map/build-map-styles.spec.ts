import { describe, expect, it } from "vitest";
import { buildMapConfig, buildMapStyles } from "./build-map-styles.js";

describe("buildMapStyles", () => {
  it("keeps a non-MapTiler URL as a single traditional style", () => {
    const styles = buildMapStyles("https://example.com/custom/style.json");
    expect(styles).toEqual([
      {
        id: "traditional",
        label: "Tradicional",
        styleUrl: "https://example.com/custom/style.json",
        pitch: 0,
        bearing: 0,
        buildings3d: false,
        terrain: false,
        tilesRootUrl: null,
        renderer: "maplibre",
      },
    ]);
  });

  it("derives topographic and 3D MapTiler presets from MAP_STYLE_URL", () => {
    const base =
      "https://api.maptiler.com/maps/streets-v4-pastel/style.json?key=test-key";
    const styles = buildMapStyles(base);
    expect(styles.map((s) => s.id)).toEqual([
      "traditional",
      "topographic",
      "three_d",
    ]);
    expect(styles[0]?.styleUrl).toBe(base);
    expect(styles[1]?.styleUrl).toContain("/maps/outdoor-v4/");
    expect(styles[1]?.styleUrl).toContain("key=test-key");
    expect(styles[1]?.terrain).toBe(true);
    expect(styles[2]?.styleUrl).toContain("/maps/streets-v4/");
    expect(styles[2]?.pitch).toBe(55);
    expect(styles[2]?.buildings3d).toBe(true);
    expect(styles[2]?.terrain).toBe(true);
  });

  it("appends Google photorealistic when an API key is present", () => {
    const styles = buildMapStyles(
      "https://example.com/style.json",
      "google-test-key",
    );
    expect(styles.map((s) => s.id)).toEqual(["traditional", "photorealistic"]);
    const photo = styles[1];
    expect(photo?.renderer).toBe("cesium_photorealistic");
    expect(photo?.tilesRootUrl).toContain(
      "tile.googleapis.com/v1/3dtiles/root.json",
    );
    expect(photo?.tilesRootUrl).toContain("key=google-test-key");
    expect(photo?.styleUrl).toBeNull();
  });

  it("can expose photorealistic alone when MAP_STYLE_URL is missing", () => {
    const styles = buildMapStyles(null, "only-google");
    expect(styles).toHaveLength(1);
    expect(styles[0]?.id).toBe("photorealistic");
  });
});

describe("buildMapConfig", () => {
  it("returns empty styles when MAP_STYLE_URL and Google key are null", () => {
    expect(buildMapConfig(null, "attr")).toEqual({
      styleUrl: null,
      styles: [],
      attribution: "attr",
    });
  });
});
