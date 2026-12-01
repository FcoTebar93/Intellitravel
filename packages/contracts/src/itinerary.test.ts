import { describe, expect, it } from "vitest";
import {
  itineraryProposalSchema,
  itineraryStopProposalSchema,
} from "./itinerary.js";

const placeId = "6b9f1c0e-1a2b-4c3d-8e9f-0a1b2c3d4e5f";
const stop = { placeId, dayNumber: 1, reason: "Cerca del centro." };

describe("itinerary proposal contracts", () => {
  it("accepts a valid proposal", () => {
    expect(
      itineraryProposalSchema.safeParse({
        planningSummary: "Plan de un día.",
        stops: [stop],
      }).success,
    ).toBe(true);
  });

  it("rejects invalid ids, days and reasons", () => {
    expect(
      itineraryStopProposalSchema.safeParse({ ...stop, placeId: "x" }).success,
    ).toBe(false);
    expect(
      itineraryStopProposalSchema.safeParse({ ...stop, dayNumber: 0 }).success,
    ).toBe(false);
    expect(
      itineraryStopProposalSchema.safeParse({ ...stop, dayNumber: 8 }).success,
    ).toBe(false);
    expect(
      itineraryStopProposalSchema.safeParse({ ...stop, reason: "" }).success,
    ).toBe(false);
    expect(
      itineraryStopProposalSchema.safeParse({
        ...stop,
        reason: "x".repeat(301),
      }).success,
    ).toBe(false);
  });

  it("bounds the number of stops and the summary", () => {
    expect(
      itineraryProposalSchema.safeParse({ planningSummary: "Plan", stops: [] })
        .success,
    ).toBe(false);
    expect(
      itineraryProposalSchema.safeParse({
        planningSummary: "Plan",
        stops: Array.from({ length: 57 }, () => stop),
      }).success,
    ).toBe(false);
    expect(
      itineraryProposalSchema.safeParse({
        planningSummary: "x".repeat(501),
        stops: [stop],
      }).success,
    ).toBe(false);
  });
});
