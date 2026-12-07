import { describe, expect, it } from "vitest";
import { buildItineraryFixture, buildPlace } from "../itineraries.testing.js";
import { diffItineraryStops } from "./itinerary-diff.js";
import {
  LONG_WALK_MINUTES,
  evaluateDay,
  evaluateDays,
  mergeGaps,
} from "./itinerary-evaluation.js";
import { knownWalkingOfDay, scheduleStopsOfDay } from "./day-schedule.js";

function evaluable(
  places: ReturnType<typeof buildPlace>[],
  options: {
    visitMinutes?: number;
    walkingSeconds?: Array<number | null>;
  } = {},
) {
  const itinerary = buildItineraryFixture({
    days: [{ dayNumber: 1, places, ...options }],
  });
  const day = itinerary.days[0];
  if (!day) {
    throw new Error("fixture without day");
  }
  return {
    dayNumber: day.dayNumber,
    stops: scheduleStopsOfDay(day),
    known: knownWalkingOfDay(day),
  };
}

const spots = Array.from({ length: 7 }, (_, index) =>
  buildPlace(`s${index}`, {
    name: `Sitio ${index}`,
    latitude: 35 + index * 0.001,
  }),
);

describe("evaluateDay", () => {
  it("adds visits and persisted walking time and stays ok within the budget", () => {
    const evaluation = evaluateDay(
      evaluable(spots.slice(0, 3), {
        visitMinutes: 60,
        walkingSeconds: [600, 900],
      }),
      "balanced",
    );

    expect(evaluation.budget).toMatchObject({
      visitMinutes: 180,
      travelMinutes: 25,
      totalMinutes: 205,
      withinBudget: true,
    });
    expect(evaluation.load).toBe("ok");
    expect(evaluation.routedLegs).toBe(2);
    expect(evaluation.estimatedLegs).toBe(0);
  });

  it("flags a loaded day close to the budget and one over it", () => {
    const heavy = evaluateDay(
      evaluable(spots.slice(0, 4), {
        visitMinutes: 100,
        walkingSeconds: [600, 600, 600],
      }),
      "balanced",
    );
    const overloaded = evaluateDay(
      evaluable(spots.slice(0, 4), {
        visitMinutes: 120,
        walkingSeconds: [600, 600, 600],
      }),
      "balanced",
    );

    expect(heavy.budget.totalMinutes).toBe(430);
    expect(heavy.load).toBe("heavy");
    expect(overloaded.budget.totalMinutes).toBe(510);
    expect(overloaded.load).toBe("overloaded");
    expect(overloaded.budget.withinBudget).toBe(false);
  });

  it("lists long walking legs and too many stops for the pace", () => {
    const evaluation = evaluateDay(
      evaluable(spots, {
        visitMinutes: 30,
        walkingSeconds: [LONG_WALK_MINUTES * 60, 300, 300, 300, 300, 300],
      }),
      "relaxed",
    );

    expect(evaluation.longLegs).toEqual([
      {
        fromName: "Sitio 0",
        toName: "Sitio 1",
        minutes: LONG_WALK_MINUTES,
        source: "routing",
      },
    ]);
    expect(evaluation.tooManyStopsForPace).toBe(true);
    expect(evaluation.recommendedStops).toBe(3);
  });

  it("estimates legs the router did not compute and says so", () => {
    const evaluation = evaluateDay(
      evaluable(spots.slice(0, 3), { walkingSeconds: [600, null] }),
      "balanced",
    );

    expect(evaluation.routedLegs).toBe(1);
    expect(evaluation.estimatedLegs).toBe(1);
    expect(evaluation.gaps).toContainEqual({
      kind: "walking_estimated",
      legs: 1,
    });
    expect(evaluation.gaps).toContainEqual(
      expect.objectContaining({ kind: "opening_hours_unknown" }),
    );
  });
});

describe("evaluateDays and mergeGaps", () => {
  it("merges gaps across days without repeating a stop", () => {
    const evaluation = evaluateDays(
      [evaluable(spots.slice(0, 2)), evaluable(spots.slice(1, 3))],
      "balanced",
    );

    expect(evaluation.days).toHaveLength(2);
    const unverified = evaluation.gaps.find(
      (gap) => gap.kind === "opening_hours_unknown",
    );
    expect(unverified).toEqual({
      kind: "opening_hours_unknown",
      stops: ["Sitio 0", "Sitio 1", "Sitio 2"],
    });
    expect(mergeGaps([])).toEqual([]);
  });
});

describe("diffItineraryStops", () => {
  const day = (dayNumber: number, ids: string[]) => ({
    dayNumber,
    stops: ids.map((id) => ({ placeId: id, name: `Lugar ${id}` })),
  });

  it("reports removed, added and moved stops, not reordering", () => {
    expect(
      diffItineraryStops(
        [day(1, ["a", "b", "c"]), day(2, ["d"])],
        [day(1, ["c", "a", "e"]), day(2, ["d", "b"])],
      ),
    ).toEqual([
      { kind: "moved", name: "Lugar b", fromDay: 1, toDay: 2 },
      { kind: "added", name: "Lugar e", dayNumber: 1 },
    ]);
  });

  it("reports a replacement as removed plus added", () => {
    expect(
      diffItineraryStops([day(1, ["a", "b"])], [day(1, ["a", "x"])]),
    ).toEqual([
      { kind: "removed", name: "Lugar b", dayNumber: 1 },
      { kind: "added", name: "Lugar x", dayNumber: 1 },
    ]);
  });
});
