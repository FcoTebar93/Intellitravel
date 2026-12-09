import { describe, expect, it } from "vitest";
import {
  chunkText,
  contentHash,
  domainOf,
  normalizeUrl,
} from "./content-utils.js";

describe("content-utils", () => {
  it("hashes content stably", () => {
    expect(contentHash("abc")).toBe(contentHash("abc"));
    expect(contentHash("abc")).not.toBe(contentHash("abcd"));
  });

  it("normalizes URLs", () => {
    expect(normalizeUrl("https://example.com/path/#frag")).toBe(
      "https://example.com/path",
    );
    expect(normalizeUrl("not-a-url")).toBeNull();
  });

  it("extracts domains", () => {
    expect(domainOf("https://www.example.com/a")).toBe("www.example.com");
  });

  it("chunks long text without exceeding maxChunks", () => {
    const text = "palabra ".repeat(200);
    const chunks = chunkText(text, 3, 40);
    expect(chunks.length).toBeLessThanOrEqual(3);
    expect(chunks.every((chunk) => chunk.length > 0)).toBe(true);
  });
});
