import type {
  WebSearchOptions,
  WebSearchProvider,
  WebSearchResult,
} from "../domain/web-search-provider.js";

/**
 * Offline SERP for tests. Returns empty by default; seed via constructor for
 * controlled scenarios. Never returns Kyoto fixture texts as a silent fallback.
 */
export class MockWebSearchProvider implements WebSearchProvider {
  readonly name = "mock";

  constructor(
    private readonly seeded: readonly WebSearchResult[] = [],
  ) {}

  async search(
    query: string,
    options?: WebSearchOptions,
  ): Promise<readonly WebSearchResult[]> {
    const needle = query.trim().toLocaleLowerCase();
    if (needle.length === 0) {
      return [];
    }
    const limit = options?.maxResults ?? 5;
    return this.seeded
      .filter(
        (item) =>
          item.title.toLocaleLowerCase().includes(needle) ||
          item.snippet.toLocaleLowerCase().includes(needle),
      )
      .slice(0, limit);
  }

  async healthCheck(): Promise<boolean> {
    return true;
  }
}
