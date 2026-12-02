import {
  findMuseumOfficialSite,
  isAllowedOfficialPage,
  type MuseumOfficialSite,
} from "./museum-official-sites.js";

export interface OfficialSiteExtract {
  extract: string;
  sourceUrl: string;
  sourceLabel: string;
}

/**
 * Port for allowlisted official museum pages. Never throws: missing or failed
 * pages are `null` so ask_about_place still works with OSM/Wikipedia facts.
 */
export interface OfficialSiteProvider {
  readonly provider: "mock" | "http";
  fetchMuseumPage(placeName: string): Promise<OfficialSiteExtract | null>;
}

export const defaultOfficialSiteUserAgent =
  "TravelMind/0.1 (travel planner; allowlisted museum exhibition pages)";

const maxExtractLength = 2000;
const requestTimeoutMs = 12_000;
const cacheTtlMs = 6 * 60 * 60 * 1000;

const mockPages: ReadonlyMap<string, OfficialSiteExtract> = new Map([
  [
    "https://www.kyohaku.go.jp/eng/exhibitions/",
    {
      extract:
        "Current exhibitions (fixture): Special Exhibition — Kyoto National Museum. Check the official page for dates and ticket details. (Texto de ejemplo del proveedor mock.)",
      sourceUrl: "https://www.kyohaku.go.jp/eng/exhibitions/",
      sourceLabel: "Sitio oficial (Kyoto National Museum)",
    },
  ],
  [
    "https://www.tnm.jp/modules/r_free_page/index.php?id=1954",
    {
      extract:
        "Current exhibitions (fixture): Tokyo National Museum lists ongoing and upcoming shows on this page. (Texto de ejemplo del proveedor mock.)",
      sourceUrl: "https://www.tnm.jp/modules/r_free_page/index.php?id=1954",
      sourceLabel: "Sitio oficial (Tokyo National Museum)",
    },
  ],
  [
    "https://www.bunpaku.or.jp/en/exhi_special",
    {
      extract:
        "Special exhibitions (fixture): The Museum of Kyoto publishes current exhibitions on this page. (Texto de ejemplo del proveedor mock.)",
      sourceUrl: "https://www.bunpaku.or.jp/en/exhi_special",
      sourceLabel: "Sitio oficial (The Museum of Kyoto)",
    },
  ],
  [
    "https://museobellasartesvalencia.gva.es/es/exposiciones",
    {
      extract:
        "Exposiciones (fixture): El Museo de Bellas Artes de Valencia publica aquí las muestras temporales. (Texto de ejemplo del proveedor mock.)",
      sourceUrl: "https://museobellasartesvalencia.gva.es/es/exposiciones",
      sourceLabel: "Sitio oficial (Museo de Bellas Artes de Valencia)",
    },
  ],
]);

export class MockOfficialSiteProvider implements OfficialSiteProvider {
  readonly provider = "mock" as const;

  fetchMuseumPage(placeName: string): Promise<OfficialSiteExtract | null> {
    const site = findMuseumOfficialSite(placeName);
    if (!site) {
      return Promise.resolve(null);
    }
    return Promise.resolve(mockPages.get(site.pageUrl) ?? null);
  }
}

export type OfficialSiteFetch = (
  input: string,
  init: { headers: Record<string, string>; signal: AbortSignal },
) => Promise<Pick<Response, "ok" | "text" | "status">>;

interface CacheEntry {
  value: OfficialSiteExtract | null;
  storedAt: number;
}

/**
 * Fetches only curated exhibition URLs. HTML is stripped to plain text; no
 * headless browser. Failures return null (never block the assistant).
 */
export class HttpOfficialSiteProvider implements OfficialSiteProvider {
  readonly provider = "http" as const;
  private readonly cache = new Map<string, CacheEntry>();
  private gate: Promise<void> = Promise.resolve();
  private lastRequestAt = 0;

  constructor(
    private readonly settings: { userAgent: string },
    private readonly fetchImpl: OfficialSiteFetch,
  ) {}

  async fetchMuseumPage(placeName: string): Promise<OfficialSiteExtract | null> {
    const site = findMuseumOfficialSite(placeName);
    if (!site || !isAllowedOfficialPage(site, site.pageUrl)) {
      return null;
    }

    const cached = this.cache.get(site.pageUrl);
    if (cached && Date.now() - cached.storedAt < cacheTtlMs) {
      return cached.value;
    }

    const value = await this.request(site);
    if (value !== null) {
      this.cache.set(site.pageUrl, { value, storedAt: Date.now() });
    }
    return value;
  }

  private async request(
    site: MuseumOfficialSite,
  ): Promise<OfficialSiteExtract | null> {
    await this.waitForSlot();
    try {
      const response = await this.fetchImpl(site.pageUrl, {
        headers: {
          accept: "text/html,application/xhtml+xml",
          "user-agent": this.settings.userAgent,
        },
        signal: AbortSignal.timeout(requestTimeoutMs),
      });
      if (!response.ok) {
        return null;
      }
      const html = await response.text();
      const extract = extractReadableText(html).slice(0, maxExtractLength);
      if (extract.length < 24) {
        return null;
      }
      return {
        extract,
        sourceUrl: site.pageUrl,
        sourceLabel: site.sourceLabel,
      };
    } catch {
      return null;
    }
  }

  private waitForSlot(): Promise<void> {
    const run = this.gate.then(async () => {
      const waitMs = Math.max(0, 1000 - (Date.now() - this.lastRequestAt));
      if (waitMs > 0) {
        await new Promise<void>((resolve) => {
          setTimeout(resolve, waitMs);
        });
      }
      this.lastRequestAt = Date.now();
    });
    this.gate = run.catch(() => undefined);
    return run;
  }
}

/** Strip scripts/styles and prefer blocks that look like exhibition content. */
export function extractReadableText(html: string): string {
  const withoutNoise = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ");

  const exhibitionChunk = withoutNoise.match(
    /<(?:section|article|main|div)[^>]*(?:id|class)\s*=\s*["'][^"']*(?:exhibition|exposición|exposicion|exhibits|mostra|current)[^"']*["'][^>]*>[\s\S]{0,12000}/i,
  );
  const chunk = exhibitionChunk?.[0] ?? withoutNoise;
  return chunk
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&apos;|&#39;/gi, "'")
    .replace(/&ndash;|&#8211;|&#x2013;/gi, "–")
    .replace(/&mdash;|&#8212;|&#x2014;/gi, "—")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#(\d+);/g, (_match, digits: string) => {
      const code = Number(digits);
      return Number.isFinite(code) && code > 31 && code < 0x110000
        ? String.fromCodePoint(code)
        : " ";
    })
    .replace(/\s+/g, " ")
    .trim();
}
