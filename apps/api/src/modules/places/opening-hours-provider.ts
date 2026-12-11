import type { PlaceOpeningHours } from "@intellitravel/contracts";
import { TtlMemoryCache } from "../../infrastructure/cache/ttl-memory-cache.js";

/**
 * Optional opening-hours enrichment (ADR-0015). Implementations never throw:
 * missing data is `null`. Do not invent hours or live open/closed status.
 */

export interface OpeningHoursQuery {
  name: string;
  /** Google `places/ChIJ…` id or OSM node id; null when unknown. */
  providerPlaceId: string | null;
  provider: "mock" | "osm" | "google" | null;
}

export interface OpeningHoursProvider {
  readonly provider: "mock" | "google";
  fetchHours(query: OpeningHoursQuery): Promise<PlaceOpeningHours | null>;
}

export const defaultOpeningHoursUserAgent =
  "Intellitravel/0.1 (travel planner; place opening hours)";

const requestTimeoutMs = 12_000;
const cacheTtlMs = 6 * 60 * 60 * 1000;
const negativeTtlMs = 30 * 60 * 1000;

const mockByName: ReadonlyMap<string, PlaceOpeningHours> = new Map([
  [
    "kyoto national museum",
    {
      weekdayText: [
        "lunes: cerrado",
        "martes: 09:00–17:00",
        "miércoles: 09:00–17:00",
        "jueves: 09:00–17:00",
        "viernes: 09:00–17:00",
        "sábado: 09:00–17:00",
        "domingo: 09:00–17:00",
      ],
      // Live status is not asserted in mock (timezone / visit day unknown).
      openNow: null,
      sourceLabel: "Horarios (fixture mock)",
      sourceUrl: "https://www.kyohaku.go.jp/",
      fetchedAt: "2026-01-01T00:00:00.000Z",
    },
  ],
]);

export class MockOpeningHoursProvider implements OpeningHoursProvider {
  readonly provider = "mock" as const;

  fetchHours(query: OpeningHoursQuery): Promise<PlaceOpeningHours | null> {
    const key = normalizeKey(query.name);
    return Promise.resolve(mockByName.get(key) ?? null);
  }
}

export type OpeningHoursFetchLike = (
  input: string,
  init: {
    method?: string;
    headers: Record<string, string>;
    signal: AbortSignal;
  },
) => Promise<Pick<Response, "ok" | "json" | "status">>;

export interface GoogleOpeningHoursSettings {
  apiKey: string;
  minIntervalMs?: number;
}

/**
 * Places API (New) Place Details for `regularOpeningHours` /
 * `currentOpeningHours`. Requires a Google `providerPlaceId`.
 */
export class GoogleOpeningHoursProvider implements OpeningHoursProvider {
  readonly provider = "google" as const;
  private readonly cache = new TtlMemoryCache<PlaceOpeningHours | null>({
    ttlMs: cacheTtlMs,
    negativeTtlMs,
    maxEntries: 300,
  });
  private gate: Promise<void> = Promise.resolve();
  private lastRequestAt = 0;

  constructor(
    private readonly settings: GoogleOpeningHoursSettings,
    private readonly fetchImpl: OpeningHoursFetchLike,
  ) {}

  async fetchHours(
    query: OpeningHoursQuery,
  ): Promise<PlaceOpeningHours | null> {
    const placeId = normalizeGooglePlaceId(query.providerPlaceId);
    if (placeId === null || query.provider !== "google") {
      return null;
    }

    const cached = this.cache.peek(placeId);
    if (cached.hit) {
      return cached.value;
    }

    const hours = await this.requestDetails(placeId);
    this.cache.set(placeId, hours);
    return hours;
  }

  private async requestDetails(
    placeId: string,
  ): Promise<PlaceOpeningHours | null> {
    await this.waitForSlot();
    const endpoint = `https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}`;
    try {
      const response = await this.fetchImpl(endpoint, {
        method: "GET",
        headers: {
          "X-Goog-Api-Key": this.settings.apiKey,
          "X-Goog-FieldMask":
            "id,regularOpeningHours,currentOpeningHours,googleMapsUri",
          accept: "application/json",
        },
        signal: AbortSignal.timeout(requestTimeoutMs),
      });
      if (!response.ok) {
        return null;
      }
      return mapGoogleOpeningHours(await response.json());
    } catch {
      return null;
    }
  }

  private waitForSlot(): Promise<void> {
    const minIntervalMs = this.settings.minIntervalMs ?? 1000;
    const run = this.gate.then(async () => {
      const waitMs = Math.max(
        0,
        minIntervalMs - (Date.now() - this.lastRequestAt),
      );
      if (waitMs > 0) {
        await new Promise<void>((resolve) => {
          setTimeout(resolve, waitMs);
        });
      }
      this.lastRequestAt = Date.now();
    });
    this.gate = run.catch(() => undefined);
    return run;
  }
}

function normalizeKey(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Accepts `ChIJ…` or `places/ChIJ…`. */
export function normalizeGooglePlaceId(
  providerPlaceId: string | null,
): string | null {
  if (providerPlaceId === null) {
    return null;
  }
  const trimmed = providerPlaceId.trim();
  if (trimmed.length === 0) {
    return null;
  }
  const bare = trimmed.startsWith("places/")
    ? trimmed.slice("places/".length)
    : trimmed;
  return bare.length > 0 ? bare : null;
}

export function mapGoogleOpeningHours(body: unknown): PlaceOpeningHours | null {
  if (typeof body !== "object" || body === null) {
    return null;
  }
  const record = body as Record<string, unknown>;
  const regular = record.regularOpeningHours;
  const current = record.currentOpeningHours;
  const weekdayText =
    weekdayDescriptionsOf(regular) ?? weekdayDescriptionsOf(current);
  if (weekdayText === null || weekdayText.length === 0) {
    return null;
  }
  const openNow = openNowOf(current) ?? openNowOf(regular);
  const mapsUri =
    typeof record.googleMapsUri === "string" &&
    record.googleMapsUri.startsWith("https://")
      ? record.googleMapsUri
      : null;
  return {
    weekdayText,
    openNow,
    sourceLabel: "Horarios (Google Maps Platform)",
    sourceUrl: mapsUri,
    fetchedAt: new Date().toISOString(),
  };
}

function weekdayDescriptionsOf(value: unknown): string[] | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }
  const descriptions = (value as Record<string, unknown>).weekdayDescriptions;
  if (!Array.isArray(descriptions)) {
    return null;
  }
  const lines = descriptions
    .filter((line): line is string => typeof line === "string")
    .map((line) => line.trim().slice(0, 160))
    .filter((line) => line.length > 0)
    .slice(0, 7);
  return lines.length > 0 ? lines : null;
}

function openNowOf(value: unknown): boolean | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }
  const openNow = (value as Record<string, unknown>).openNow;
  return typeof openNow === "boolean" ? openNow : null;
}
