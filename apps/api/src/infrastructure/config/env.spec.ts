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
});
