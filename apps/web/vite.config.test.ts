import { existsSync } from "node:fs";
import path from "node:path";
import { loadEnv } from "vite";
import { describe, expect, it } from "vitest";
import config from "./vite.config.js";

describe("vite env", () => {
  it("reads the workspace root and exposes only the public prefix", () => {
    const envDir = config.envDir;
    expect(typeof envDir).toBe("string");
    expect(existsSync(path.join(envDir as string, "pnpm-workspace.yaml"))).toBe(
      true,
    );
    expect(config.envPrefix).toBe("VITE_");

    const loaded = loadEnv("development", envDir as string, "VITE_");
    for (const key of Object.keys(loaded)) {
      expect(key.startsWith("VITE_")).toBe(true);
    }
  });
});
