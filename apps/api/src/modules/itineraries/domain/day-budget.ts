import { haversineMeters, type GeoPoint } from "./geo.js";
import { DAY_BUDGET_MINUTES } from "./pace.js";

const walkingMetersPerSecond = 1.25;
/** Straight-line distance underestimates street routes. */
const detourFactor = 1.3;

export interface DayBudgetReport {
  visitMinutes: number;
  travelMinutes: number;
  totalMinutes: number;
  withinBudget: boolean;
}

export function estimateWalkingSeconds(from: GeoPoint, to: GeoPoint): number {
  return Math.round(
    (haversineMeters(from, to) * detourFactor) / walkingMetersPerSecond,
  );
}

export function evaluateDayBudget(
  visitMinutes: readonly number[],
  travelSeconds: readonly number[],
  budgetMinutes: number = DAY_BUDGET_MINUTES,
): DayBudgetReport {
  const visits = visitMinutes.reduce((sum, minutes) => sum + minutes, 0);
  const travel = Math.ceil(
    travelSeconds.reduce((sum, seconds) => sum + seconds, 0) / 60,
  );
  const total = visits + travel;
  return {
    visitMinutes: visits,
    travelMinutes: travel,
    totalMinutes: total,
    withinBudget: total <= budgetMinutes,
  };
}

export interface BudgetedStop extends GeoPoint {
  visitMinutes: number;
}

/**
 * Drops stops from the end of an ordered day until the straight-line walking
 * estimate fits the budget. Always keeps at least one stop.
 */
export function trimStopsToBudget<T extends BudgetedStop>(
  ordered: readonly T[],
  budgetMinutes: number = DAY_BUDGET_MINUTES,
): { kept: T[]; dropped: T[] } {
  const kept = [...ordered];
  const dropped: T[] = [];
  while (kept.length > 1 && !fits(kept, budgetMinutes)) {
    const last = kept.pop();
    if (last === undefined) {
      break;
    }
    dropped.unshift(last);
  }
  return { kept, dropped };
}

function fits(stops: readonly BudgetedStop[], budgetMinutes: number): boolean {
  const travelSeconds: number[] = [];
  stops.forEach((stop, index) => {
    const previous = stops[index - 1];
    if (previous) {
      travelSeconds.push(estimateWalkingSeconds(previous, stop));
    }
  });
  return evaluateDayBudget(
    stops.map((stop) => stop.visitMinutes),
    travelSeconds,
    budgetMinutes,
  ).withinBudget;
}
