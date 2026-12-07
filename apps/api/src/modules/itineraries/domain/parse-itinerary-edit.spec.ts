import { describe, expect, it } from "vitest";
import {
  parseItineraryEdit,
  parseItineraryEditPlan,
} from "./parse-itinerary-edit.js";

describe("parseItineraryEdit place name (Q13)", () => {
  it("prefers the name typed in the text over a thread hint", () => {
    expect(
      parseItineraryEdit({
        text: "Añade Sanjusangen-do al día 1",
        placeNameHint: "Kyoto National Museum",
      }),
    ).toEqual({ action: "add", placeName: "Sanjusangen-do", dayNumber: 1 });
  });

  it("keeps a hint that the text literally contains", () => {
    expect(
      parseItineraryEdit({
        text: "Quita kyoto national museum del día 1",
        placeNameHint: "Kyoto National Museum",
      }),
    ).toEqual({
      action: "remove",
      placeName: "Kyoto National Museum",
      dayNumber: 1,
    });
  });

  it("uses the thread hint only for a deictic reference", () => {
    expect(
      parseItineraryEdit({ text: "Quita ese", placeNameHint: "Kiyomizu-dera" }),
    ).toMatchObject({ action: "remove", placeName: "Kiyomizu-dera" });
    expect(
      parseItineraryEdit({
        text: "Quita ese museo",
        placeNameHint: "Kyoto National Museum",
      }),
    ).toMatchObject({ placeName: "Kyoto National Museum" });
  });

  it("never turns the map selection of an add into the recent place", () => {
    expect(
      parseItineraryEdit({
        text: "Añade este lugar al día 2",
        placeNameHint: "Kyoto National Museum",
      }),
    ).toEqual({ action: "add", placeName: null, dayNumber: 2 });
  });
});

describe("parseItineraryEdit polite and explained requests (Q13 literal)", () => {
  it("reads the place and the ordinal day of a polite question with a trailing reason", () => {
    expect(
      parseItineraryEdit({
        text: "¿Podría añadir Sanjusangen-do a mi primer día sin que el recorrido resulte demasiado apretado?",
        placeNameHint: null,
      }),
    ).toEqual({ action: "add", placeName: "Sanjusangen-do", dayNumber: 1 });
  });

  it("keeps hyphenated names and reads «segundo día» as day 2", () => {
    expect(
      parseItineraryEdit({
        text: "Quiero añadir Sanjusangen-do al segundo día",
        placeNameHint: null,
      }),
    ).toEqual({ action: "add", placeName: "Sanjusangen-do", dayNumber: 2 });
  });

  it("does not change numeric days or plain names", () => {
    expect(
      parseItineraryEdit({
        text: "Añade Sanjusangen-do al día 3",
        placeNameHint: null,
      }),
    ).toEqual({ action: "add", placeName: "Sanjusangen-do", dayNumber: 3 });
  });
});

describe("parseItineraryEditPlan", () => {
  it.each([
    [
      "Sustituye Kyoto National Museum por Sanjusangen-do",
      { placeName: "Kyoto National Museum", dayNumber: null },
      { placeName: "Sanjusangen-do", dayNumber: null },
    ],
    [
      "Elimina Kyoto National Museum y sustituye por Sanjusangen-do",
      { placeName: "Kyoto National Museum", dayNumber: null },
      { placeName: "Sanjusangen-do", dayNumber: null },
    ],
    [
      "Elimina el museo y sustitúyelo por Sanjusangen-do",
      { placeName: "museo", dayNumber: null },
      { placeName: "Sanjusangen-do", dayNumber: null },
    ],
    [
      "Quita Kiyomizu-dera del día 1 y añade Fushimi Inari al día 2",
      { placeName: "Kiyomizu-dera", dayNumber: 1 },
      { placeName: "Fushimi Inari", dayNumber: 2 },
    ],
    [
      "Añade Fushimi Inari y quita Kiyomizu-dera",
      { placeName: "Kiyomizu-dera", dayNumber: null },
      { placeName: "Fushimi Inari", dayNumber: null },
    ],
    [
      "Replace Kiyomizu-dera with Fushimi Inari",
      { placeName: "Kiyomizu-dera", dayNumber: null },
      { placeName: "Fushimi Inari", dayNumber: null },
    ],
  ])("reads «%s» as one replacement", (text, remove, add) => {
    expect(parseItineraryEditPlan({ text, placeNameHint: null })).toEqual({
      kind: "replace",
      remove,
      add,
    });
  });

  it("never reduces a removal plus an addition to the removal alone", () => {
    expect(
      parseItineraryEditPlan({
        text: "Elimina Kiyomizu-dera y pon algo más barato",
        placeNameHint: "Kiyomizu-dera",
      }),
    ).toEqual({
      kind: "replace",
      remove: expect.anything(),
      add: expect.anything(),
    });
    expect(
      parseItineraryEditPlan({
        text: "Elimina Kiyomizu-dera, además añade",
        placeNameHint: "Kiyomizu-dera",
      }),
    ).not.toMatchObject({ kind: "single" });
  });

  it("keeps a lone removal as a single edit", () => {
    expect(
      parseItineraryEditPlan({
        text: "Elimina Kiyomizu-dera",
        placeNameHint: null,
      }),
    ).toEqual({
      kind: "single",
      edit: { action: "remove", placeName: "Kiyomizu-dera", dayNumber: null },
    });
  });

  it("rejects a replacement that names several days on one side", () => {
    expect(
      parseItineraryEditPlan({
        text: "Quita Kiyomizu-dera del día 1 y del día 2 y añade Fushimi Inari",
        placeNameHint: null,
      }),
    ).toEqual({ kind: "unclear" });
  });

  it("is unclear when nothing can be read", () => {
    expect(
      parseItineraryEditPlan({ text: "cambia el plan", placeNameHint: null }),
    ).toEqual({ kind: "unclear" });
  });
});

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
