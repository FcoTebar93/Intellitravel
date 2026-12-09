export interface WebSearchOptions {
  maxResults?: number;
  language?: string;
}

export interface WebSearchResult {
  title: string;
  url: string;
  snippet: string;
  provider: string;
  retrievedAt: Date;
  language: string | null;
}

/**
 * Port for SERP used by the Knowledge Builder and agent insufficiency path.
 * Implementations must not throw on empty results; return [].
 */
export interface WebSearchProvider {
  readonly name: string;
  search(
    query: string,
    options?: WebSearchOptions,
  ): Promise<readonly WebSearchResult[]>;
  healthCheck(): Promise<boolean>;
}
