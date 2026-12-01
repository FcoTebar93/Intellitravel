import { describe, expect, it } from "vitest";
import { parseItineraryEdit } from "./parse-itinerary-edit.js";

describe("parseItineraryEdit", () => {
  it("reads an add with a place and a day", () => {
    expect(
      parseItineraryEdit({
        text: "Añade Fushimi Inari al día 2",
        placeNameHint: null,
      }),
    ).toEqual({
      action: "add",
      placeName: "Fushimi Inari",
      dayNumber: 2,
    });
  });

  it("reads a removal and prefers the known place hint", () => {
    expect(
      parseItineraryEdit({
        text: "Quita Kyoto National Museum",
        placeNameHint: "Kyoto National Museum",
      }),
    ).toEqual({
      action: "remove",
      placeName: "Kyoto National Museum",
      dayNumber: null,
    });
  });

  it("reads a move to the last named day", () => {
    expect(
      parseItineraryEdit({
        text: "Mueve Kiyomizu-dera del día 1 al día 3",
        placeNameHint: null,
      }),
    ).toEqual({
      action: "move",
      placeName: "Kiyomizu-dera",
      dayNumber: 3,
    });
  });

  it("drops a generic selection phrase so the map pin can be used", () => {
    expect(
      parseItineraryEdit({
        text: "Añade este lugar al día 2",
        placeNameHint: null,
      }),
    ).toEqual({ action: "add", placeName: null, dayNumber: 2 });
  });

  it("rejects two days on an add and a day outside 1–7", () => {
    expect(
      parseItineraryEdit({
        text: "Añade el museo al día 1 y al día 2",
        placeNameHint: null,
      }),
    ).toEqual({ action: "unclear" });
    expect(
      parseItineraryEdit({
        text: "Quita el museo del día 9",
        placeNameHint: null,
      }),
    ).toEqual({ action: "unclear" });
    expect(
      parseItineraryEdit({ text: "cambia el plan", placeNameHint: null }),
    ).toEqual({ action: "unclear" });
  });
});
