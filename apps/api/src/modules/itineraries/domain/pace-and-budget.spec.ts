import { describe, expect, it } from "vitest";
import {
  estimateWalkingSeconds,
  evaluateDayBudget,
  trimStopsToBudget,
} from "./day-budget.js";
import {
  DAY_BUDGET_MINUTES,
  MAX_STOPS_PER_DAY,
  stopsPerDayForPace,
  visitMinutesFor,
} from "./pace.js";

describe("pace", () => {
  it("allows more stops per day for faster paces without exceeding the MVP cap", () => {
    expect(stopsPerDayForPace("relaxed")).toBeLessThan(
      stopsPerDayForPace("balanced"),
    );
    expect(stopsPerDayForPace("balanced")).toBeLessThan(
      stopsPerDayForPace("intensive"),
    );
    expect(stopsPerDayForPace("intensive")).toBeLessThanOrEqual(
      MAX_STOPS_PER_DAY,
    );
  });

  it("shortens visits for faster paces and stays inside contract bounds", () => {
    const relaxed = visitMinutesFor("museum", "relaxed");
    const intensive = visitMinutesFor("museum", "intensive");

    expect(relaxed).toBeGreaterThan(intensive);
    for (const minutes of [
      relaxed,
      intensive,
      visitMinutesFor("viewpoint", "intensive"),
    ]) {
      expect(minutes).toBeGreaterThanOrEqual(15);
      expect(minutes).toBeLessThanOrEqual(240);
    }
  });
});

describe("day budget", () => {
  it("sums visit minutes and rounded-up travel minutes", () => {
    const report = evaluateDayBudget([60, 30], [90, 61]);

    expect(report).toEqual({
      visitMinutes: 90,
      travelMinutes: 3,
      totalMinutes: 93,
      withinBudget: true,
    });
  });

  it("flags days above the ~8h budget", () => {
    const report = evaluateDayBudget([240, 240], [120]);

    expect(report.totalMinutes).toBe(482);
    expect(report.withinBudget).toBe(false);
    expect(DAY_BUDGET_MINUTES).toBe(480);
  });

  it("estimates walking time from straight-line distance", () => {
    const seconds = estimateWalkingSeconds(
      { latitude: 0, longitude: 0 },
      { latitude: 0, longitude: 0.01 },
    );

    expect(seconds).toBeGreaterThan(900);
    expect(seconds).toBeLessThan(1500);
  });

  it("drops trailing stops until the day fits, keeping at least one", () => {
    const stops = [0, 0.001, 0.002, 0.003].map((longitude) => ({
      latitude: 0,
      longitude,
      visitMinutes: 200,
    }));

    const { kept, dropped } = trimStopsToBudget(stops);

    expect(kept).toHaveLength(2);
    expect(dropped).toEqual(stops.slice(2));

    const single = trimStopsToBudget([
      { latitude: 0, longitude: 0, visitMinutes: 240 },
    ]);
    expect(single.kept).toHaveLength(1);
    expect(single.dropped).toHaveLength(0);
  });
});
