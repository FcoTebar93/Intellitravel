export interface DiffStop {
  placeId: string;
  name: string;
}

export interface DiffDay {
  dayNumber: number;
  stops: readonly DiffStop[];
}

export type ItineraryDiffEntry =
  | { kind: "removed"; name: string; dayNumber: number }
  | { kind: "added"; name: string; dayNumber: number }
  | { kind: "moved"; name: string; fromDay: number; toDay: number };

/**
 * Stop-level difference between two versions of the same itinerary, keyed by
 * place id. Reordering inside a day is not reported.
 */
export function diffItineraryStops(
  before: readonly DiffDay[],
  after: readonly DiffDay[],
): ItineraryDiffEntry[] {
  const index = (days: readonly DiffDay[]) => {
    const map = new Map<string, { name: string; dayNumber: number }>();
    for (const day of days) {
      for (const stop of day.stops) {
        map.set(stop.placeId, { name: stop.name, dayNumber: day.dayNumber });
      }
    }
    return map;
  };
  const previous = index(before);
  const next = index(after);
  const entries: ItineraryDiffEntry[] = [];

  for (const [placeId, stop] of previous) {
    const kept = next.get(placeId);
    if (kept === undefined) {
      entries.push({
        kind: "removed",
        name: stop.name,
        dayNumber: stop.dayNumber,
      });
    } else if (kept.dayNumber !== stop.dayNumber) {
      entries.push({
        kind: "moved",
        name: stop.name,
        fromDay: stop.dayNumber,
        toDay: kept.dayNumber,
      });
    }
  }
  for (const [placeId, stop] of next) {
    if (!previous.has(placeId)) {
      entries.push({
        kind: "added",
        name: stop.name,
        dayNumber: stop.dayNumber,
      });
    }
  }
  return entries;
}
