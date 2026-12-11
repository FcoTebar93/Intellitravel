import { describe, expect, it } from "vitest";
import type { Trip } from "@intellitravel/contracts";
import {
  applyUserMessage,
  emptyDraft,
  replyAboutTrip,
} from "./travel-conversation.js";

const trip: Trip = {
  id: "6b9f1c0e-1a2b-4c3d-8e9f-0a1b2c3d4e5f",
  destinationQuery: "Kioto",
  destinationName: null,
  destinationLat: null,
  destinationLon: null,
  durationDays: 3,
  interests: ["templos"],
  freeTextPreferences: "",
  pace: "balanced",
  transportMode: "walking",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

describe("applyUserMessage", () => {
  it("collects a destination and then the days", () => {
    const first = applyUserMessage(emptyDraft, "Kioto");
    expect(first.request).toBeNull();
    expect(first.draft.destinationQuery).toBe("Kioto");

    const second = applyUserMessage(first.draft, "3");
    expect(second.draft.durationDays).toBe(3);
    expect(second.reply).toContain("interesa");
  });

  it("reads the city and the duration from one sentence", () => {
    const turn = applyUserMessage(emptyDraft, "Quiero 3 días en Kioto");
    expect(turn.draft).toMatchObject({
      destinationQuery: "Kioto",
      durationDays: 3,
      interests: null,
    });
    expect(turn.request).toBeNull();
  });

  it("builds a create request when the interests arrive", () => {
    const ready = applyUserMessage(
      {
        destinationQuery: "Kioto",
        durationDays: 3,
        interests: null,
      },
      "templos, jardines",
    );

    expect(ready.request).toMatchObject({
      destinationQuery: "Kioto",
      durationDays: 3,
      interests: ["templos", "jardines"],
      pace: "balanced",
      transportMode: "walking",
    });
  });

  it("rejects a duration outside 1 to 7", () => {
    const turn = applyUserMessage(
      { destinationQuery: "Kioto", durationDays: null, interests: null },
      "8 días",
    );
    expect(turn.draft.durationDays).toBeNull();
    expect(turn.request).toBeNull();
  });
});

describe("replyAboutTrip", () => {
  it("does not invent places when the user asks for an itinerary", () => {
    expect(replyAboutTrip(trip, "crea el itinerario")).toContain(
      "no invento lugares",
    );
  });

  it("starts a new draft when asked", () => {
    expect(replyAboutTrip(trip, "nuevo viaje")).toBe("reset");
  });
});
