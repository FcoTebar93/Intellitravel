import { extractReadableText } from "./official-site-provider.js";

export interface PlaceWebsiteExtract {
  extract: string;
  sourceUrl: string;
  sourceLabel: string;
}

/**
 * Port for scraping a place's own `website` URL (host-only). Never throws:
 * missing or failed pages are `null`.
 */
export interface PlaceWebsiteProvider {
  readonly provider: "mock" | "http";
  fetchWebsitePage(
    websiteUrl: string,
    placeName: string,
  ): Promise<PlaceWebsiteExtract | null>;
}

export const defaultPlaceWebsiteUserAgent =
  "TravelMind/0.1 (travel planner; place website enrichment)";

const maxExtractLength = 2000;
const minExtractLength = 24;
/** Keep website fetches short; some hosts hang longer than Wikipedia. */
const requestTimeoutMs = 8_000;
const cacheTtlMs = 6 * 60 * 60 * 1000;
/** Negative cache so a hanging host is not retried on every ask. */
const negativeCacheTtlMs = 30 * 60 * 1000;

const mockPages: ReadonlyMap<string, string> = new Map([
  [
    "https://www.kiyomizudera.or.jp/",
    "Kiyomizu-dera official site (fixture): temple overview and visitor information. (Texto de ejemplo del proveedor mock.)",
  ],
]);

export class MockPlaceWebsiteProvider implements PlaceWebsiteProvider {
  readonly provider = "mock" as const;

  fetchWebsitePage(
    websiteUrl: string,
    placeName: string,
  ): Promise<PlaceWebsiteExtract | null> {
    const safe = resolveFetchableWebsiteUrl(websiteUrl);
    if (safe === null) {
      return Promise.resolve(null);
    }
    const extract = mockPages.get(normalizeWebsiteKey(safe));
    if (!extract) {
      return Promise.resolve(null);
    }
    return Promise.resolve({
      extract,
      sourceUrl: safe.toString(),
      sourceLabel: websiteLabel(placeName),
    });
  }
}

export type PlaceWebsiteFetch = (
  input: string,
  init: { headers: Record<string, string>; signal: AbortSignal },
) => Promise<Pick<Response, "ok" | "text" | "status" | "url">>;

interface CacheEntry {
  value: PlaceWebsiteExtract | null;
  storedAt: number;
}

/**
 * Fetches only the place's own https website (same host). HTML → plain text;
 * no headless browser. Failures return null.
 */
export class HttpPlaceWebsiteProvider implements PlaceWebsiteProvider {
  readonly provider = "http" as const;
  private readonly cache = new Map<string, CacheEntry>();
  private gate: Promise<void> = Promise.resolve();
  private lastRequestAt = 0;

  constructor(
    private readonly settings: { userAgent: string; minIntervalMs?: number },
    private readonly fetchImpl: PlaceWebsiteFetch,
  ) {}

  async fetchWebsitePage(
    websiteUrl: string,
    placeName: string,
  ): Promise<PlaceWebsiteExtract | null> {
    const safe = resolveFetchableWebsiteUrl(websiteUrl);
    if (safe === null) {
      return null;
    }

    const cacheKey = normalizeWebsiteKey(safe);
    const cached = this.cache.get(cacheKey);
    if (cached) {
      const ttl = cached.value === null ? negativeCacheTtlMs : cacheTtlMs;
      if (Date.now() - cached.storedAt < ttl) {
        return cached.value;
      }
    }

    const value = await this.request(safe, placeName);
    this.cache.set(cacheKey, { value, storedAt: Date.now() });
    return value;
  }

  private async request(
    url: URL,
    placeName: string,
  ): Promise<PlaceWebsiteExtract | null> {
    await this.waitForSlot();
    try {
      const response = await this.fetchImpl(url.toString(), {
        headers: {
          accept: "text/html,application/xhtml+xml",
          "user-agent": this.settings.userAgent,
        },
        signal: AbortSignal.timeout(requestTimeoutMs),
      });
      if (!response.ok) {
        return null;
      }
      // Reject redirects that leave the original host (SSRF / open redirect).
      if (typeof response.url === "string" && response.url.length > 0) {
        const finalUrl = safePublicHttpsUrl(response.url);
        if (
          finalUrl === null ||
          finalUrl.hostname.toLowerCase() !== url.hostname.toLowerCase()
        ) {
          return null;
        }
      }
      const html = await response.text();
      const extract = extractReadableText(html).slice(0, maxExtractLength);
      if (extract.length < minExtractLength) {
        return null;
      }
      return {
        extract,
        sourceUrl: url.toString(),
        sourceLabel: websiteLabel(placeName),
      };
    } catch {
      return null;
    }
  }

  private waitForSlot(): Promise<void> {
    const minIntervalMs = this.settings.minIntervalMs ?? 1000;
    const run = this.gate.then(async () => {
      const waitMs = Math.max(
        0,
        minIntervalMs - (Date.now() - this.lastRequestAt),
      );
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

export function websiteLabel(placeName: string): string {
  const trimmed = placeName.trim().slice(0, 60);
  return trimmed.length > 0
    ? `Sitio web (${trimmed})`
    : "Sitio web del lugar";
}

/**
 * Accepts https URLs, or http URLs upgraded to https on the same host/path
 * (Google Places often returns `http://` for public sites).
 */
export function resolveFetchableWebsiteUrl(value: string): URL | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }

  if (url.protocol === "http:") {
    url = new URL(url.toString());
    url.protocol = "https:";
  }

  return safePublicHttpsUrl(url.toString());
}

/** https only, public hostnames (no localhost / private IPs / credentials). */
export function safePublicHttpsUrl(value: string): URL | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }

  if (url.protocol !== "https:") {
    return null;
  }
  if (url.username.length > 0 || url.password.length > 0) {
    return null;
  }

  const host = url.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host === "0.0.0.0" ||
    host === "::1"
  ) {
    return null;
  }

  if (isIpHostname(host) && isPrivateOrLocalIp(host)) {
    return null;
  }

  return url;
}

function normalizeWebsiteKey(url: URL): string {
  const normalized = new URL(url.toString());
  normalized.hash = "";
  if (
    (normalized.pathname === "/" || normalized.pathname === "") &&
    normalized.search === ""
  ) {
    normalized.pathname = "/";
  }
  return normalized.toString();
}

function isIpHostname(host: string): boolean {
  return /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host) || host.includes(":");
}

function isPrivateOrLocalIp(host: string): boolean {
  if (host.includes(":")) {
    // IPv6: treat all literal IPs as unsafe for SSRF simplicity.
    return true;
  }
  const parts = host.split(".").map((part) => Number(part));
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part))) {
    return true;
  }
  const [a, b] = parts as [number, number, number, number];
  if (a === 10 || a === 127 || a === 0) {
    return true;
  }
  if (a === 169 && b === 254) {
    return true;
  }
  if (a === 172 && b >= 16 && b <= 31) {
    return true;
  }
  if (a === 192 && b === 168) {
    return true;
  }
  return false;
}
