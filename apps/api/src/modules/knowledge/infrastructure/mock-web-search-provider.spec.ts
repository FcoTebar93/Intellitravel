import { describe, expect, it } from "vitest";
import { MockWebSearchProvider } from "./mock-web-search-provider.js";

describe("MockWebSearchProvider", () => {
  it("returns empty by default (no silent Kyoto fixtures)", async () => {
    const provider = new MockWebSearchProvider();
    await expect(provider.search("Kyoto temples")).resolves.toEqual([]);
  });

  it("filters seeded results without inventing content", async () => {
    const provider = new MockWebSearchProvider([
      {
        title: "Official museum",
        url: "https://example.com/museum",
        snippet: "Current exhibitions at the museum.",
        provider: "mock",
        retrievedAt: new Date("2026-01-01T00:00:00.000Z"),
        language: "es",
      },
    ]);
    const hits = await provider.search("museum");
    expect(hits).toHaveLength(1);
    expect(hits[0]?.url).toBe("https://example.com/museum");
  });
});
