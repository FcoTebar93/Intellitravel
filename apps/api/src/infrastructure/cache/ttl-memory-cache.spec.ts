import { describe, expect, it, vi } from "vitest";
import { TtlMemoryCache } from "./ttl-memory-cache.js";

describe("TtlMemoryCache", () => {
  it("returns hits within TTL and misses after expiry", () => {
    vi.useFakeTimers();
    const cache = new TtlMemoryCache<string>({ ttlMs: 1_000 });
    cache.set("a", "one");
    expect(cache.peek("a")).toEqual({ hit: true, value: "one" });
    vi.advanceTimersByTime(1_001);
    expect(cache.peek("a")).toEqual({ hit: false });
    vi.useRealTimers();
  });

  it("uses a shorter TTL for null misses", () => {
    vi.useFakeTimers();
    const cache = new TtlMemoryCache<string | null>({
      ttlMs: 10_000,
      negativeTtlMs: 500,
    });
    cache.set("miss", null);
    expect(cache.peek("miss")).toEqual({ hit: true, value: null });
    vi.advanceTimersByTime(501);
    expect(cache.peek("miss")).toEqual({ hit: false });
    vi.useRealTimers();
  });

  it("evicts oldest entries when over maxEntries", () => {
    const cache = new TtlMemoryCache<number>({
      ttlMs: 60_000,
      maxEntries: 2,
    });
    cache.set("a", 1);
    cache.set("b", 2);
    cache.set("c", 3);
    expect(cache.peek("a").hit).toBe(false);
    expect(cache.peek("b")).toEqual({ hit: true, value: 2 });
    expect(cache.peek("c")).toEqual({ hit: true, value: 3 });
  });
});
