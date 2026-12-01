import { describe, expect, it } from "vitest";
import { readEnv } from "./env.js";

const base = {
  DATABASE_URL: "postgresql://travelmind:travelmind@127.0.0.1:5434/travelmind",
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

  it("accepts nominatim with a contact user-agent", () => {
    const env = readEnv({
      ...base,
      GEOCODING_PROVIDER: "nominatim",
      OSM_APP_USER_AGENT: "TravelMind/0.1 (contact: you@example.com)",
    });

    expect(env.GEOCODING_PROVIDER).toBe("nominatim");
  });

  it("rejects nominatim with the placeholder user-agent", () => {
    expect(() =>
      readEnv({
        ...base,
        GEOCODING_PROVIDER: "nominatim",
        OSM_APP_USER_AGENT: "TravelMind/0.1 (contact: replace-with-your-email)",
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

  it("exposes MAP_STYLE_URL through mapStyleUrl", () => {
    const env = readEnv({
      ...base,
      MAP_STYLE_URL: "https://example.com/style.json",
    });
    expect(env.mapStyleUrl).toBe("https://example.com/style.json");
  });
});
