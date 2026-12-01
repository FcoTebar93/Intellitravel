export interface WikipediaExtract {
  extract: string;
  canonicalUrl: string;
}

/**
 * Port for optional place enrichment. Implementations never throw: a missing
 * or failing Wikipedia page is just "no enrichment" (`null`).
 */
export interface WikipediaProvider {
  readonly provider: "mock" | "mediawiki";
  fetchExtract(wikipediaUrl: string): Promise<WikipediaExtract | null>;
}

export const defaultWikipediaUserAgent =
  "TravelMind/0.1 (travel planner; place enrichment via Wikipedia REST)";

const maxExtractLength = 2000;
const requestTimeoutMs = 10_000;
const wikipediaHostPattern = /^([a-z]{2,3}(?:-[a-z]+)?)\.wikipedia\.org$/;

const mockExtracts: ReadonlyMap<string, WikipediaExtract> = new Map([
  [
    "https://es.wikipedia.org/wiki/Kiyomizu-dera",
    {
      extract:
        "Kiyomizu-dera es un templo budista situado en las colinas orientales de Kioto, famoso por su gran terraza de madera. (Texto de ejemplo del proveedor mock.)",
      canonicalUrl: "https://es.wikipedia.org/wiki/Kiyomizu-dera",
    },
  ],
  [
    "https://es.wikipedia.org/wiki/Museo_de_Bellas_Artes_de_Valencia",
    {
      extract:
        "El Museo de Bellas Artes de Valencia alberga una de las pinacotecas más importantes de España. (Texto de ejemplo del proveedor mock.)",
      canonicalUrl:
        "https://es.wikipedia.org/wiki/Museo_de_Bellas_Artes_de_Valencia",
    },
  ],
]);

export class MockWikipediaProvider implements WikipediaProvider {
  readonly provider = "mock" as const;

  fetchExtract(wikipediaUrl: string): Promise<WikipediaExtract | null> {
    return Promise.resolve(mockExtracts.get(wikipediaUrl) ?? null);
  }
}

export type FetchLike = (
  input: string,
  init: { headers: Record<string, string>; signal: AbortSignal },
) => Promise<Pick<Response, "ok" | "json">>;

export interface MediawikiWikipediaSettings {
  userAgent: string;
}

/** Wikipedia REST `page/summary`; no API key, identifying User-Agent required. */
export class MediawikiWikipediaProvider implements WikipediaProvider {
  readonly provider = "mediawiki" as const;
  private readonly cache = new Map<string, WikipediaExtract | null>();

  constructor(
    private readonly settings: MediawikiWikipediaSettings,
    private readonly fetchImpl: FetchLike,
  ) {}

  async fetchExtract(wikipediaUrl: string): Promise<WikipediaExtract | null> {
    if (this.cache.has(wikipediaUrl)) {
      return this.cache.get(wikipediaUrl) ?? null;
    }

    const target = parseWikipediaUrl(wikipediaUrl);
    if (target === null) {
      return null;
    }

    const result = await this.request(target);
    // Only successful lookups are cached so a transient failure can recover.
    if (result !== null) {
      this.cache.set(wikipediaUrl, result);
    }
    return result;
  }

  private async request(target: {
    lang: string;
    title: string;
  }): Promise<WikipediaExtract | null> {
    const endpoint = `https://${target.lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(target.title)}`;
    try {
      const response = await this.fetchImpl(endpoint, {
        headers: {
          accept: "application/json",
          "user-agent": this.settings.userAgent,
        },
        signal: AbortSignal.timeout(requestTimeoutMs),
      });
      if (!response.ok) {
        return null;
      }
      return mapSummary(await response.json(), target);
    } catch {
      return null;
    }
  }
}

/** Accepts only `https://{lang}.wikipedia.org/wiki/{title}` (no other hosts). */
export function parseWikipediaUrl(
  value: string,
): { lang: string; title: string } | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }

  const host = wikipediaHostPattern.exec(url.hostname);
  if (url.protocol !== "https:" || host === null) {
    return null;
  }
  if (!url.pathname.startsWith("/wiki/")) {
    return null;
  }

  try {
    const title = decodeURIComponent(url.pathname.slice("/wiki/".length))
      .replaceAll(" ", "_")
      .trim();
    return title.length > 0 && host[1] !== undefined
      ? { lang: host[1], title }
      : null;
  } catch {
    return null;
  }
}

function mapSummary(
  body: unknown,
  target: { lang: string; title: string },
): WikipediaExtract | null {
  if (typeof body !== "object" || body === null) {
    return null;
  }

  const record = body as Record<string, unknown>;
  const text = firstText(record.extract) ?? firstText(record.description);
  if (text === null) {
    return null;
  }

  return {
    extract: text.slice(0, maxExtractLength),
    canonicalUrl: canonicalPageUrl(record.content_urls) ?? fallbackUrl(target),
  };
}

function firstText(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function canonicalPageUrl(contentUrls: unknown): string | null {
  if (typeof contentUrls !== "object" || contentUrls === null) {
    return null;
  }
  const desktop = (contentUrls as { desktop?: unknown }).desktop;
  if (typeof desktop !== "object" || desktop === null) {
    return null;
  }
  const page = (desktop as { page?: unknown }).page;
  return typeof page === "string" && parseWikipediaUrl(page) !== null
    ? page
    : null;
}

function fallbackUrl(target: { lang: string; title: string }): string {
  return `https://${target.lang}.wikipedia.org/wiki/${encodeURIComponent(target.title)}`;
}
