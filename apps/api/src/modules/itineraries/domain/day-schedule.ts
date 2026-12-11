import type { ItineraryDay, ItineraryStop } from "@intellitravel/contracts";
import { estimateWalkingSeconds } from "./day-budget.js";

type OpeningStatus = ItineraryStop["openingStatus"];

/**
 * Deterministic day timing built from visit minutes and walking legs. It never
 * invents opening hours: stops without a verified status are reported as a gap.
 */

export type LegSource = "routing" | "estimate";

export interface ScheduleStop {
  placeId: string;
  name: string;
  latitude: number;
  longitude: number;
  visitMinutes: number;
  openingStatus: OpeningStatus;
}

export interface KnownWalking {
  seconds: number;
  meters: number | null;
}

/** Walking times already computed by the router, keyed by `fromPlaceId>toPlaceId`. */
export type KnownWalkingLegs = ReadonlyMap<string, KnownWalking>;

export interface DayLeg {
  fromPosition: number;
  toPosition: number;
  fromName: string;
  toName: string;
  seconds: number;
  meters: number | null;
  /** `routing`: persisted router result; `estimate`: straight line × detour factor. */
  source: LegSource;
}

export interface ScheduleEntry {
  position: number;
  name: string;
  arrivalMinutes: number;
  departureMinutes: number;
  visitMinutes: number;
  /** Walking minutes from the previous stop; null for the first stop. */
  travelFromPreviousMinutes: number | null;
  travelSource: LegSource | null;
  openingStatus: OpeningStatus;
}

export type ScheduleGap =
  | { kind: "opening_hours_unknown"; stops: string[] }
  | { kind: "walking_estimated"; legs: number }
  | { kind: "visit_durations_estimated" }
  | { kind: "ends_after_midnight" }
  | { kind: "travel_mode_not_walking"; mode: string };

export interface DaySchedule {
  startMinutes: number;
  endMinutes: number;
  visitMinutes: number;
  travelMinutes: number;
  entries: ScheduleEntry[];
  legs: DayLeg[];
  gaps: ScheduleGap[];
}

const minutesPerDay = 24 * 60;

export function legKey(fromPlaceId: string, toPlaceId: string): string {
  return `${fromPlaceId}>${toPlaceId}`;
}

/** Stops of a persisted day in order, as schedule input. */
export function scheduleStopsOfDay(day: ItineraryDay): ScheduleStop[] {
  return [...day.stops]
    .sort((left, right) => left.position - right.position)
    .map((stop) => ({
      placeId: stop.placeId,
      name: stop.place.name,
      latitude: stop.place.latitude,
      longitude: stop.place.longitude,
      visitMinutes: stop.estimatedVisitMinutes,
      openingStatus: stop.openingStatus,
    }));
}

/** Walking legs the router already verified for this day (available + duration). */
export function knownWalkingOfDay(
  day: ItineraryDay,
): Map<string, KnownWalking> {
  const placeByStop = new Map(day.stops.map((stop) => [stop.id, stop.placeId]));
  const known = new Map<string, KnownWalking>();
  for (const segment of day.segments) {
    const from =
      segment.fromStopId === null
        ? undefined
        : placeByStop.get(segment.fromStopId);
    const to = placeByStop.get(segment.toStopId);
    const walking = segment.estimates.walking;
    if (
      from === undefined ||
      to === undefined ||
      !walking.available ||
      walking.durationSeconds === null
    ) {
      continue;
    }
    known.set(legKey(from, to), {
      seconds: walking.durationSeconds,
      meters: walking.distanceMeters,
    });
  }
  return known;
}

/** One leg per consecutive pair: persisted routing time or a walking estimate. */
export function buildLegs(
  stops: readonly ScheduleStop[],
  known: KnownWalkingLegs,
): DayLeg[] {
  const legs: DayLeg[] = [];
  for (let index = 1; index < stops.length; index += 1) {
    const from = stops[index - 1];
    const to = stops[index];
    if (from === undefined || to === undefined) {
      continue;
    }
    const persisted = known.get(legKey(from.placeId, to.placeId));
    legs.push({
      fromPosition: index,
      toPosition: index + 1,
      fromName: from.name,
      toName: to.name,
      seconds: persisted?.seconds ?? estimateWalkingSeconds(from, to),
      meters: persisted?.meters ?? null,
      source: persisted ? "routing" : "estimate",
    });
  }
  return legs;
}

/** Gaps shared by schedule and evaluation. */
export function collectGaps(
  stops: readonly ScheduleStop[],
  legs: readonly DayLeg[],
): ScheduleGap[] {
  const gaps: ScheduleGap[] = [];
  const unverified = stops
    .filter((stop) => stop.openingStatus === "unknown")
    .map((stop) => stop.name);
  if (unverified.length > 0) {
    gaps.push({ kind: "opening_hours_unknown", stops: unverified });
  }
  const estimated = legs.filter((leg) => leg.source === "estimate").length;
  if (estimated > 0) {
    gaps.push({ kind: "walking_estimated", legs: estimated });
  }
  if (stops.length > 0) {
    gaps.push({ kind: "visit_durations_estimated" });
  }
  return gaps;
}

/**
 * Times are whole minutes since midnight. Walking time is accumulated in
 * seconds and rounded up once per displayed time, so the end of the day equals
 * start + visits + ceil(total walking) like `evaluateDayBudget`.
 */
export function calculateDaySchedule(input: {
  stops: readonly ScheduleStop[];
  known: KnownWalkingLegs;
  startMinutes: number;
  /** Trip transport mode; only `walking` is modelled here. */
  transportMode?: string;
}): DaySchedule {
  const legs = buildLegs(input.stops, input.known);
  const entries: ScheduleEntry[] = [];
  let cursorSeconds = input.startMinutes * 60;
  let visitMinutes = 0;
  let travelSeconds = 0;

  input.stops.forEach((stop, index) => {
    const leg = index === 0 ? undefined : legs[index - 1];
    if (leg) {
      cursorSeconds += leg.seconds;
      travelSeconds += leg.seconds;
    }
    const arrivalSeconds = cursorSeconds;
    cursorSeconds += stop.visitMinutes * 60;
    visitMinutes += stop.visitMinutes;
    entries.push({
      position: index + 1,
      name: stop.name,
      arrivalMinutes: Math.ceil(arrivalSeconds / 60),
      departureMinutes: Math.ceil(cursorSeconds / 60),
      visitMinutes: stop.visitMinutes,
      travelFromPreviousMinutes: leg ? Math.ceil(leg.seconds / 60) : null,
      travelSource: leg?.source ?? null,
      openingStatus: stop.openingStatus,
    });
  });

  const endMinutes = Math.ceil(cursorSeconds / 60);
  const gaps = collectGaps(input.stops, legs);
  if (input.stops.length > 0 && endMinutes >= minutesPerDay) {
    gaps.push({ kind: "ends_after_midnight" });
  }
  if (input.transportMode !== undefined && input.transportMode !== "walking") {
    gaps.push({ kind: "travel_mode_not_walking", mode: input.transportMode });
  }

  return {
    startMinutes: input.startMinutes,
    endMinutes,
    visitMinutes,
    travelMinutes: Math.ceil(travelSeconds / 60),
    entries,
    legs,
    gaps,
  };
}

const clockPattern = /^([01]?\d|2[0-3]):([0-5]\d)$/;

/** `HH:MM` (24 h) to minutes since midnight; null when invalid. */
export function parseClockTime(value: string): number | null {
  const match = clockPattern.exec(value.trim());
  if (!match) {
    return null;
  }
  return Number(match[1]) * 60 + Number(match[2]);
}

/** Minutes since midnight to `HH:MM`; values past 24 h wrap and are flagged by the gap. */
export function formatClockTime(minutes: number): string {
  const wrapped =
    ((Math.round(minutes) % minutesPerDay) + minutesPerDay) % minutesPerDay;
  const hours = Math.floor(wrapped / 60);
  const rest = wrapped % 60;
  return `${String(hours).padStart(2, "0")}:${String(rest).padStart(2, "0")}`;
}
