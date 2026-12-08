import { describe, expect, it } from "vitest";
import {
  buildItineraryFixture,
  buildPlace,
  buildTrip,
} from "../../../itineraries/itineraries.testing.js";
import {
  DurablePendingProposalStore,
  InMemoryPendingProposalStore,
  type PendingProposal,
  type PendingProposalPersister,
} from "./pending-proposals.js";
import { snapshotPendingProposal } from "./pending-proposal-snapshot.js";

function proposal(baseRevision = 1): PendingProposal {
  const trip = buildTrip();
  const place = buildPlace("node:1", { name: "Templo" });
  const itinerary = buildItineraryFixture({
    tripId: trip.id,
    revisionNumber: baseRevision,
    days: [{ dayNumber: 1, places: [place] }],
  });
  return {
    change: {
      tripId: trip.id,
      itinerary,
      drafts: new Map([
        [
          1,
          [
            {
              place,
              visitMinutes: 60,
              reason: "Añadido a petición del viajero.",
            },
          ],
        ],
      ]),
      affected: [1],
      places: [place],
      summaryLead: "Cambio de prueba.",
      plan: "Probar",
      reply: () => "ok",
    },
    baseRevision,
  };
}

describe("InMemoryPendingProposalStore", () => {
  it("keeps one proposal per trip and clears it on request", async () => {
    const store = new InMemoryPendingProposalStore();
    await store.set("trip-1", proposal(1));
    await store.set("trip-1", proposal(2));

    expect((await store.get("trip-1"))?.baseRevision).toBe(2);
    expect(await store.get("trip-2")).toBeNull();
    await store.clear("trip-1");
    expect(await store.get("trip-1")).toBeNull();
  });

  it("expires a proposal after the TTL", async () => {
    let now = 1_000;
    const store = new InMemoryPendingProposalStore({
      ttlMs: 100,
      now: () => now,
    });
    await store.set("trip-1", proposal());

    now = 1_099;
    expect(await store.get("trip-1")).not.toBeNull();
    now = 1_100;
    expect(await store.get("trip-1")).toBeNull();
  });

  it("drops the oldest entries beyond the bound", async () => {
    const store = new InMemoryPendingProposalStore({ maxEntries: 2 });
    await store.set("a", proposal());
    await store.set("b", proposal());
    await store.set("c", proposal());

    expect(await store.get("a")).toBeNull();
    expect(await store.get("b")).not.toBeNull();
    expect(await store.get("c")).not.toBeNull();
  });
});

describe("DurablePendingProposalStore", () => {
  it("rehydrates from the persister after a cold get", async () => {
    const rows = new Map<string, { snapshot: unknown; expiresAt: Date }>();
    const persister: PendingProposalPersister = {
      upsert: async (tripId, snapshot, expiresAt) => {
        rows.set(tripId, { snapshot, expiresAt });
      },
      load: async (tripId) => rows.get(tripId) ?? null,
      delete: async (tripId) => {
        rows.delete(tripId);
      },
    };
    const first = new DurablePendingProposalStore(persister);
    const pending = proposal(2);
    const tripId = pending.change.tripId;
    await first.set(tripId, pending);

    const cold = new DurablePendingProposalStore(persister);
    const loaded = await cold.get(tripId);
    expect(loaded?.baseRevision).toBe(2);
    expect(loaded?.change.summaryLead).toBe("Cambio de prueba.");
    expect(loaded?.change.drafts).toBeInstanceOf(Map);
    expect(loaded?.change.drafts.get(1)?.[0]?.place.name).toBe("Templo");

    await cold.clear(tripId);
    expect(await cold.get(tripId)).toBeNull();
    expect(rows.size).toBe(0);
  });

  it("rejects an expired row from storage", async () => {
    const pending = proposal(1);
    const snapshot = snapshotPendingProposal(pending, Date.now() - 1_000);
    const deleted: string[] = [];
    const persister: PendingProposalPersister = {
      upsert: async () => undefined,
      load: async () => ({
        snapshot,
        expiresAt: new Date(Date.now() - 1_000),
      }),
      delete: async (tripId) => {
        deleted.push(tripId);
      },
    };
    const store = new DurablePendingProposalStore(persister);
    expect(await store.get(pending.change.tripId)).toBeNull();
    expect(deleted).toEqual([pending.change.tripId]);
  });
});
