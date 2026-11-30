import { describe, expect, it } from "vitest";
import { firstTripFormError } from "./trip-form.js";

describe("firstTripFormError", () => {
  it("normalizes a complete form into the create-trip contract", () => {
    const parsed = firstTripFormError({
      destinationQuery: " Kyoto ",
      durationDays: "3",
      interests: "Buddhism, buddhism, Shinto",
      freeTextPreferences: " Temples ",
      pace: "balanced",
    });

    expect(parsed).toEqual({
      success: true,
      data: {
        destinationQuery: "Kyoto",
        durationDays: 3,
        interests: ["Buddhism", "Shinto"],
        freeTextPreferences: "Temples",
        pace: "balanced",
        transportMode: "walking",
      },
    });
  });

  it("reports a duration outside the accepted range", () => {
    expect(
      firstTripFormError({
        destinationQuery: "Kyoto",
        durationDays: "8",
        interests: "Buddhism",
        freeTextPreferences: "",
        pace: "relaxed",
      }),
    ).toEqual({
      success: false,
      field: "durationDays",
      message: "Must be between 1 and 7.",
    });
  });
});
