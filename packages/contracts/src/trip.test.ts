import { describe, expect, it } from "vitest";
import { createTripRequestSchema, tripSchema } from "./trip.js";

const exampleRequest = {
  destinationQuery: "Kyoto, Japan",
  durationDays: 3,
  interests: ["Sengoku history", "Buddhism", "Shinto"],
  freeTextPreferences: "Avoid rushing; prefer cultural sites",
  pace: "balanced",
  transportMode: "walking",
};

describe("createTripRequestSchema", () => {
  it("accepts the documented example and defaults optional fields", () => {
    expect(createTripRequestSchema.parse(exampleRequest)).toEqual(
      exampleRequest,
    );
    expect(
      createTripRequestSchema.parse({
        destinationQuery: "  Valencia  ",
        durationDays: 1,
        interests: ["Architecture", " architecture ", "Food"],
        pace: "relaxed",
      }),
    ).toEqual({
      destinationQuery: "Valencia",
      durationDays: 1,
      interests: ["Architecture", "Food"],
      freeTextPreferences: "",
      pace: "relaxed",
      transportMode: "walking",
    });
  });

  it("rejects durations outside 1 to 7 and unknown enums", () => {
    expect(
      createTripRequestSchema.safeParse({
        ...exampleRequest,
        durationDays: 0,
      }).success,
    ).toBe(false);
    expect(
      createTripRequestSchema.safeParse({
        ...exampleRequest,
        durationDays: 8,
      }).success,
    ).toBe(false);
    expect(
      createTripRequestSchema.safeParse({
        ...exampleRequest,
        durationDays: 1.5,
      }).success,
    ).toBe(false);
    expect(
      createTripRequestSchema.safeParse({
        ...exampleRequest,
        pace: "fast",
      }).success,
    ).toBe(false);
    expect(
      createTripRequestSchema.safeParse({
        ...exampleRequest,
        transportMode: "transit",
      }).success,
    ).toBe(false);
    expect(
      createTripRequestSchema.safeParse({
        ...exampleRequest,
        destinationQuery: "   ",
      }).success,
    ).toBe(false);
    expect(
      createTripRequestSchema.safeParse({
        ...exampleRequest,
        interests: [],
      }).success,
    ).toBe(false);
  });
});

describe("tripSchema", () => {
  it("accepts a persisted trip with unresolved destination coordinates", () => {
    const parsed = tripSchema.parse({
      id: "6b9f1c0e-1a2b-4c3d-8e9f-0a1b2c3d4e5f",
      ...exampleRequest,
      destinationName: null,
      destinationLat: null,
      destinationLon: null,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    });

    expect(parsed.destinationLat).toBeNull();
    expect(parsed.transportMode).toBe("walking");
  });
});
