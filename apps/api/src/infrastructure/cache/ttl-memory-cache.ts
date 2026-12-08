/**
 * Bounded in-memory TTL cache for external provider adapters (Epic 9.5).
 * No Redis; process-local only. Safe for mock (callers never require network).
 */

export interface TtlMemoryCacheOptions {
  /** Positive-entry lifetime in ms. */
  ttlMs: number;
  /** Optional shorter lifetime for cached misses (`null` / undefined values). */
  negativeTtlMs?: number;
  /** Soft cap on entries; oldest insertion order is evicted. */
  maxEntries?: number;
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

export class TtlMemoryCache<T> {
  private readonly store = new Map<string, CacheEntry<T>>();
  private readonly ttlMs: number;
  private readonly negativeTtlMs: number;
  private readonly maxEntries: number;

  constructor(options: TtlMemoryCacheOptions) {
    this.ttlMs = Math.max(1, options.ttlMs);
    this.negativeTtlMs = Math.max(
      1,
      options.negativeTtlMs ?? options.ttlMs,
    );
    this.maxEntries = Math.max(1, options.maxEntries ?? 500);
  }

  /** Miss → `undefined`. A cached `null` is a hit (caller must use `peek` to tell). */
  get(key: string): T | undefined {
    const peeked = this.peek(key);
    return peeked.hit ? peeked.value : undefined;
  }

  peek(key: string): { hit: true; value: T } | { hit: false } {
    const entry = this.store.get(key);
    if (entry === undefined) {
      return { hit: false };
    }
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return { hit: false };
    }
    // Refresh insertion order for crude LRU among hits.
    this.store.delete(key);
    this.store.set(key, entry);
    return { hit: true, value: entry.value };
  }

  set(key: string, value: T): void {
    const ttl =
      value === null || value === undefined
        ? this.negativeTtlMs
        : this.ttlMs;
    while (this.store.size >= this.maxEntries && !this.store.has(key)) {
      const oldest = this.store.keys().next().value;
      if (oldest === undefined) {
        break;
      }
      this.store.delete(oldest);
    }
    this.store.set(key, {
      value,
      expiresAt: Date.now() + ttl,
    });
  }

  delete(key: string): void {
    this.store.delete(key);
  }

  clear(): void {
    this.store.clear();
  }

  get size(): number {
    return this.store.size;
  }
}
