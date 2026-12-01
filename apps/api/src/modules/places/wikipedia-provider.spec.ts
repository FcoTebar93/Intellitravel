import { describe, expect, it, vi } from "vitest";
import {
  type FetchLike,
  MediawikiWikipediaProvider,
  MockWikipediaProvider,
  parseWikipediaUrl,
} from "./wikipedia-provider.js";

function jsonResponse(body: unknown, ok = true) {
  return { ok, json: () => Promise.resolve(body) };
}

function setup(response: () => ReturnType<typeof jsonResponse>) {
  const fetchImpl = vi.fn<FetchLike>(() => Promise.resolve(response()));
  const provider = new MediawikiWikipediaProvider(
    { userAgent: "Test/1.0" },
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
    await expect(
      provider.fetchExtract("https://es.wikipedia.org/wiki/Desconocido"),
    ).resolves.toBeNull();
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
      { userAgent: "Test/1.0" },
      () => Promise.reject(new Error("offline")),
    );
    await expect(failing.fetchExtract(url)).resolves.toBeNull();
  });

  it("does not call the network for non-Wikipedia URLs", async () => {
    const { provider, fetchImpl } = setup(() => jsonResponse({}));

    await expect(
      provider.fetchExtract("https://evil.example/wiki/X"),
    ).resolves.toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("caches successful lookups by URL but retries failures", async () => {
    const { provider, fetchImpl } = setup(() =>
      jsonResponse({ extract: "Texto" }),
    );

    await provider.fetchExtract(url);
    await provider.fetchExtract(url);
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    const failing = setup(() => jsonResponse({}, false));
    await failing.provider.fetchExtract(url);
    await failing.provider.fetchExtract(url);
    expect(failing.fetchImpl).toHaveBeenCalledTimes(2);
  });
});
