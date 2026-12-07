import { describe, expect, it } from "vitest";
import type { PreparedItineraryChange } from "../../../itineraries/application/modify-itinerary.js";
import {
  PendingProposalStore,
  type PendingProposal,
} from "./pending-proposals.js";

function proposal(baseRevision = 1): PendingProposal {
  return { change: {} as PreparedItineraryChange, baseRevision };
}

describe("PendingProposalStore", () => {
  it("keeps one proposal per trip and clears it on request", () => {
    const store = new PendingProposalStore();
    store.set("trip-1", proposal(1));
    store.set("trip-1", proposal(2));

    expect(store.get("trip-1")?.baseRevision).toBe(2);
    expect(store.get("trip-2")).toBeNull();
    store.clear("trip-1");
    expect(store.get("trip-1")).toBeNull();
  });

  it("expires a proposal after the TTL", () => {
    let now = 1_000;
    const store = new PendingProposalStore({ ttlMs: 100, now: () => now });
    store.set("trip-1", proposal());

    now = 1_099;
    expect(store.get("trip-1")).not.toBeNull();
    now = 1_100;
    expect(store.get("trip-1")).toBeNull();
  });

  it("drops the oldest entries beyond the bound", () => {
    const store = new PendingProposalStore({ maxEntries: 2 });
    store.set("a", proposal());
    store.set("b", proposal());
    store.set("c", proposal());

    expect(store.get("a")).toBeNull();
    expect(store.get("b")).not.toBeNull();
    expect(store.get("c")).not.toBeNull();
  });
});
