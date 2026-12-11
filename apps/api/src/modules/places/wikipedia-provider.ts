import { TtlMemoryCache } from "../../infrastructure/cache/ttl-memory-cache.js";
import { extractReadableText } from "./readable-text.js";

export interface WikipediaThumbnail {
  url: string;
  width: number | null;
  height: number | null;
}

/** One article section (from mobile-sections), plain text. */
export interface WikipediaSection {
  title: string;
  extract: string;
}

export interface WikipediaExtract {
  extract: string;
  canonicalUrl: string;
  /** Optional REST-summary thumbnail; null when the page has none. */
  thumbnail: WikipediaThumbnail | null;
  /** Optional body sections for multipart place questions; null when unavailable. */
  sections: readonly WikipediaSection[] | null;
}

export interface WikipediaResolveQuery {
  name: string;
  localityHint: string | null;
  /** Wikipedia language subdomain; defaults to `es`. */
  lang?: string;
}

/** Minimum extract length before trying an alternate title / OpenSearch hit. */
const minUsefulExtractLength = 80;

/**
 * Port for optional place enrichment. Implementations never throw: a missing
 * or failing Wikipedia page is just "no enrichment" (`null`).
 */
export interface WikipediaProvider {
  readonly provider: "mock" | "mediawiki";
  fetchExtract(wikipediaUrl: string): Promise<WikipediaExtract | null>;
  /** When the place has no wikipediaUrl, search by name + locality then summarize. */
  resolveAndFetch(
    query: WikipediaResolveQuery,
  ): Promise<WikipediaExtract | null>;
}

export const defaultWikipediaUserAgent =
  "Intellitravel/0.1 (travel planner; place enrichment via Wikipedia REST)";

const maxExtractLength = 2000;
const requestTimeoutMs = 10_000;
const defaultLang = "es";
const wikipediaHostPattern = /^([a-z]{2,3}(?:-[a-z]+)?)\.wikipedia\.org$/;

const mockKiyomizuThumb =
  "https://upload.wikimedia.org/wikipedia/commons/thumb/4/4a/Kiyomizu-dera.jpg/320px-Kiyomizu-dera.jpg";

const mockExtracts: ReadonlyMap<string, WikipediaExtract> = new Map([
  [
    "https://es.wikipedia.org/wiki/Kiyomizu-dera",
    {
      extract:
        "Kiyomizu-dera es un templo budista situado en las colinas orientales de Kioto; el conjunto forma parte de los Monumentos históricos de la antigua Kioto (UNESCO). (Texto de ejemplo del proveedor mock.)",
      canonicalUrl: "https://es.wikipedia.org/wiki/Kiyomizu-dera",
      thumbnail: {
        url: mockKiyomizuThumb,
        width: 320,
        height: 213,
      },
      sections: [
        {
          title: "Arquitectura",
          extract:
            "La sala principal se asienta sobre una gran terraza de madera (butai) sostenida por un entramado de pilares; la estructura tradicional se caracteriza por ensamblajes de madera sin clavos metálicos. (Texto de ejemplo del proveedor mock.)",
        },
        {
          title: "Historia",
          extract:
            "El templo está ligado a la escuela Hossō del budismo japonés y a la vida religiosa de Kioto desde la época Heian. (Texto de ejemplo del proveedor mock.)",
        },
      ],
    },
  ],
  [
    "https://es.wikipedia.org/wiki/Museo_de_Bellas_Artes_de_Valencia",
    {
      extract:
        "El Museo de Bellas Artes de Valencia alberga una de las pinacotecas más importantes de España. (Texto de ejemplo del proveedor mock.)",
      canonicalUrl:
        "https://es.wikipedia.org/wiki/Museo_de_Bellas_Artes_de_Valencia",
      thumbnail: null,
      sections: null,
    },
  ],
]);

const mockResolvedByName: ReadonlyMap<string, WikipediaExtract> = new Map([
  [
    "kiyomizu-dera",
    mockExtracts.get("https://es.wikipedia.org/wiki/Kiyomizu-dera")!,
  ],
  [
    "museo de bellas artes de valencia",
    mockExtracts.get(
      "https://es.wikipedia.org/wiki/Museo_de_Bellas_Artes_de_Valencia",
    )!,
  ],
]);

/** Deterministic topic extracts for the agent `search_topic` tool (offline). */
const mockTopicExtracts: ReadonlyArray<{
  needles: readonly string[];
  extract: WikipediaExtract;
}> = [
  {
    needles: ["sengoku", "periodo sengoku"],
    extract: {
      extract:
        "El período Sengoku fue una era de conflictos civiles en Japón (aprox. 1467–1615). Kioto, sede de la corte imperial, sufrió guerras entre clanes samurái y cambios de poder que marcaron la unificación posterior. (Texto de ejemplo del proveedor mock.)",
      canonicalUrl: "https://es.wikipedia.org/wiki/Per%C3%ADodo_Sengoku",
      thumbnail: null,
      sections: null,
    },
  },
  {
    needles: ["guerra de onin", "onin", "historia de kioto"],
    extract: {
      extract:
        "La guerra de Ōnin (1467–1477) devastó Kioto y suele marcar el inicio del período Sengoku. La ciudad imperial quedó dividida entre clanes rivales; barrios y templos sufrieron incendios y saqueos, y el poder de la corte se debilitó durante décadas. (Texto de ejemplo del proveedor mock.)",
      canonicalUrl: "https://es.wikipedia.org/wiki/Guerra_de_%C5%8Cnin",
      thumbnail: null,
      sections: null,
    },
  },
  {
    needles: ["samurai", "samurais"],
    extract: {
      extract:
        "Los samuráis fueron la clase militar dominante en el Japón feudal. En Kioto se conservan castillos, templos y museos vinculados a esa historia. (Texto de ejemplo del proveedor mock.)",
      canonicalUrl: "https://es.wikipedia.org/wiki/Samur%C3%A1i",
      thumbnail: null,
      sections: null,
    },
  },
  {
    needles: ["mercado nishiki", "nishiki market", "platos tradicionales"],
    extract: {
      extract:
        "El mercado Nishiki de Kioto es conocido por productos frescos y platos locales como tsukemono, tofu y pescado preparado. (Texto de ejemplo del proveedor mock.)",
      canonicalUrl: "https://es.wikipedia.org/wiki/Mercado_Nishiki",
      thumbnail: null,
      sections: null,
    },
  },
  {
    needles: [
      "budis",
      "sinto",
      "shinto",
      "budismo y sintoismo",
      "religion in japan",
      "religion en japon",
    ],
    extract: {
      extract:
        "En Japón el budismo y el sintoísmo han coexistido durante siglos: templos budistas y santuarios sintoístas a menudo se visitan en el mismo recorrido cultural. (Texto de ejemplo del proveedor mock.)",
      canonicalUrl: "https://es.wikipedia.org/wiki/Religi%C3%B3n_en_Jap%C3%B3n",
      thumbnail: null,
      sections: null,
    },
  },
];

function mockTopicHit(name: string): WikipediaExtract | null {
  const key = normalizeSearchKey(name);
  // Short POI resolves must not steal topic fixtures (e.g. «Nishiki Market
  // Restaurant» contains «nishiki market»). Exact needle match is allowed for
  // compact `search_topic` queries; substring match only for long queries.
  for (const entry of mockTopicExtracts) {
    const hit = entry.needles.some((needle) => {
      const normalized = normalizeSearchKey(needle);
      if (normalized.length === 0) {
        return false;
      }
      if (key === normalized) {
        return true;
      }
      return key.length >= 48 && key.includes(normalized);
    });
    if (hit) {
      return entry.extract;
    }
  }
  return null;
}

export class MockWikipediaProvider implements WikipediaProvider {
  readonly provider = "mock" as const;

  fetchExtract(wikipediaUrl: string): Promise<WikipediaExtract | null> {
    return Promise.resolve(mockExtracts.get(wikipediaUrl) ?? null);
  }

  resolveAndFetch(
    query: WikipediaResolveQuery,
  ): Promise<WikipediaExtract | null> {
    const key = normalizeSearchKey(query.name);
    if (key.length === 0) {
      return Promise.resolve(null);
    }
    return Promise.resolve(
      mockResolvedByName.get(key) ?? mockTopicHit(query.name) ?? null,
    );
  }
}

export type FetchLike = (
  input: string,
  init: { headers: Record<string, string>; signal: AbortSignal },
) => Promise<Pick<Response, "ok" | "json">>;

export interface MediawikiWikipediaSettings {
  userAgent: string;
  /** Minimum gap between outbound Wikipedia calls; `0` in unit tests. */
  minIntervalMs?: number;
}

/** Wikipedia REST `page/summary` + opensearch; no API key, identifying User-Agent required. */
const wikipediaCacheTtlMs = 6 * 60 * 60 * 1000;
const wikipediaNegativeTtlMs = 30 * 60 * 1000;

export class MediawikiWikipediaProvider implements WikipediaProvider {
  readonly provider = "mediawiki" as const;
  private readonly cache = new TtlMemoryCache<WikipediaExtract | null>({
    ttlMs: wikipediaCacheTtlMs,
    negativeTtlMs: wikipediaNegativeTtlMs,
    maxEntries: 400,
  });
  private readonly resolveCache = new TtlMemoryCache<WikipediaExtract | null>({
    ttlMs: wikipediaCacheTtlMs,
    negativeTtlMs: wikipediaNegativeTtlMs,
    maxEntries: 400,
  });
  private gate: Promise<void> = Promise.resolve();
  private lastRequestAt = 0;

  constructor(
    private readonly settings: MediawikiWikipediaSettings,
    private readonly fetchImpl: FetchLike,
  ) {}

  async fetchExtract(wikipediaUrl: string): Promise<WikipediaExtract | null> {
    const cached = this.cache.peek(wikipediaUrl);
    if (cached.hit) {
      return cached.value;
    }

    const target = parseWikipediaUrl(wikipediaUrl);
    if (target === null) {
      return null;
    }

    const result = await this.requestSummary(target);
    // Cache successes and empty summaries; transient HTTP failures stay uncached.
    if (result !== null) {
      this.cache.set(wikipediaUrl, result);
    }
    return result;
  }

  async resolveAndFetch(
    query: WikipediaResolveQuery,
  ): Promise<WikipediaExtract | null> {
    const name = query.name.trim();
    if (name.length < 2) {
      return null;
    }

    const preferred = (query.lang?.trim() || defaultLang).toLowerCase();
    if (!/^[a-z]{2,3}(?:-[a-z]+)?$/.test(preferred)) {
      return null;
    }

    const cacheKey = `${preferred}|${normalizeSearchKey(name)}|${normalizeSearchKey(query.localityHint ?? "")}`;
    const cached = this.resolveCache.peek(cacheKey);
    if (cached.hit) {
      return cached.value;
    }

    const titles = topicTitleCandidates(name);
    const languages = resolveSearchLanguages(preferred);

    // Fast path: try compact / alias titles via REST summary before OpenSearch.
    for (const title of titles) {
      if (title.length > 80 || title.includes("/")) {
        continue;
      }
      const directTitle = title.replace(/\s+/g, "_");
      for (const lang of languages) {
        const direct = await this.requestSummary({
          lang,
          title: directTitle,
        });
        if (
          direct !== null &&
          direct.extract.trim().length >= minUsefulExtractLength &&
          wikipediaTitleMatchesPlace(name, direct.canonicalUrl)
        ) {
          this.resolveCache.set(cacheKey, direct);
          return direct;
        }
        if (
          direct !== null &&
          direct.extract.trim().length > 0 &&
          titles.length === 1 &&
          wikipediaTitleMatchesPlace(name, direct.canonicalUrl)
        ) {
          this.resolveCache.set(cacheKey, direct);
          return direct;
        }
      }
    }

    const pageUrl = await this.searchPageUrl(
      preferred,
      name,
      query.localityHint,
    );
    if (pageUrl === null) {
      this.resolveCache.set(cacheKey, null);
      return null;
    }

    let result = await this.fetchExtract(pageUrl);
    if (
      result !== null &&
      !wikipediaTitleMatchesPlace(name, result.canonicalUrl)
    ) {
      result = null;
    }
    if (
      result !== null &&
      result.extract.trim().length < minUsefulExtractLength &&
      query.localityHint
    ) {
      const retryUrl = await this.searchPageUrl(
        preferred,
        `${name} ${query.localityHint.split(",")[0] ?? ""}`.trim(),
        null,
      );
      if (retryUrl !== null && retryUrl !== pageUrl) {
        const retry = await this.fetchExtract(retryUrl);
        if (
          retry !== null &&
          wikipediaTitleMatchesPlace(name, retry.canonicalUrl) &&
          retry.extract.trim().length > result.extract.trim().length
        ) {
          this.resolveCache.set(cacheKey, retry);
          return retry;
        }
      }
    }
    this.resolveCache.set(cacheKey, result);
    return result;
  }

  /**
   * OpenSearch cascade: name-only first (city suffix often returns zero hits),
   * then name+city; languages `es` then `en` unless the caller fixed `lang`.
   */
  private async searchPageUrl(
    preferredLang: string,
    name: string,
    localityHint: string | null,
  ): Promise<string | null> {
    const languages = resolveSearchLanguages(preferredLang);
    const queries = resolveSearchQueries(name, localityHint);

    for (const lang of languages) {
      for (const search of queries) {
        const found = await this.openSearchOnce(
          lang,
          name,
          search,
          localityHint,
        );
        if (found !== null) {
          return found;
        }
      }
    }
    return null;
  }

  private async openSearchOnce(
    lang: string,
    placeName: string,
    search: string,
    localityHint: string | null,
  ): Promise<string | null> {
    const endpoint = new URL(`https://${lang}.wikipedia.org/w/api.php`);
    endpoint.searchParams.set("action", "opensearch");
    endpoint.searchParams.set("search", search);
    endpoint.searchParams.set("limit", "5");
    endpoint.searchParams.set("namespace", "0");
    endpoint.searchParams.set("format", "json");

    await this.waitForSlot();
    try {
      const response = await this.fetchImpl(endpoint.toString(), {
        headers: {
          accept: "application/json",
          "user-agent": this.settings.userAgent,
        },
        signal: AbortSignal.timeout(requestTimeoutMs),
      });
      if (!response.ok) {
        return null;
      }
      return pickOpenSearchUrl(placeName, await response.json(), localityHint);
    } catch {
      return null;
    }
  }

  private async requestSummary(target: {
    lang: string;
    title: string;
  }): Promise<WikipediaExtract | null> {
    const endpoint = `https://${target.lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(target.title)}`;
    await this.waitForSlot();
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
      const summary = mapSummary(await response.json(), target);
      if (summary === null) {
        return null;
      }
      const sections = await this.requestSections(target);
      return { ...summary, sections };
    } catch {
      return null;
    }
  }

  /**
   * Optional mobile-sections body. Failures return null sections; summary alone
   * still answers the traveler.
   */
  private async requestSections(target: {
    lang: string;
    title: string;
  }): Promise<readonly WikipediaSection[] | null> {
    const endpoint = `https://${target.lang}.wikipedia.org/api/rest_v1/page/mobile-sections/${encodeURIComponent(target.title)}`;
    await this.waitForSlot();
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
      return mapMobileSections(await response.json());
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

export function buildSearchQuery(
  name: string,
  localityHint: string | null,
): string {
  const place = name.trim().replace(/\s+/g, " ");
  const locality = (localityHint ?? "").trim().replace(/\s+/g, " ");
  if (locality.length === 0) {
    return place;
  }
  // Drop country-level noise from geocode labels when present after a comma.
  const city = locality.split(",")[0]?.trim() ?? locality;
  return city.length > 0 ? `${place} ${city}` : place;
}

/** Name alone first; name+city second when the city adds something new. */
export function resolveSearchQueries(
  name: string,
  localityHint: string | null,
): string[] {
  const placeOnly = buildSearchQuery(name, null);
  const withCity = buildSearchQuery(name, localityHint);
  if (withCity === placeOnly) {
    return [placeOnly];
  }
  return [placeOnly, withCity];
}

/** Prefer the requested language, then English when it differs (Google names). */
export function resolveSearchLanguages(preferredLang: string): string[] {
  const preferred = preferredLang.toLowerCase();
  if (preferred === "en") {
    return ["en"];
  }
  return [preferred, "en"];
}

/**
 * Alias titles for compact `search_topic` queries (es/en) so REST summary can
 * hit before a fragile OpenSearch cascade.
 */
export function topicTitleCandidates(name: string): string[] {
  const key = normalizeSearchKey(name);
  const aliases: string[] = [name.trim()];
  if (/religion in japan|religion en japon|budis|sinto|shinto/.test(key)) {
    aliases.push("Religión en Japón", "Religion in Japan");
  }
  if (/periodo sengoku|sengoku/.test(key)) {
    aliases.push("Período Sengoku", "Sengoku period");
  }
  if (/guerra de onin|onin/.test(key)) {
    aliases.push("Guerra de Ōnin", "Ōnin War");
  }
  if (/nishiki|platos tradicionales/.test(key)) {
    aliases.push("Mercado Nishiki", "Nishiki Market");
  }
  if (/samur/.test(key)) {
    aliases.push("Samurái", "Samurai");
  }
  if (
    /\bmuseum of kyoto\b/.test(key) ||
    /\bmuseo (?:de |municipal de )?kioto\b/.test(key)
  ) {
    aliases.push("The Museum of Kyoto", "Museo de Kioto");
  }
  if (
    /\bkyoto national museum\b/.test(key) ||
    /\bmuseo nacional de kioto\b/.test(key)
  ) {
    aliases.push("Kyoto National Museum", "Museo Nacional de Kioto");
  }
  if (/\bmanga\b/.test(key) && /\b(?:kyoto|kioto)\b/.test(key)) {
    aliases.push(
      "Kyoto International Manga Museum",
      "Museo Internacional del Manga de Kioto",
    );
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const alias of aliases) {
    const folded = normalizeSearchKey(alias);
    if (folded.length === 0 || seen.has(folded)) {
      continue;
    }
    seen.add(folded);
    out.push(alias);
  }
  return out;
}

/**
 * Scores OpenSearch hits by title overlap and optional locality; picks the
 * best URL. Rejects empty or non-Wikipedia URLs. Blind first-hit fallback only
 * when every scored candidate is weak but still a valid wiki URL.
 */
export function pickOpenSearchUrl(
  placeName: string,
  body: unknown,
  localityHint: string | null = null,
): string | null {
  if (!Array.isArray(body) || body.length < 4) {
    return null;
  }
  const titles = body[1];
  const urls = body[3];
  if (!Array.isArray(titles) || !Array.isArray(urls)) {
    return null;
  }

  const nameKey = normalizeSearchKey(placeName);
  const nameTokens = significantTokens(nameKey);
  const localityKey = normalizeSearchKey(
    (localityHint ?? "").split(",")[0] ?? "",
  );
  let bestUrl: string | null = null;
  let bestScore = -1;
  let fallback: string | null = null;

  let bestTitleKey = "";
  for (
    let index = 0;
    index < Math.min(titles.length, urls.length);
    index += 1
  ) {
    const title = titles[index];
    const url = urls[index];
    if (typeof title !== "string" || typeof url !== "string") {
      continue;
    }
    if (parseWikipediaUrl(url) === null) {
      continue;
    }
    if (fallback === null) {
      fallback = url;
    }
    const titleKey = normalizeSearchKey(title);
    const score = scoreOpenSearchTitle(
      nameKey,
      nameTokens,
      titleKey,
      localityKey,
      index,
    );
    if (score > bestScore) {
      bestScore = score;
      bestUrl = url;
      bestTitleKey = titleKey;
    }
  }

  // Require a real name overlap. Blind first-hit fallback caused wrong pages
  // (e.g. «Museum of Photography, Seoul» for «The Museum of Kyoto»).
  void fallback;
  if (
    bestUrl !== null &&
    bestScore >= 5 &&
    titleMatchesPlace(nameKey, nameTokens, bestTitleKey)
  ) {
    return bestUrl;
  }
  return null;
}

export function scoreOpenSearchTitle(
  nameKey: string,
  nameTokens: string[],
  titleKey: string,
  localityKey: string,
  index: number,
): number {
  let score = 0;
  if (titleKey.length === 0) {
    return -1;
  }
  if (
    titleKey.includes("desambiguacion") ||
    titleKey.includes("disambiguation")
  ) {
    return -5;
  }
  if (titleKey === nameKey) {
    score += 10;
  } else if (titleKey.includes(nameKey)) {
    score += 6;
  } else if (
    // Avoid scoring the bare city («Kyoto») as a hit for «The Museum of Kyoto».
    nameKey.includes(titleKey) &&
    titleKey.length >= 10 &&
    titleKey.length >= nameKey.length * 0.45
  ) {
    score += 4;
  }
  if (nameTokens.length > 0) {
    const matched = nameTokens.filter((token) => titleKey.includes(token));
    score += matched.length * 2;
    if (matched.length === nameTokens.length) {
      score += 3;
    }
  }
  if (localityKey.length >= 3 && titleKey.includes(localityKey)) {
    score += 4;
  }
  // Slight preference for earlier OpenSearch rank when scores tie elsewhere.
  score += Math.max(0, 3 - index);
  return score;
}

function titleMatchesPlace(
  nameKey: string,
  nameTokens: string[],
  titleKey: string,
): boolean {
  if (nameKey.length === 0 || titleKey.length === 0) {
    return false;
  }
  if (titleKey.includes(nameKey)) {
    return true;
  }
  if (
    nameKey.includes(titleKey) &&
    titleKey.length >= 10 &&
    titleKey.length >= nameKey.length * 0.45
  ) {
    return true;
  }
  const distinctive = distinctivePlaceTokens(nameTokens);
  if (distinctive.length > 0) {
    // Need a distinctive token (kyoto) plus a place-type token when present
    // so the city page alone does not match «The Museum of Kyoto».
    const typeTokens = nameTokens.filter((token) =>
      genericPlaceTokens.has(token),
    );
    const hasDistinctive = distinctive.some((token) =>
      tokenAppearsInTitle(token, titleKey),
    );
    if (!hasDistinctive) {
      return false;
    }
    if (typeTokens.length === 0) {
      return true;
    }
    return typeTokens.some(
      (token) =>
        tokenAppearsInTitle(token, titleKey) ||
        (token === "museum" && titleKey.includes("museo")) ||
        (token === "museo" && titleKey.includes("museum")) ||
        (token === "temple" && titleKey.includes("templo")) ||
        (token === "templo" && titleKey.includes("temple")),
    );
  }
  if (nameTokens.length === 0) {
    return false;
  }
  return nameTokens.every((token) => titleKey.includes(token));
}

const genericPlaceTokens = new Set([
  "the",
  "el",
  "la",
  "los",
  "las",
  "de",
  "del",
  "of",
  "and",
  "museum",
  "museo",
  "temple",
  "templo",
  "shrine",
  "santuario",
  "park",
  "parque",
  "international",
  "internacional",
  "national",
  "nacional",
]);

function distinctivePlaceTokens(nameTokens: string[]): string[] {
  return nameTokens.filter(
    (token) => token.length >= 4 && !genericPlaceTokens.has(token),
  );
}

function tokenAppearsInTitle(token: string, titleKey: string): boolean {
  if (titleKey.includes(token)) {
    return true;
  }
  if (token === "kyoto" && titleKey.includes("kioto")) {
    return true;
  }
  if (token === "kioto" && titleKey.includes("kyoto")) {
    return true;
  }
  return false;
}

/**
 * True when a Wikipedia page URL/title plausibly refers to `placeName`
 * (used after resolve to drop cross-city false positives).
 */
export function wikipediaTitleMatchesPlace(
  placeName: string,
  pageUrlOrTitle: string,
): boolean {
  const nameKey = normalizeSearchKey(placeName);
  const nameTokens = significantTokens(nameKey);
  let titleKey = normalizeSearchKey(pageUrlOrTitle);
  const wikiIdx = pageUrlOrTitle.lastIndexOf("/wiki/");
  if (wikiIdx >= 0) {
    const raw =
      pageUrlOrTitle.slice(wikiIdx + "/wiki/".length).split("#")[0] ?? "";
    try {
      titleKey = normalizeSearchKey(decodeURIComponent(raw.replace(/_/g, " ")));
    } catch {
      titleKey = normalizeSearchKey(raw.replace(/_/g, " "));
    }
  }
  if (!titleMatchesPlace(nameKey, nameTokens, titleKey)) {
    return false;
  }
  // Reject a different city when the place name carries Kyoto/Kioto.
  if (/\b(?:kyoto|kioto)\b/.test(nameKey)) {
    if (
      /\b(?:seoul|seul|tokyo|tokio|osaka|nara|nagoya)\b/.test(titleKey) &&
      !/\b(?:kyoto|kioto)\b/.test(titleKey)
    ) {
      return false;
    }
  }
  return true;
}

function significantTokens(normalized: string): string[] {
  return normalized
    .split(" ")
    .map((part) => part.trim())
    .filter((part) => part.length >= 3);
}

export function normalizeSearchKey(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[_/]+/g, " ")
    .replace(/[^\p{L}\p{N}\s-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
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
    thumbnail: mapThumbnail(record.thumbnail),
    sections: null,
  };
}

const maxSectionExtractLength = 900;
const maxSectionsKept = 12;

/** Flattens REST mobile-sections into titled plain-text chunks. */
export function mapMobileSections(
  body: unknown,
): readonly WikipediaSection[] | null {
  if (typeof body !== "object" || body === null) {
    return null;
  }
  const record = body as Record<string, unknown>;
  const chunks: WikipediaSection[] = [];
  for (const key of ["lead", "remaining"] as const) {
    const block = record[key];
    if (typeof block !== "object" || block === null) {
      continue;
    }
    const sections = (block as Record<string, unknown>).sections;
    if (!Array.isArray(sections)) {
      continue;
    }
    for (const entry of sections) {
      if (typeof entry !== "object" || entry === null) {
        continue;
      }
      const row = entry as Record<string, unknown>;
      const html = firstText(row.text);
      if (html === null) {
        continue;
      }
      const plain = extractReadableText(html)
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, maxSectionExtractLength);
      if (plain.length < 40) {
        continue;
      }
      const title =
        firstText(row.line) ??
        (chunks.length === 0 ? "Introducción" : `Sección ${chunks.length + 1}`);
      chunks.push({ title: title.slice(0, 120), extract: plain });
      if (chunks.length >= maxSectionsKept) {
        return chunks;
      }
    }
  }
  return chunks.length > 0 ? chunks : null;
}

/** Only Wikimedia Commons HTTPS thumbs; drop other hosts/schemes. */
export function mapThumbnail(value: unknown): WikipediaThumbnail | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }
  const record = value as Record<string, unknown>;
  const source = firstText(record.source);
  if (source === null) {
    return null;
  }
  let url: URL;
  try {
    url = new URL(source);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.hostname !== "upload.wikimedia.org") {
    return null;
  }
  const width =
    typeof record.width === "number" &&
    Number.isFinite(record.width) &&
    record.width > 0
      ? Math.min(Math.round(record.width), 4000)
      : null;
  const height =
    typeof record.height === "number" &&
    Number.isFinite(record.height) &&
    record.height > 0
      ? Math.min(Math.round(record.height), 4000)
      : null;
  return { url: url.toString(), width, height };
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
