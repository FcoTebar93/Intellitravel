import { describe, expect, it, vi } from "vitest";
import {
  buildSearchQuery,
  type FetchLike,
  mapMobileSections,
  mapThumbnail,
  MediawikiWikipediaProvider,
  MockWikipediaProvider,
  parseWikipediaUrl,
  pickOpenSearchUrl,
  resolveSearchLanguages,
  resolveSearchQueries,
  wikipediaTitleMatchesPlace,
} from "./wikipedia-provider.js";

function jsonResponse(body: unknown, ok = true) {
  return { ok, json: () => Promise.resolve(body) };
}

function setup(response: () => ReturnType<typeof jsonResponse>) {
  const fetchImpl = vi.fn<FetchLike>(() => Promise.resolve(response()));
  const provider = new MediawikiWikipediaProvider(
    { userAgent: "Test/1.0", minIntervalMs: 0 },
    fetchImpl,
  );
  return { provider, fetchImpl };
}

describe("MockWikipediaProvider", () => {
  it("returns a fixed extract for known fixture URLs only", async () => {
    const provider = new MockWikipediaProvider();

    const known = await provider.fetchExtract(
      "https://es.wikipedia.org/wiki/Kiyomizu-dera",
    );
    expect(known?.extract).toContain("Kiyomizu-dera");
    expect(
      known?.sections?.some((section) => /arquitectura/i.test(section.title)),
    ).toBe(true);
    await expect(
      provider.fetchExtract("https://es.wikipedia.org/wiki/Desconocido"),
    ).resolves.toBeNull();
  });

  it("resolves known place names without a Wikipedia URL", async () => {
    const provider = new MockWikipediaProvider();
    await expect(
      provider.resolveAndFetch({
        name: "Kiyomizu-dera",
        localityHint: "Kyoto, Japan",
      }),
    ).resolves.toMatchObject({
      canonicalUrl: "https://es.wikipedia.org/wiki/Kiyomizu-dera",
    });
    await expect(
      provider.resolveAndFetch({
        name: "Nishiki Market Restaurant",
        localityHint: "Kyoto",
      }),
    ).resolves.toBeNull();
  });

  it("resolves compact search_topic titles without stealing POI names", async () => {
    const provider = new MockWikipediaProvider();
    await expect(
      provider.resolveAndFetch({
        name: "Período Sengoku",
        localityHint: "Kyoto, Japan",
      }),
    ).resolves.toMatchObject({
      canonicalUrl: "https://es.wikipedia.org/wiki/Per%C3%ADodo_Sengoku",
    });
    await expect(
      provider.resolveAndFetch({
        name: "Nishiki Market",
        localityHint: "Kyoto, Japan",
      }),
    ).resolves.toMatchObject({
      canonicalUrl: "https://es.wikipedia.org/wiki/Mercado_Nishiki",
    });
    await expect(
      provider.resolveAndFetch({
        name: "Nishiki Market Restaurant",
        localityHint: "Kyoto",
      }),
    ).resolves.toBeNull();
  });
});

describe("mapMobileSections", () => {
  it("flattens lead and remaining HTML into plain sections", () => {
    const sections = mapMobileSections({
      lead: {
        sections: [
          {
            id: 0,
            line: "",
            text: "<p>Kiyomizu-dera is a Buddhist temple in Kyoto with a long history.</p>",
          },
        ],
      },
      remaining: {
        sections: [
          {
            id: 1,
            line: "Architecture",
            text: "<p>The main hall stands on a large wooden stage supported by pillars without metal nails.</p>",
          },
        ],
      },
    });
    expect(sections).not.toBeNull();
    expect(sections![0]?.extract).toMatch(/Buddhist temple/i);
    expect(sections!.some((section) => section.title === "Architecture")).toBe(
      true,
    );
  });
});

describe("mapThumbnail", () => {
  it("accepts only HTTPS Wikimedia Commons thumbs", () => {
    expect(
      mapThumbnail({
        source:
          "https://upload.wikimedia.org/wikipedia/commons/thumb/a/a0/x.jpg/320px-x.jpg",
        width: 320,
        height: 200,
      }),
    ).toEqual({
      url: "https://upload.wikimedia.org/wikipedia/commons/thumb/a/a0/x.jpg/320px-x.jpg",
      width: 320,
      height: 200,
    });
    expect(
      mapThumbnail({
        source: "https://evil.example/x.jpg",
        width: 10,
        height: 10,
      }),
    ).toBeNull();
    expect(mapThumbnail(null)).toBeNull();
  });
});

describe("buildSearchQuery / pickOpenSearchUrl", () => {
  it("builds a name + city query", () => {
    expect(buildSearchQuery("Kiyomizu-dera", "Kyoto, Japan")).toBe(
      "Kiyomizu-dera Kyoto",
    );
    expect(buildSearchQuery("Prado", null)).toBe("Prado");
  });

  it("searches name-only before name+city", () => {
    expect(
      resolveSearchQueries("Museo Nacional de Kioto", "Kyoto, Japan"),
    ).toEqual(["Museo Nacional de Kioto", "Museo Nacional de Kioto Kyoto"]);
    expect(resolveSearchQueries("Prado", null)).toEqual(["Prado"]);
  });

  it("falls back from es to en", () => {
    expect(resolveSearchLanguages("es")).toEqual(["es", "en"]);
    expect(resolveSearchLanguages("en")).toEqual(["en"]);
  });

  it("prefers a title that overlaps the place name", () => {
    expect(
      pickOpenSearchUrl("Kiyomizu-dera", [
        "Kiyomizu-dera Kyoto",
        ["Kiyomizu-dera", "Other temple"],
        ["", ""],
        [
          "https://es.wikipedia.org/wiki/Kiyomizu-dera",
          "https://es.wikipedia.org/wiki/Other",
        ],
      ]),
    ).toBe("https://es.wikipedia.org/wiki/Kiyomizu-dera");
  });

  it("rejects non-Wikipedia URLs", () => {
    expect(
      pickOpenSearchUrl("X", [
        "X",
        ["X"],
        [""],
        ["https://evil.example/wiki/X"],
      ]),
    ).toBeNull();
  });

  it("rejects a weak museum-only OpenSearch hit in another city", () => {
    expect(
      pickOpenSearchUrl("The Museum of Kyoto", [
        "The Museum of Kyoto",
        ["Museum of Photography, Seoul", "Kyoto"],
        ["", ""],
        [
          "https://en.wikipedia.org/wiki/Museum_of_Photography,_Seoul",
          "https://en.wikipedia.org/wiki/Kyoto",
        ],
      ]),
    ).toBeNull();
  });
});

describe("wikipediaTitleMatchesPlace", () => {
  it("accepts Kyoto museum pages and rejects Seoul photography", () => {
    expect(
      wikipediaTitleMatchesPlace(
        "The Museum of Kyoto",
        "https://en.wikipedia.org/wiki/The_Museum_of_Kyoto",
      ),
    ).toBe(true);
    expect(
      wikipediaTitleMatchesPlace(
        "The Museum of Kyoto",
        "https://en.wikipedia.org/wiki/Museum_of_Photography,_Seoul",
      ),
    ).toBe(false);
  });
});

describe("parseWikipediaUrl", () => {
  it("extracts language and title", () => {
    expect(
      parseWikipediaUrl("https://es.wikipedia.org/wiki/Museo_del_Prado"),
    ).toEqual({ lang: "es", title: "Museo_del_Prado" });
    expect(
      parseWikipediaUrl("https://ja.wikipedia.org/wiki/%E6%B8%85%E6%B0%B4"),
    ).toEqual({ lang: "ja", title: "清水" });
  });

  it("rejects other hosts, schemes and paths", () => {
    expect(parseWikipediaUrl("https://evil.example/wiki/X")).toBeNull();
    expect(parseWikipediaUrl("http://es.wikipedia.org/wiki/X")).toBeNull();
    expect(
      parseWikipediaUrl("https://es.wikipedia.org/w/index.php"),
    ).toBeNull();
    expect(parseWikipediaUrl("https://es.wikipedia.org/wiki/")).toBeNull();
    expect(parseWikipediaUrl("not a url")).toBeNull();
  });
});

describe("MediawikiWikipediaProvider", () => {
  const url = "https://es.wikipedia.org/wiki/Museo_del_Prado";

  it("calls the REST summary endpoint with an identifying User-Agent", async () => {
    const { provider, fetchImpl } = setup(() =>
      jsonResponse({
        extract: "  El Museo del Prado es un museo.  ",
        content_urls: {
          desktop: { page: "https://es.wikipedia.org/wiki/Museo_del_Prado" },
        },
      }),
    );

    const result = await provider.fetchExtract(url);

    expect(result).toEqual({
      extract: "El Museo del Prado es un museo.",
      canonicalUrl: "https://es.wikipedia.org/wiki/Museo_del_Prado",
      thumbnail: null,
      sections: null,
    });
    const [endpoint, init] = fetchImpl.mock.calls[0] ?? [];
    expect(endpoint).toBe(
      "https://es.wikipedia.org/api/rest_v1/page/summary/Museo_del_Prado",
    );
    expect(init).toMatchObject({ headers: { "user-agent": "Test/1.0" } });
  });

  it("falls back to the description and the requested URL", async () => {
    const { provider } = setup(() =>
      jsonResponse({ extract: "", description: "Museo en Madrid" }),
    );

    await expect(provider.fetchExtract(url)).resolves.toEqual({
      extract: "Museo en Madrid",
      canonicalUrl: url,
      thumbnail: null,
      sections: null,
    });
  });

  it("keeps a Wikimedia Commons thumbnail from the summary payload", async () => {
    const thumb =
      "https://upload.wikimedia.org/wikipedia/commons/thumb/a/a0/Example.jpg/320px-Example.jpg";
    const { provider } = setup(() =>
      jsonResponse({
        extract: "Templo en Kioto.",
        content_urls: {
          desktop: { page: "https://es.wikipedia.org/wiki/Kiyomizu-dera" },
        },
        thumbnail: { source: thumb, width: 320, height: 213 },
      }),
    );

    await expect(
      provider.fetchExtract("https://es.wikipedia.org/wiki/Kiyomizu-dera"),
    ).resolves.toMatchObject({
      thumbnail: { url: thumb, width: 320, height: 213 },
    });
  });

  it("truncates long extracts and ignores foreign canonical URLs", async () => {
    const { provider } = setup(() =>
      jsonResponse({
        extract: "a".repeat(5000),
        content_urls: { desktop: { page: "https://evil.example/x" } },
      }),
    );

    const result = await provider.fetchExtract(url);
    expect(result?.extract).toHaveLength(2000);
    expect(result?.canonicalUrl).toBe(url);
  });

  it("returns null on HTTP errors, bad payloads and network failures", async () => {
    await expect(
      setup(() => jsonResponse({}, false)).provider.fetchExtract(url),
    ).resolves.toBeNull();
    await expect(
      setup(() => jsonResponse("nope")).provider.fetchExtract(url),
    ).resolves.toBeNull();
    await expect(
      setup(() => jsonResponse({ extract: 5 })).provider.fetchExtract(url),
    ).resolves.toBeNull();

    const failing = new MediawikiWikipediaProvider(
      { userAgent: "Test/1.0", minIntervalMs: 0 },
      () => Promise.reject(new Error("offline")),
    );
    await expect(failing.fetchExtract(url)).resolves.toBeNull();
  });

  it("resolves a compact title via REST summary without OpenSearch", async () => {
    const fetchImpl = vi.fn<FetchLike>((input) => {
      const href = String(input);
      expect(
        href.includes("page/summary/") || href.includes("mobile-sections/"),
      ).toBe(true);
      if (href.includes("mobile-sections/")) {
        return Promise.resolve(jsonResponse({ lead: { sections: [] } }));
      }
      return Promise.resolve(
        jsonResponse({
          extract: "Templo en Kioto.",
          content_urls: {
            desktop: { page: "https://es.wikipedia.org/wiki/Kiyomizu-dera" },
          },
        }),
      );
    });
    const provider = new MediawikiWikipediaProvider(
      { userAgent: "Test/1.0", minIntervalMs: 0 },
      fetchImpl,
    );

    await expect(
      provider.resolveAndFetch({
        name: "Kiyomizu-dera",
        localityHint: "Kyoto, Japan",
      }),
    ).resolves.toEqual({
      extract: "Templo en Kioto.",
      canonicalUrl: "https://es.wikipedia.org/wiki/Kiyomizu-dera",
      thumbnail: null,
      sections: null,
    });
    // summary + mobile-sections, then cache on the second resolve.
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    await provider.resolveAndFetch({
      name: "Kiyomizu-dera",
      localityHint: "Kyoto, Japan",
    });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("falls back to OpenSearch when the direct summary misses", async () => {
    let openSearchSeen = false;
    const fetchImpl = vi.fn<FetchLike>((input) => {
      const url = String(input);
      if (url.includes("action=opensearch")) {
        openSearchSeen = true;
        return Promise.resolve(
          jsonResponse([
            "Kiyomizu-dera",
            ["Kiyomizu-dera"],
            [""],
            ["https://es.wikipedia.org/wiki/Kiyomizu-dera"],
          ]),
        );
      }
      if (url.includes("page/summary/") && !openSearchSeen) {
        return Promise.resolve(jsonResponse({}, false));
      }
      return Promise.resolve(
        jsonResponse({
          extract: "Templo en Kioto.",
          content_urls: {
            desktop: { page: "https://es.wikipedia.org/wiki/Kiyomizu-dera" },
          },
        }),
      );
    });
    const provider = new MediawikiWikipediaProvider(
      { userAgent: "Test/1.0", minIntervalMs: 0 },
      fetchImpl,
    );

    await expect(
      provider.resolveAndFetch({
        name: "Kiyomizu-dera",
        localityHint: "Kyoto, Japan",
      }),
    ).resolves.toMatchObject({
      extract: "Templo en Kioto.",
      canonicalUrl: "https://es.wikipedia.org/wiki/Kiyomizu-dera",
      thumbnail: null,
    });
    const urls = fetchImpl.mock.calls.map((call) => String(call[0] ?? ""));
    expect(urls.some((url) => url.includes("page/summary/"))).toBe(true);
    expect(urls.some((url) => url.includes("action=opensearch"))).toBe(true);
  });

  it("falls back to English OpenSearch when Spanish returns nothing", async () => {
    let openSearchHit = false;
    const fetchImpl = vi.fn<FetchLike>((input) => {
      const url = String(input);
      if (url.includes("action=opensearch") && url.includes("es.wikipedia")) {
        return Promise.resolve(jsonResponse(["q", [], [], []]));
      }
      if (url.includes("action=opensearch") && url.includes("en.wikipedia")) {
        openSearchHit = true;
        return Promise.resolve(
          jsonResponse([
            "Kyoto National Museum",
            ["Kyoto National Museum"],
            [""],
            ["https://en.wikipedia.org/wiki/Kyoto_National_Museum"],
          ]),
        );
      }
      if (url.includes("page/summary/") && !openSearchHit) {
        return Promise.resolve(jsonResponse({}, false));
      }
      return Promise.resolve(
        jsonResponse({
          extract: "The Kyoto National Museum is a museum.",
          content_urls: {
            desktop: {
              page: "https://en.wikipedia.org/wiki/Kyoto_National_Museum",
            },
          },
        }),
      );
    });
    const provider = new MediawikiWikipediaProvider(
      { userAgent: "Test/1.0", minIntervalMs: 0 },
      fetchImpl,
    );

    await expect(
      provider.resolveAndFetch({
        name: "Kyoto National Museum",
        localityHint: "Kyoto, Japan",
      }),
    ).resolves.toMatchObject({
      canonicalUrl: "https://en.wikipedia.org/wiki/Kyoto_National_Museum",
    });
  });

  it("does not call the network for non-Wikipedia URLs", async () => {
    const { provider, fetchImpl } = setup(() => jsonResponse({}));

    await expect(
      provider.fetchExtract("https://evil.example/wiki/X"),
    ).resolves.toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("caches successful lookups by URL but retries failures", async () => {
    const fetchImpl = vi.fn<FetchLike>((input) => {
      if (String(input).includes("mobile-sections/")) {
        return Promise.resolve(jsonResponse({ lead: { sections: [] } }));
      }
      return Promise.resolve(jsonResponse({ extract: "Texto" }));
    });
    const provider = new MediawikiWikipediaProvider(
      { userAgent: "Test/1.0", minIntervalMs: 0 },
      fetchImpl,
    );

    await provider.fetchExtract(url);
    await provider.fetchExtract(url);
    // First hit: summary + sections; second hit uses the in-memory cache.
    expect(fetchImpl).toHaveBeenCalledTimes(2);

    const failing = setup(() => jsonResponse({}, false));
    await failing.provider.fetchExtract(url);
    await failing.provider.fetchExtract(url);
    // Failures are not cached; each attempt still tries summary (+ sections).
    expect(failing.fetchImpl.mock.calls.length).toBeGreaterThanOrEqual(2);
  });
});
