import { describe, expect, it } from "vitest";
import { EMBEDDING_DIMENSIONS } from "../../../infrastructure/database/schema.js";
import { MockEmbeddingProvider } from "./mock-embedding-provider.js";

describe("MockEmbeddingProvider", () => {
  it("returns deterministic unit-ish vectors", async () => {
    const provider = new MockEmbeddingProvider();
    const [a] = await provider.embed(["Kyoto temples"]);
    const [b] = await provider.embed(["Kyoto temples"]);
    const [c] = await provider.embed(["Valencia paella"]);
    expect(a).toHaveLength(EMBEDDING_DIMENSIONS);
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
    const norm = Math.sqrt((a ?? []).reduce((sum, n) => sum + n * n, 0));
    expect(norm).toBeCloseTo(1, 5);
  });
});
