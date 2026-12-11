import type { Pace } from "@intellitravel/contracts";
import { evaluateDayBudget, type DayBudgetReport } from "./day-budget.js";
import {
  buildLegs,
  collectGaps,
  type DayLeg,
  type KnownWalkingLegs,
  type ScheduleGap,
  type ScheduleStop,
} from "./day-schedule.js";
import { DAY_BUDGET_MINUTES, stopsPerDayForPace } from "./pace.js";

/** A day at or above this share of the budget is flagged as loaded. */
export const HEAVY_DAY_RATIO = 0.85;
/** A single walking leg this long (or longer) is flagged. */
export const LONG_WALK_MINUTES = 20;

export type DayLoad = "ok" | "heavy" | "overloaded";

export interface EvaluableDay {
  dayNumber: number;
  stops: readonly ScheduleStop[];
  known: KnownWalkingLegs;
}

export interface LongLeg {
  fromName: string;
  toName: string;
  minutes: number;
  source: DayLeg["source"];
}

export interface DayEvaluation {
  dayNumber: number;
  stopCount: number;
  budget: DayBudgetReport;
  budgetMinutes: number;
  load: DayLoad;
  recommendedStops: number;
  tooManyStopsForPace: boolean;
  longLegs: LongLeg[];
  routedLegs: number;
  estimatedLegs: number;
  gaps: ScheduleGap[];
}

export interface ItineraryEvaluation {
  days: DayEvaluation[];
  /** Deduplicated gaps across days. */
  gaps: ScheduleGap[];
}

export function evaluateDay(
  day: EvaluableDay,
  pace: Pace,
  budgetMinutes: number = DAY_BUDGET_MINUTES,
): DayEvaluation {
  const legs = buildLegs(day.stops, day.known);
  const budget = evaluateDayBudget(
    day.stops.map((stop) => stop.visitMinutes),
    legs.map((leg) => leg.seconds),
    budgetMinutes,
  );
  const recommendedStops = stopsPerDayForPace(pace);
  const load: DayLoad = !budget.withinBudget
    ? "overloaded"
    : budget.totalMinutes >= budgetMinutes * HEAVY_DAY_RATIO
      ? "heavy"
      : "ok";

  return {
    dayNumber: day.dayNumber,
    stopCount: day.stops.length,
    budget,
    budgetMinutes,
    load,
    recommendedStops,
    tooManyStopsForPace: day.stops.length > recommendedStops,
    longLegs: legs
      .map((leg) => ({
        fromName: leg.fromName,
        toName: leg.toName,
        minutes: Math.ceil(leg.seconds / 60),
        source: leg.source,
      }))
      .filter((leg) => leg.minutes >= LONG_WALK_MINUTES),
    routedLegs: legs.filter((leg) => leg.source === "routing").length,
    estimatedLegs: legs.filter((leg) => leg.source === "estimate").length,
    gaps: collectGaps(day.stops, legs),
  };
}

export function evaluateDays(
  days: readonly EvaluableDay[],
  pace: Pace,
): ItineraryEvaluation {
  const evaluated = days.map((day) => evaluateDay(day, pace));
  return { days: evaluated, gaps: mergeGaps(evaluated.map((day) => day.gaps)) };
}

/** Merges per-day gaps: names are unioned, estimated legs summed. */
export function mergeGaps(
  groups: ReadonlyArray<readonly ScheduleGap[]>,
): ScheduleGap[] {
  const unverified: string[] = [];
  let estimatedLegs = 0;
  let visitEstimated = false;
  let afterMidnight = false;
  const modes: string[] = [];

  for (const gap of groups.flat()) {
    switch (gap.kind) {
      case "opening_hours_unknown":
        for (const name of gap.stops) {
          if (!unverified.includes(name)) {
            unverified.push(name);
          }
        }
        break;
      case "walking_estimated":
        estimatedLegs += gap.legs;
        break;
      case "visit_durations_estimated":
        visitEstimated = true;
        break;
      case "ends_after_midnight":
        afterMidnight = true;
        break;
      case "travel_mode_not_walking":
        if (!modes.includes(gap.mode)) {
          modes.push(gap.mode);
        }
        break;
    }
  }

  const merged: ScheduleGap[] = [];
  if (unverified.length > 0) {
    merged.push({ kind: "opening_hours_unknown", stops: unverified });
  }
  if (estimatedLegs > 0) {
    merged.push({ kind: "walking_estimated", legs: estimatedLegs });
  }
  if (visitEstimated) {
    merged.push({ kind: "visit_durations_estimated" });
  }
  if (afterMidnight) {
    merged.push({ kind: "ends_after_midnight" });
  }
  for (const mode of modes) {
    merged.push({ kind: "travel_mode_not_walking", mode });
  }
  return merged;
}
