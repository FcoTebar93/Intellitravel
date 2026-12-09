import { z } from "zod";

const providerModeSchema = z.enum(["mock", "gemini", "groq"]);
const llmProviderSchema = z.enum(["mock", "gemini", "groq"]);
export const defaultGroqModel = "openai/gpt-oss-20b";
const geocodingProviderSchema = z.enum(["mock", "nominatim", "google"]);
const placesProviderSchema = z.enum(["mock", "overpass", "google"]);
const wikipediaProviderSchema = z.enum(["mock", "mediawiki"]);
const wikidataProviderSchema = z.enum(["mock", "wikidata"]);
const openingHoursProviderSchema = z.enum(["mock", "google"]);
const officialSiteProviderSchema = z.enum(["mock", "http"]);
const placeWebsiteProviderSchema = z.enum(["mock", "http"]);
const routingProviderSchema = z.enum(["mock", "osrm", "valhalla", "google"]);
const webSearchProviderSchema = z.enum(["mock", "tavily", "brave"]);
const embeddingProviderSchema = z.enum(["mock"]);
const topicPackProviderSchema = z.enum(["none", "fixture"]);

export const defaultValhallaBaseUrl = "https://valhalla.bwnkl.de";

function normalizeBaseUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, "");
  return trimmed.length > 0 ? trimmed : defaultValhallaBaseUrl;
}

export const defaultOverpassEndpoints: readonly string[] = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
  "https://overpass.openstreetmap.fr/api/interpreter",
];

function parseEndpointList(raw: string): string[] {
  return raw
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}

function isHttpsUrl(value: string): boolean {
  if (!z.url().safeParse(value).success) {
    return false;
  }
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

const envBoolean = z.preprocess((value) => {
  if (typeof value === "boolean") {
    return value;
  }
  if (typeof value !== "string") {
    return false;
  }
  const normalized = value.trim().toLowerCase();
  return normalized === "true" || normalized === "1";
}, z.boolean());

const envSchema = z
  .object({
    PORT: z.coerce.number().int().positive().default(3000),
    DATABASE_URL: z.string().min(1),
    WEB_ORIGIN: z.url().default("http://localhost:5173"),
    DEMO_READ_ONLY: envBoolean.default(false),
    /** Máximo de peticiones por IP y ventana. 0 desactiva el límite. */
    API_RATE_LIMIT_MAX: z.coerce.number().int().min(0).default(120),
    API_RATE_LIMIT_WINDOW_MS: z.coerce
      .number()
      .int()
      .positive()
      .default(60_000),
    /** Límite del body JSON (p. ej. 64kb). */
    API_BODY_LIMIT: z
      .string()
      .trim()
      .regex(/^\d+(kb|mb)$/i, "Use a size like 64kb or 1mb.")
      .default("64kb"),
    PROVIDER_MODE: providerModeSchema.default("mock"),
    LLM_PROVIDER: llmProviderSchema.default("mock"),
    GEMINI_API_KEY: z.string().default(""),
    GEMINI_MODEL: z.string().trim().default(""),
    GROQ_API_KEY: z.string().default(""),
    GROQ_MODEL: z.string().trim().default(defaultGroqModel),
    GEOCODING_PROVIDER: geocodingProviderSchema.default("mock"),
    PLACES_PROVIDER: placesProviderSchema.default("mock"),
    WIKIPEDIA_PROVIDER: wikipediaProviderSchema.default("mock"),
    WIKIDATA_PROVIDER: wikidataProviderSchema.default("mock"),
    OPENING_HOURS_PROVIDER: openingHoursProviderSchema.default("mock"),
    OFFICIAL_SITE_PROVIDER: officialSiteProviderSchema.default("mock"),
    PLACE_WEBSITE_PROVIDER: placeWebsiteProviderSchema.default("mock"),
    ROUTING_PROVIDER: routingProviderSchema.default("mock"),
    WEB_SEARCH_PROVIDER: webSearchProviderSchema.default("mock"),
    TAVILY_API_KEY: z.string().default(""),
    BRAVE_SEARCH_API_KEY: z.string().default(""),
    EMBEDDING_PROVIDER: embeddingProviderSchema.default("mock"),
    TOPIC_PACK_PROVIDER: topicPackProviderSchema.default("none"),
    KNOWLEDGE_WORKER_ENABLED: envBoolean.default(true),
    KNOWLEDGE_WORKER_POLL_MS: z.coerce
      .number()
      .int()
      .positive()
      .default(2_000),
    KNOWLEDGE_MAX_SEARCHES_PER_BUILD: z.coerce
      .number()
      .int()
      .min(0)
      .default(8),
    KNOWLEDGE_MAX_PAGES_PER_ENTITY: z.coerce
      .number()
      .int()
      .min(0)
      .default(3),
    KNOWLEDGE_MAX_CHUNKS_PER_DOCUMENT: z.coerce
      .number()
      .int()
      .min(1)
      .default(8),
    KNOWLEDGE_PROVIDER_TIMEOUT_MS: z.coerce
      .number()
      .int()
      .positive()
      .default(10_000),
    KNOWLEDGE_MAX_JOB_ATTEMPTS: z.coerce.number().int().min(1).default(3),
    VALHALLA_BASE_URL: z
      .string()
      .default(defaultValhallaBaseUrl)
      .transform(normalizeBaseUrl),
    MAP_STYLE_URL: z.string().trim().default(""),
    OSM_APP_USER_AGENT: z.string().trim().default(""),
    OVERPASS_ENDPOINTS: z.string().trim().default(""),
    GOOGLE_MAPS_API_KEY: z.string().default(""),
  })
  .superRefine((value, context) => {
    for (const endpoint of parseEndpointList(value.OVERPASS_ENDPOINTS)) {
      if (!isHttpsUrl(endpoint)) {
        context.addIssue({
          code: "custom",
          path: ["OVERPASS_ENDPOINTS"],
          message: "Each endpoint must be a valid https URL.",
        });
        break;
      }
    }

    const languageModel = languageModelOf(value);
    if (languageModel === "gemini") {
      if (value.GEMINI_API_KEY.trim().length === 0) {
        context.addIssue({
          code: "custom",
          path: ["GEMINI_API_KEY"],
          message: "Required when the language model is gemini.",
        });
      }

      if (!/^[\w.-]+$/.test(value.GEMINI_MODEL)) {
        context.addIssue({
          code: "custom",
          path: ["GEMINI_MODEL"],
          message: "Required when the language model is gemini.",
        });
      }
    }

    if (languageModel === "groq") {
      if (value.GROQ_API_KEY.trim().length === 0) {
        context.addIssue({
          code: "custom",
          path: ["GROQ_API_KEY"],
          message: "Required when the language model is groq.",
        });
      }

      if (!/^[\w./-]+$/.test(value.GROQ_MODEL)) {
        context.addIssue({
          code: "custom",
          path: ["GROQ_MODEL"],
          message: "Required when the language model is groq.",
        });
      }
    }

    if (value.MAP_STYLE_URL.length > 0) {
      const parsed = z.url().safeParse(value.MAP_STYLE_URL);
      if (!parsed.success) {
        context.addIssue({
          code: "custom",
          path: ["MAP_STYLE_URL"],
          message: "Must be a valid URL when set.",
        });
      }
    }

    if (
      value.ROUTING_PROVIDER === "valhalla" &&
      !isHttpsUrl(value.VALHALLA_BASE_URL)
    ) {
      context.addIssue({
        code: "custom",
        path: ["VALHALLA_BASE_URL"],
        message: "Must be a valid https URL when ROUTING_PROVIDER=valhalla.",
      });
    }

    const needsGoogleKey =
      value.GEOCODING_PROVIDER === "google" ||
      value.PLACES_PROVIDER === "google" ||
      value.ROUTING_PROVIDER === "google" ||
      value.OPENING_HOURS_PROVIDER === "google";
    if (needsGoogleKey && value.GOOGLE_MAPS_API_KEY.trim().length === 0) {
      context.addIssue({
        code: "custom",
        path: ["GOOGLE_MAPS_API_KEY"],
        message:
          "Required when geocoding, places, routing or opening hours uses Google Maps Platform.",
      });
    }

    if (
      value.WEB_SEARCH_PROVIDER === "tavily" &&
      value.TAVILY_API_KEY.trim().length === 0
    ) {
      context.addIssue({
        code: "custom",
        path: ["TAVILY_API_KEY"],
        message: "Required when WEB_SEARCH_PROVIDER=tavily.",
      });
    }

    if (
      value.WEB_SEARCH_PROVIDER === "brave" &&
      value.BRAVE_SEARCH_API_KEY.trim().length === 0
    ) {
      context.addIssue({
        code: "custom",
        path: ["BRAVE_SEARCH_API_KEY"],
        message: "Required when WEB_SEARCH_PROVIDER=brave.",
      });
    }

    const needsOsmAgent =
      value.GEOCODING_PROVIDER === "nominatim" ||
      value.PLACES_PROVIDER === "overpass" ||
      value.ROUTING_PROVIDER === "osrm" ||
      value.ROUTING_PROVIDER === "valhalla";
    if (!needsOsmAgent) {
      return;
    }

    if (!isValidOsmUserAgent(value.OSM_APP_USER_AGENT)) {
      context.addIssue({
        code: "custom",
        path: ["OSM_APP_USER_AGENT"],
        message:
          "Required when Nominatim, Overpass, OSRM or Valhalla is enabled. Use App/version (contact: you@example.com).",
      });
    }
  })
  .transform((value) => ({
    ...value,
    languageModel: languageModelOf(value),
    mapStyleUrl: value.MAP_STYLE_URL.length > 0 ? value.MAP_STYLE_URL : null,
    overpassEndpoints: overpassEndpointsOf(value.OVERPASS_ENDPOINTS),
  }));

export type AppEnv = z.infer<typeof envSchema>;

export function readEnv(source: NodeJS.ProcessEnv = process.env): AppEnv {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const message = parsed.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid environment: ${message}`);
  }

  return parsed.data;
}

function overpassEndpointsOf(raw: string): string[] {
  const endpoints = parseEndpointList(raw);
  return endpoints.length > 0 ? endpoints : [...defaultOverpassEndpoints];
}

function languageModelOf(value: {
  PROVIDER_MODE: "mock" | "gemini" | "groq";
  LLM_PROVIDER: "mock" | "gemini" | "groq";
}): "mock" | "gemini" | "groq" {
  if (value.LLM_PROVIDER === "groq" || value.PROVIDER_MODE === "groq") {
    return "groq";
  }
  if (value.LLM_PROVIDER === "gemini" || value.PROVIDER_MODE === "gemini") {
    return "gemini";
  }

  return "mock";
}

function isValidOsmUserAgent(value: string): boolean {
  if (value.length === 0) {
    return false;
  }

  if (/replace-with-your-email/i.test(value)) {
    return false;
  }

  return /^.+\s+\(contact:\s*\S+@\S+\)$/i.test(value);
}
