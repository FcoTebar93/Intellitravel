import { describe, expect, it } from "vitest";
import { readEnv } from "./env.js";

const base = {
  DATABASE_URL:
    "postgresql://intellitravel:intellitravel@127.0.0.1:5434/intellitravel",
};

describe("readEnv", () => {
  it("starts in mock without a language-model key", () => {
    expect(readEnv(base).languageModel).toBe("mock");
  });

  it("accepts gemini from PROVIDER_MODE when the key and model are set", () => {
    const env = readEnv({
      ...base,
      PROVIDER_MODE: "gemini",
      LLM_PROVIDER: "mock",
      GEMINI_API_KEY: "secret",
      GEMINI_MODEL: "gemini-3.5-flash",
    });

    expect(env.languageModel).toBe("gemini");
  });

  it("accepts gemini from LLM_PROVIDER while data providers stay mock", () => {
    const env = readEnv({
      ...base,
      PROVIDER_MODE: "mock",
      LLM_PROVIDER: "gemini",
      GEMINI_API_KEY: "secret",
      GEMINI_MODEL: "gemini-3.5-flash",
    });

    expect(env.PROVIDER_MODE).toBe("mock");
    expect(env.languageModel).toBe("gemini");
  });

  it("rejects gemini without credentials", () => {
    expect(() =>
      readEnv({
        ...base,
        PROVIDER_MODE: "gemini",
      }),
    ).toThrow(/GEMINI_API_KEY/);
  });

  it("accepts groq from LLM_PROVIDER when the key is set", () => {
    const env = readEnv({
      ...base,
      LLM_PROVIDER: "groq",
      GROQ_API_KEY: "gsk-test",
    });

    expect(env.languageModel).toBe("groq");
    expect(env.GROQ_MODEL).toBe("openai/gpt-oss-20b");
  });

  it("rejects groq without a key", () => {
    expect(() =>
      readEnv({
        ...base,
        LLM_PROVIDER: "groq",
      }),
    ).toThrow(/GROQ_API_KEY/);
  });

  it("accepts nominatim with a contact user-agent", () => {
    const env = readEnv({
      ...base,
      GEOCODING_PROVIDER: "nominatim",
      OSM_APP_USER_AGENT: "Intellitravel/0.1 (contact: you@example.com)",
    });

    expect(env.GEOCODING_PROVIDER).toBe("nominatim");
  });

  it("rejects nominatim with the placeholder user-agent", () => {
    expect(() =>
      readEnv({
        ...base,
        GEOCODING_PROVIDER: "nominatim",
        OSM_APP_USER_AGENT:
          "Intellitravel/0.1 (contact: replace-with-your-email)",
      }),
    ).toThrow(/OSM_APP_USER_AGENT/);
  });

  it("requires a contact user-agent for overpass", () => {
    expect(() =>
      readEnv({
        ...base,
        PLACES_PROVIDER: "overpass",
      }),
    ).toThrow(/OSM_APP_USER_AGENT/);
  });

  it("uses the default Overpass mirrors when OVERPASS_ENDPOINTS is empty", () => {
    expect(readEnv(base).overpassEndpoints).toEqual([
      "https://overpass-api.de/api/interpreter",
      "https://overpass.kumi.systems/api/interpreter",
      "https://overpass.openstreetmap.fr/api/interpreter",
    ]);
    expect(
      readEnv({ ...base, OVERPASS_ENDPOINTS: " , " }).overpassEndpoints,
    ).toHaveLength(3);
  });

  it("parses OVERPASS_ENDPOINTS trimming blanks", () => {
    const env = readEnv({
      ...base,
      OVERPASS_ENDPOINTS:
        " https://a.example.com/api/interpreter , ,https://b.example.com/api/interpreter ",
    });

    expect(env.overpassEndpoints).toEqual([
      "https://a.example.com/api/interpreter",
      "https://b.example.com/api/interpreter",
    ]);
  });

  it("rejects non-https or malformed Overpass endpoints", () => {
    expect(() =>
      readEnv({
        ...base,
        OVERPASS_ENDPOINTS: "http://overpass.example.com/api/interpreter",
      }),
    ).toThrow(/OVERPASS_ENDPOINTS/);
    expect(() => readEnv({ ...base, OVERPASS_ENDPOINTS: "not a url" })).toThrow(
      /OVERPASS_ENDPOINTS/,
    );
  });

  it("defaults VALHALLA_BASE_URL and keeps routing on mock", () => {
    const env = readEnv(base);

    expect(env.ROUTING_PROVIDER).toBe("mock");
    expect(env.VALHALLA_BASE_URL).toBe("https://valhalla.bwnkl.de");
  });

  it("accepts valhalla and trims the base URL", () => {
    const env = readEnv({
      ...base,
      ROUTING_PROVIDER: "valhalla",
      VALHALLA_BASE_URL: "  https://valhalla.example.com/// ",
      OSM_APP_USER_AGENT: "Intellitravel/0.1 (contact: you@example.com)",
    });

    expect(env.ROUTING_PROVIDER).toBe("valhalla");
    expect(env.VALHALLA_BASE_URL).toBe("https://valhalla.example.com");
  });

  it("requires a contact user-agent for valhalla", () => {
    expect(() => readEnv({ ...base, ROUTING_PROVIDER: "valhalla" })).toThrow(
      /OSM_APP_USER_AGENT/,
    );
  });

  it("rejects a non-https or malformed VALHALLA_BASE_URL for valhalla", () => {
    const valhalla = {
      ...base,
      ROUTING_PROVIDER: "valhalla",
      OSM_APP_USER_AGENT: "Intellitravel/0.1 (contact: you@example.com)",
    };

    expect(() =>
      readEnv({
        ...valhalla,
        VALHALLA_BASE_URL: "http://valhalla.example.com",
      }),
    ).toThrow(/VALHALLA_BASE_URL/);
    expect(() =>
      readEnv({ ...valhalla, VALHALLA_BASE_URL: "not a url" }),
    ).toThrow(/VALHALLA_BASE_URL/);
  });

  it("exposes MAP_STYLE_URL through mapStyleUrl", () => {
    const env = readEnv({
      ...base,
      MAP_STYLE_URL: "https://example.com/style.json",
    });
    expect(env.mapStyleUrl).toBe("https://example.com/style.json");
  });

  it("defaults demo and inbound limits for local development", () => {
    const env = readEnv(base);
    expect(env.DEMO_READ_ONLY).toBe(false);
    expect(env.API_RATE_LIMIT_MAX).toBe(120);
    expect(env.API_RATE_LIMIT_WINDOW_MS).toBe(60_000);
    expect(env.API_BODY_LIMIT).toBe("64kb");
  });

  it("parses DEMO_READ_ONLY from string flags", () => {
    expect(readEnv({ ...base, DEMO_READ_ONLY: "true" }).DEMO_READ_ONLY).toBe(
      true,
    );
    expect(readEnv({ ...base, DEMO_READ_ONLY: "1" }).DEMO_READ_ONLY).toBe(true);
    expect(readEnv({ ...base, DEMO_READ_ONLY: "false" }).DEMO_READ_ONLY).toBe(
      false,
    );
  });

  it("rejects an invalid API_BODY_LIMIT", () => {
    expect(() => readEnv({ ...base, API_BODY_LIMIT: "64" })).toThrow(
      /API_BODY_LIMIT/,
    );
  });

  it("requires a Google Maps key when any Google adapter is selected", () => {
    expect(() => readEnv({ ...base, PLACES_PROVIDER: "google" })).toThrow(
      /GOOGLE_MAPS_API_KEY/,
    );
    const env = readEnv({
      ...base,
      GEOCODING_PROVIDER: "google",
      PLACES_PROVIDER: "google",
      ROUTING_PROVIDER: "google",
      GOOGLE_MAPS_API_KEY: "test-key",
    });
    expect(env.GOOGLE_MAPS_API_KEY).toBe("test-key");
  });
});
