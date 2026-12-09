import type {
  WebSearchOptions,
  WebSearchProvider,
  WebSearchResult,
} from "../domain/web-search-provider.js";

interface BraveResponse {
  web?: {
    results?: Array<{
      title?: string;
      url?: string;
      description?: string;
    }>;
  };
}

export class BraveWebSearchProvider implements WebSearchProvider {
  readonly name = "brave";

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
      const url = new URL("https://api.search.brave.com/res/v1/web/search");
      url.searchParams.set("q", trimmed);
      url.searchParams.set(
        "count",
        String(searchOptions?.maxResults ?? 5),
      );
      const response = await fetchImpl(url, {
        headers: {
          Accept: "application/json",
          "X-Subscription-Token": this.options.apiKey,
        },
        signal: controller.signal,
      });
      if (!response.ok) {
        return [];
      }
      const body = (await response.json()) as BraveResponse;
      const now = new Date();
      return (body.web?.results ?? [])
        .filter((row) => typeof row.url === "string" && row.url.length > 0)
        .map((row) => ({
          title: (row.title ?? row.url ?? "Result").slice(0, 200),
          url: row.url as string,
          snippet: (row.description ?? "").slice(0, 1000),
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
