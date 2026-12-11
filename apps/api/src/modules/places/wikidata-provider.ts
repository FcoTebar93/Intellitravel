import { TtlMemoryCache } from "../../infrastructure/cache/ttl-memory-cache.js";
import { parseWikipediaUrl } from "./wikipedia-provider.js";

/**
 * Structured Wikidata facts for place guides (architecture, inception, heritage).
 * Free API, no key; never throws from the port — missing data is `null`.
 */

export interface WikidataPlaceFacts {
  /** Short traveler-facing Spanish sentences built only from claims. */
  extract: string;
  /** Canonical entity URL, e.g. https://www.wikidata.org/wiki/Q123. */
  entityUrl: string;
  entityId: string;
}

export interface WikidataResolveQuery {
  name: string;
  localityHint: string | null;
  /** When known from Wikipedia, preferred resolution path. */
  wikipediaUrl?: string | null;
}

export interface WikidataProvider {
  readonly provider: "mock" | "wikidata";
  resolveAndFetch(
    query: WikidataResolveQuery,
  ): Promise<WikidataPlaceFacts | null>;
}

export const defaultWikidataUserAgent =
  "Intellitravel/0.1 (travel planner; place enrichment via Wikidata)";

const requestTimeoutMs = 10_000;
const maxExtractLength = 800;
const cacheTtlMs = 6 * 60 * 60 * 1000;
const negativeTtlMs = 30 * 60 * 1000;

/** Claims we surface (property id → Spanish label). */
const claimLabels: Readonly<Record<string, string>> = {
  P571: "inicio / fundación",
  P149: "estilo arquitectónico",
  P1435: "protección patrimonial",
  P84: "arquitecto",
};

const mockByWikipediaUrl: ReadonlyMap<string, WikidataPlaceFacts> = new Map([
  [
    "https://es.wikipedia.org/wiki/Kiyomizu-dera",
    {
      entityId: "Q220533",
      entityUrl: "https://www.wikidata.org/wiki/Q220533",
      extract:
        "Según Wikidata: inicio / fundación: 778; estilo arquitectónico: arquitectura budista japonesa. (Texto de ejemplo del proveedor mock.)",
    },
  ],
]);

const mockByName: ReadonlyMap<string, WikidataPlaceFacts> = new Map([
  [
    "kiyomizu-dera",
    mockByWikipediaUrl.get("https://es.wikipedia.org/wiki/Kiyomizu-dera")!,
  ],
]);

export class MockWikidataProvider implements WikidataProvider {
  readonly provider = "mock" as const;

  resolveAndFetch(
    query: WikidataResolveQuery,
  ): Promise<WikidataPlaceFacts | null> {
    if (query.wikipediaUrl) {
      const byUrl = mockByWikipediaUrl.get(query.wikipediaUrl);
      if (byUrl !== undefined) {
        return Promise.resolve(byUrl);
      }
    }
    const key = normalizeKey(query.name);
    return Promise.resolve(mockByName.get(key) ?? null);
  }
}

export type WikidataFetchLike = (
  input: string,
  init: { headers: Record<string, string>; signal: AbortSignal },
) => Promise<Pick<Response, "ok" | "json">>;

export interface WikidataHttpSettings {
  userAgent: string;
  minIntervalMs?: number;
}

export class HttpWikidataProvider implements WikidataProvider {
  readonly provider = "wikidata" as const;
  private readonly cache = new TtlMemoryCache<WikidataPlaceFacts | null>({
    ttlMs: cacheTtlMs,
    negativeTtlMs,
    maxEntries: 400,
  });
  private gate: Promise<void> = Promise.resolve();
  private lastRequestAt = 0;

  constructor(
    private readonly settings: WikidataHttpSettings,
    private readonly fetchImpl: WikidataFetchLike,
  ) {}

  async resolveAndFetch(
    query: WikidataResolveQuery,
  ): Promise<WikidataPlaceFacts | null> {
    const cacheKey = [
      query.wikipediaUrl ?? "",
      normalizeKey(query.name),
      normalizeKey(query.localityHint ?? ""),
    ].join("|");
    const cached = this.cache.peek(cacheKey);
    if (cached.hit) {
      return cached.value;
    }

    const entityId = await this.resolveEntityId(query);
    if (entityId === null) {
      this.cache.set(cacheKey, null);
      return null;
    }

    const facts = await this.fetchEntityFacts(entityId);
    this.cache.set(cacheKey, facts);
    return facts;
  }

  private async resolveEntityId(
    query: WikidataResolveQuery,
  ): Promise<string | null> {
    const fromWiki = parseWikipediaUrl(query.wikipediaUrl ?? "");
    if (fromWiki !== null) {
      const site = `${fromWiki.lang}wiki`;
      const title = fromWiki.title.replaceAll("_", " ");
      const id = await this.entityIdFromSiteTitle(site, title);
      if (id !== null) {
        return id;
      }
    }

    const search = query.name.trim();
    if (search.length < 2) {
      return null;
    }
    return this.entityIdFromSearch(search, query.localityHint);
  }

  private async entityIdFromSiteTitle(
    site: string,
    title: string,
  ): Promise<string | null> {
    const endpoint = new URL("https://www.wikidata.org/w/api.php");
    endpoint.searchParams.set("action", "wbgetentities");
    endpoint.searchParams.set("sites", site);
    endpoint.searchParams.set("titles", title);
    endpoint.searchParams.set("props", "info");
    endpoint.searchParams.set("format", "json");
    endpoint.searchParams.set("origin", "*");

    const body = await this.getJson(endpoint.toString());
    return firstEntityId(body);
  }

  private async entityIdFromSearch(
    name: string,
    localityHint: string | null,
  ): Promise<string | null> {
    const terms = [name];
    const city = (localityHint ?? "").split(",")[0]?.trim();
    if (city !== undefined && city.length > 0 && !name.includes(city)) {
      terms.push(`${name} ${city}`);
    }
    for (const search of terms) {
      const endpoint = new URL("https://www.wikidata.org/w/api.php");
      endpoint.searchParams.set("action", "wbsearchentities");
      endpoint.searchParams.set("search", search);
      endpoint.searchParams.set("language", "es");
      endpoint.searchParams.set("uselang", "es");
      endpoint.searchParams.set("type", "item");
      endpoint.searchParams.set("limit", "5");
      endpoint.searchParams.set("format", "json");
      endpoint.searchParams.set("origin", "*");
      const body = await this.getJson(endpoint.toString());
      const id = firstSearchId(body);
      if (id !== null) {
        return id;
      }
    }
    return null;
  }

  private async fetchEntityFacts(
    entityId: string,
  ): Promise<WikidataPlaceFacts | null> {
    const endpoint = new URL("https://www.wikidata.org/w/api.php");
    endpoint.searchParams.set("action", "wbgetentities");
    endpoint.searchParams.set("ids", entityId);
    endpoint.searchParams.set("props", "claims|labels");
    endpoint.searchParams.set("languages", "es|en");
    endpoint.searchParams.set("format", "json");
    endpoint.searchParams.set("origin", "*");

    const body = await this.getJson(endpoint.toString());
    const entity = entityRecord(body, entityId);
    if (entity === null) {
      return null;
    }

    const claims =
      typeof entity.claims === "object" && entity.claims !== null
        ? (entity.claims as Record<string, unknown>)
        : {};

    const rawValues: Array<{ property: string; value: string }> = [];
    const pendingLabels = new Set<string>();

    for (const property of Object.keys(claimLabels)) {
      const snaks = claims[property];
      if (!Array.isArray(snaks) || snaks.length === 0) {
        continue;
      }
      for (const snak of snaks.slice(0, 2)) {
        const parsed = parseClaimValue(snak);
        if (parsed === null) {
          continue;
        }
        if (parsed.kind === "entity") {
          pendingLabels.add(parsed.id);
          rawValues.push({ property, value: parsed.id });
        } else {
          rawValues.push({ property, value: parsed.text });
        }
      }
    }

    const labels = await this.labelsForIds([...pendingLabels]);
    const parts: string[] = [];
    for (const row of rawValues) {
      const label = claimLabels[row.property];
      if (label === undefined) {
        continue;
      }
      const display = row.value.startsWith("Q")
        ? (labels.get(row.value) ?? null)
        : row.value;
      if (display === null || display.length === 0) {
        continue;
      }
      parts.push(`${label}: ${display}`);
    }

    if (parts.length === 0) {
      return null;
    }

    const extract = `Según Wikidata: ${parts.join("; ")}.`.slice(
      0,
      maxExtractLength,
    );
    return {
      entityId,
      entityUrl: `https://www.wikidata.org/wiki/${entityId}`,
      extract,
    };
  }

  private async labelsForIds(
    ids: readonly string[],
  ): Promise<Map<string, string>> {
    const result = new Map<string, string>();
    if (ids.length === 0) {
      return result;
    }
    const endpoint = new URL("https://www.wikidata.org/w/api.php");
    endpoint.searchParams.set("action", "wbgetentities");
    endpoint.searchParams.set("ids", ids.slice(0, 20).join("|"));
    endpoint.searchParams.set("props", "labels");
    endpoint.searchParams.set("languages", "es|en");
    endpoint.searchParams.set("format", "json");
    endpoint.searchParams.set("origin", "*");
    const body = await this.getJson(endpoint.toString());
    if (typeof body !== "object" || body === null) {
      return result;
    }
    const entities = (body as Record<string, unknown>).entities;
    if (typeof entities !== "object" || entities === null) {
      return result;
    }
    for (const [id, entity] of Object.entries(entities)) {
      if (typeof entity !== "object" || entity === null) {
        continue;
      }
      const label = pickLabel((entity as Record<string, unknown>).labels);
      if (label !== null) {
        result.set(id, label);
      }
    }
    return result;
  }

  private async getJson(url: string): Promise<unknown> {
    await this.waitForSlot();
    try {
      const response = await this.fetchImpl(url, {
        headers: {
          accept: "application/json",
          "user-agent": this.settings.userAgent,
        },
        signal: AbortSignal.timeout(requestTimeoutMs),
      });
      if (!response.ok) {
        return null;
      }
      return await response.json();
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

function normalizeKey(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[_/]+/g, " ")
    .replace(/[^\p{L}\p{N}\s-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function firstEntityId(body: unknown): string | null {
  if (typeof body !== "object" || body === null) {
    return null;
  }
  const entities = (body as Record<string, unknown>).entities;
  if (typeof entities !== "object" || entities === null) {
    return null;
  }
  for (const [id, entity] of Object.entries(entities)) {
    if (!/^Q\d+$/.test(id)) {
      continue;
    }
    if (typeof entity === "object" && entity !== null && "missing" in entity) {
      continue;
    }
    return id;
  }
  return null;
}

function firstSearchId(body: unknown): string | null {
  if (typeof body !== "object" || body === null) {
    return null;
  }
  const search = (body as Record<string, unknown>).search;
  if (!Array.isArray(search) || search.length === 0) {
    return null;
  }
  const first = search[0];
  if (typeof first !== "object" || first === null) {
    return null;
  }
  const id = (first as Record<string, unknown>).id;
  return typeof id === "string" && /^Q\d+$/.test(id) ? id : null;
}

function entityRecord(
  body: unknown,
  entityId: string,
): Record<string, unknown> | null {
  if (typeof body !== "object" || body === null) {
    return null;
  }
  const entities = (body as Record<string, unknown>).entities;
  if (typeof entities !== "object" || entities === null) {
    return null;
  }
  const entity = (entities as Record<string, unknown>)[entityId];
  if (typeof entity !== "object" || entity === null || "missing" in entity) {
    return null;
  }
  return entity as Record<string, unknown>;
}

function pickLabel(labels: unknown): string | null {
  if (typeof labels !== "object" || labels === null) {
    return null;
  }
  const record = labels as Record<string, unknown>;
  for (const lang of ["es", "en"]) {
    const entry = record[lang];
    if (typeof entry !== "object" || entry === null) {
      continue;
    }
    const value = (entry as Record<string, unknown>).value;
    if (typeof value === "string" && value.trim().length > 0) {
      return value.trim().slice(0, 120);
    }
  }
  return null;
}

function parseClaimValue(
  snak: unknown,
): { kind: "entity"; id: string } | { kind: "text"; text: string } | null {
  if (typeof snak !== "object" || snak === null) {
    return null;
  }
  const mainsnak = (snak as Record<string, unknown>).mainsnak;
  if (typeof mainsnak !== "object" || mainsnak === null) {
    return null;
  }
  const datavalue = (mainsnak as Record<string, unknown>).datavalue;
  if (typeof datavalue !== "object" || datavalue === null) {
    return null;
  }
  const type = (datavalue as Record<string, unknown>).type;
  const value = (datavalue as Record<string, unknown>).value;
  if (
    type === "wikibase-entityid" &&
    typeof value === "object" &&
    value !== null
  ) {
    const id = (value as Record<string, unknown>).id;
    return typeof id === "string" && /^Q\d+$/.test(id)
      ? { kind: "entity", id }
      : null;
  }
  if (type === "time" && typeof value === "object" && value !== null) {
    const time = (value as Record<string, unknown>).time;
    if (typeof time !== "string") {
      return null;
    }
    // Wikidata time: +0778-01-01T00:00:00Z
    const year = /([+-]?\d{1,8})-/.exec(time)?.[1];
    if (year === undefined) {
      return null;
    }
    return { kind: "text", text: String(Number(year)) };
  }
  if (
    type === "string" &&
    typeof value === "string" &&
    value.trim().length > 0
  ) {
    return { kind: "text", text: value.trim().slice(0, 120) };
  }
  return null;
}
