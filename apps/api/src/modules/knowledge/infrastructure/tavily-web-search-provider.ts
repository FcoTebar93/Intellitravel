import type {
  WebSearchOptions,
  WebSearchProvider,
  WebSearchResult,
} from "../domain/web-search-provider.js";

interface TavilyResponse {
  results?: Array<{
    title?: string;
    url?: string;
    content?: string;
  }>;
}

export class TavilyWebSearchProvider implements WebSearchProvider {
  readonly name = "tavily";

  constructor(
    private readonly options: {
      apiKey: string;
      timeoutMs: number;
      fetchImpl?: typeof fetch;
    },
  ) {}

  async search(
    query: string,
    searchOptions?: WebSearchOptions,
  ): Promise<readonly WebSearchResult[]> {
    const trimmed = query.trim();
    if (trimmed.length === 0) {
      return [];
    }

    const fetchImpl = this.options.fetchImpl ?? fetch;
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(),
      this.options.timeoutMs,
    );
    try {
      const response = await fetchImpl("https://api.tavily.com/search", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.options.apiKey}`,
        },
        body: JSON.stringify({
          query: trimmed,
          max_results: searchOptions?.maxResults ?? 5,
          search_depth: "basic",
        }),
        signal: controller.signal,
      });
      if (!response.ok) {
        return [];
      }
      const body = (await response.json()) as TavilyResponse;
      const now = new Date();
      return (body.results ?? [])
        .filter((row) => typeof row.url === "string" && row.url.length > 0)
        .map((row) => ({
          title: (row.title ?? row.url ?? "Result").slice(0, 200),
          url: row.url as string,
          snippet: (row.content ?? "").slice(0, 1000),
          provider: this.name,
          retrievedAt: now,
          language: searchOptions?.language ?? null,
        }));
    } catch {
      return [];
    } finally {
      clearTimeout(timer);
    }
  }

  async healthCheck(): Promise<boolean> {
    return this.options.apiKey.trim().length > 0;
  }
}
