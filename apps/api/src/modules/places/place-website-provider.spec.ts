import { describe, expect, it, vi } from "vitest";
import {
  HttpPlaceWebsiteProvider,
  MockPlaceWebsiteProvider,
  type PlaceWebsiteFetch,
  resolveFetchableWebsiteUrl,
  safePublicHttpsUrl,
  websiteLabel,
} from "./place-website-provider.js";

describe("safePublicHttpsUrl / resolveFetchableWebsiteUrl", () => {
  it("accepts public https URLs", () => {
    expect(safePublicHttpsUrl("https://www.example.com/path")?.hostname).toBe(
      "www.example.com",
    );
  });

  it("upgrades http to https for fetchable websites", () => {
    expect(
      resolveFetchableWebsiteUrl(
        "http://kyotocity-kyocera.museum/",
      )?.toString(),
    ).toBe("https://kyotocity-kyocera.museum/");
    expect(safePublicHttpsUrl("http://www.example.com")).toBeNull();
  });

  it("rejects localhost, credentials and private IPs", () => {
    expect(resolveFetchableWebsiteUrl("https://localhost/x")).toBeNull();
    expect(resolveFetchableWebsiteUrl("http://127.0.0.1/")).toBeNull();
    expect(
      resolveFetchableWebsiteUrl("https://user:pass@example.com"),
    ).toBeNull();
    expect(safePublicHttpsUrl("https://192.168.1.1/")).toBeNull();
    expect(safePublicHttpsUrl("https://10.0.0.2/")).toBeNull();
  });
});

describe("MockPlaceWebsiteProvider", () => {
  it("returns a fixture extract for a known website only", async () => {
    const provider = new MockPlaceWebsiteProvider();
    await expect(
      provider.fetchWebsitePage(
        "https://www.kiyomizudera.or.jp/",
        "Kiyomizu-dera",
      ),
    ).resolves.toMatchObject({
      sourceLabel: websiteLabel("Kiyomizu-dera"),
      extract: expect.stringContaining("Kiyomizu-dera"),
    });
    await expect(
      provider.fetchWebsitePage("https://www.example.com/", "Example"),
    ).resolves.toBeNull();
  });
});

describe("HttpPlaceWebsiteProvider", () => {
  it("fetches the place website and strips HTML", async () => {
    const fetchImpl = vi.fn<PlaceWebsiteFetch>(() =>
      Promise.resolve({
        ok: true,
        status: 200,
        url: "https://www.example.com/",
        text: () =>
          Promise.resolve(
            "<html><body><main>Welcome to the temple visitor guide page.</main></body></html>",
          ),
      }),
    );
    const provider = new HttpPlaceWebsiteProvider(
      { userAgent: "Test/1.0", minIntervalMs: 0 },
      fetchImpl,
    );

    const result = await provider.fetchWebsitePage(
      "https://www.example.com/",
      "Example Temple",
    );
    expect(result).toEqual({
      extract: "Welcome to the temple visitor guide page.",
      sourceUrl: "https://www.example.com/",
      sourceLabel: "Sitio web (Example Temple)",
    });
    await provider.fetchWebsitePage(
      "https://www.example.com/",
      "Example Temple",
    );
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("returns null for unsafe URLs, HTTP errors and cross-host redirects", async () => {
    const provider = new HttpPlaceWebsiteProvider(
      { userAgent: "Test/1.0", minIntervalMs: 0 },
      () =>
        Promise.resolve({
          ok: true,
          status: 200,
          url: "https://evil.example/",
          text: () => Promise.resolve("<p>stolen</p>"),
        }),
    );
    await expect(
      provider.fetchWebsitePage("https://127.0.0.1/", "X"),
    ).resolves.toBeNull();
    await expect(
      provider.fetchWebsitePage("https://www.example.com/", "X"),
    ).resolves.toBeNull();
  });

  it("fetches http websites after upgrading to https", async () => {
    const fetchImpl = vi.fn<PlaceWebsiteFetch>((input) => {
      expect(input).toBe("https://kyotocity-kyocera.museum/");
      return Promise.resolve({
        ok: true,
        status: 200,
        url: "https://kyotocity-kyocera.museum/",
        text: () =>
          Promise.resolve(
            "<html><body><main>Kyoto City Kyocera Museum of Art visitor information page.</main></body></html>",
          ),
      });
    });
    const provider = new HttpPlaceWebsiteProvider(
      { userAgent: "Test/1.0", minIntervalMs: 0 },
      fetchImpl,
    );

    await expect(
      provider.fetchWebsitePage(
        "http://kyotocity-kyocera.museum/",
        "Municipal",
      ),
    ).resolves.toMatchObject({
      sourceUrl: "https://kyotocity-kyocera.museum/",
      extract: expect.stringContaining("Kyoto City Kyocera"),
    });
  });
});
