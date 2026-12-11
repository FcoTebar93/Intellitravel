import type { Pace, PlaceCategory } from "@intellitravel/contracts";

/** MVP limit from docs/01-mvp-scope.md. */
export const MAX_STOPS_PER_DAY = 8;

/** Soft budget for visits plus walking in a single day (~8 hours). */
export const DAY_BUDGET_MINUTES = 480;

const stopsPerDayByPace: Record<Pace, number> = {
  relaxed: 3,
  balanced: 4,
  intensive: 6,
};

const visitMinutesByCategory: Record<PlaceCategory, number> = {
  museum: 90,
  restaurant: 60,
  nightlife: 90,
  park: 60,
  temple: 45,
  viewpoint: 30,
  other: 45,
};

const paceVisitMultiplier: Record<Pace, number> = {
  relaxed: 1.25,
  balanced: 1,
  intensive: 0.75,
};

const minVisitMinutes = 15;
const maxVisitMinutes = 240;

export function stopsPerDayForPace(pace: Pace): number {
  return Math.min(stopsPerDayByPace[pace], MAX_STOPS_PER_DAY);
}

export function visitMinutesFor(category: PlaceCategory, pace: Pace): number {
  const raw = visitMinutesByCategory[category] * paceVisitMultiplier[pace];
  const rounded = Math.round(raw / 5) * 5;
  return Math.min(maxVisitMinutes, Math.max(minVisitMinutes, rounded));
}
