import { z } from "zod";

const providerModeSchema = z.enum(["mock", "gemini"]);
const llmProviderSchema = z.enum(["mock", "gemini"]);
const geocodingProviderSchema = z.enum(["mock", "nominatim"]);
const placesProviderSchema = z.enum(["mock", "overpass"]);
const routingProviderSchema = z.enum(["mock", "osrm"]);

const envSchema = z
  .object({
    PORT: z.coerce.number().int().positive().default(3000),
    DATABASE_URL: z.string().min(1),
    WEB_ORIGIN: z.url().default("http://localhost:5173"),
    PROVIDER_MODE: providerModeSchema.default("mock"),
    LLM_PROVIDER: llmProviderSchema.default("mock"),
    GEMINI_API_KEY: z.string().default(""),
    GEMINI_MODEL: z.string().trim().default(""),
    GEOCODING_PROVIDER: geocodingProviderSchema.default("mock"),
    PLACES_PROVIDER: placesProviderSchema.default("mock"),
    ROUTING_PROVIDER: routingProviderSchema.default("mock"),
    MAP_STYLE_URL: z.string().trim().default(""),
    OSM_APP_USER_AGENT: z.string().trim().default(""),
  })
  .superRefine((value, context) => {
    if (languageModelOf(value) === "gemini") {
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

    const needsOsmAgent =
      value.GEOCODING_PROVIDER === "nominatim" ||
      value.PLACES_PROVIDER === "overpass" ||
      value.ROUTING_PROVIDER === "osrm";
    if (!needsOsmAgent) {
      return;
    }

    if (!isValidOsmUserAgent(value.OSM_APP_USER_AGENT)) {
      context.addIssue({
        code: "custom",
        path: ["OSM_APP_USER_AGENT"],
        message:
          "Required when Nominatim, Overpass or OSRM is enabled. Use App/version (contact: you@example.com).",
      });
    }
  })
  .transform((value) => ({
    ...value,
    languageModel: languageModelOf(value),
    mapStyleUrl: value.MAP_STYLE_URL.length > 0 ? value.MAP_STYLE_URL : null,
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

function languageModelOf(value: {
  PROVIDER_MODE: "mock" | "gemini";
  LLM_PROVIDER: "mock" | "gemini";
}): "mock" | "gemini" {
  if (value.PROVIDER_MODE === "gemini" || value.LLM_PROVIDER === "gemini") {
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
