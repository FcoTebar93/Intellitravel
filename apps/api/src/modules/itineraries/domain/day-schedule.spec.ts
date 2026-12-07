import { describe, expect, it } from "vitest";
import { buildItineraryFixture, buildPlace } from "../itineraries.testing.js";
import { estimateWalkingSeconds } from "./day-budget.js";
import {
  calculateDaySchedule,
  formatClockTime,
  knownWalkingOfDay,
  parseClockTime,
  scheduleStopsOfDay,
} from "./day-schedule.js";

const a = buildPlace("a", { name: "Parada A", latitude: 35, longitude: 135 });
const b = buildPlace("b", {
  name: "Parada B",
  latitude: 35.01,
  longitude: 135,
});
const c = buildPlace("c", {
  name: "Parada C",
  latitude: 35.02,
  longitude: 135,
});

describe("calculateDaySchedule", () => {
  const itinerary = buildItineraryFixture({
    days: [{ dayNumber: 1, places: [a, b, c], walkingSeconds: [600, null] }],
  });
  const day = itinerary.days[0];
  if (!day) {
    throw new Error("fixture without day");
  }

  it("chains visits and persisted legs, estimating only the unverified one", () => {
    const schedule = calculateDaySchedule({
      stops: scheduleStopsOfDay(day),
      known: knownWalkingOfDay(day),
      startMinutes: parseClockTime("09:00") ?? 0,
    });
    const estimated = estimateWalkingSeconds(b, c);

    expect(schedule.entries.map((entry) => entry.arrivalMinutes)).toEqual([
      540,
      610,
      Math.ceil((670 * 60 + estimated) / 60),
    ]);
    expect(schedule.entries[1]?.travelSource).toBe("routing");
    expect(schedule.entries[2]?.travelSource).toBe("estimate");
    expect(schedule.visitMinutes).toBe(180);
    expect(schedule.travelMinutes).toBe(Math.ceil((600 + estimated) / 60));
    expect(schedule.endMinutes).toBe(
      540 + schedule.visitMinutes + schedule.travelMinutes,
    );
    expect(formatClockTime(schedule.endMinutes)).toMatch(/^\d{2}:\d{2}$/);
  });

  it("declares what it could not verify instead of inventing opening hours", () => {
    const schedule = calculateDaySchedule({
      stops: scheduleStopsOfDay(day),
      known: knownWalkingOfDay(day),
      startMinutes: 540,
    });

    expect(schedule.gaps).toEqual(
      expect.arrayContaining([
        {
          kind: "opening_hours_unknown",
          stops: ["Parada A", "Parada B", "Parada C"],
        },
        { kind: "walking_estimated", legs: 1 },
        { kind: "visit_durations_estimated" },
      ]),
    );
  });

  it("flags a day that runs past midnight and a non-walking trip mode", () => {
    const schedule = calculateDaySchedule({
      stops: scheduleStopsOfDay(day),
      known: knownWalkingOfDay(day),
      startMinutes: 22 * 60,
      transportMode: "driving",
    });

    expect(schedule.gaps).toEqual(
      expect.arrayContaining([
        { kind: "ends_after_midnight" },
        { kind: "travel_mode_not_walking", mode: "driving" },
      ]),
    );
  });

  it("ignores segments whose walking time the router could not compute", () => {
    expect(knownWalkingOfDay(day).size).toBe(1);
  });
});

describe("clock helpers", () => {
  it("parses valid HH:MM and rejects the rest", () => {
    expect(parseClockTime("9:05")).toBe(545);
    expect(parseClockTime("23:59")).toBe(1439);
    expect(parseClockTime("24:00")).toBeNull();
    expect(parseClockTime("9h")).toBeNull();
    expect(parseClockTime("09:60")).toBeNull();
  });

  it("formats minutes and wraps past midnight", () => {
    expect(formatClockTime(545)).toBe("09:05");
    expect(formatClockTime(24 * 60 + 30)).toBe("00:30");
  });
});
