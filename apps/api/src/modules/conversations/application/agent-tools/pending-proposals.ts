import type { PreparedItineraryChange } from "../../../itineraries/application/modify-itinerary.js";
import {
  revivePendingProposal,
  snapshotPendingProposal,
} from "./pending-proposal-snapshot.js";

export interface PendingProposal {
  change: PreparedItineraryChange;
  /** Revision the proposal was computed against; a newer revision voids it. */
  baseRevision: number;
}

interface Entry {
  proposal: PendingProposal;
  expiresAt: number;
}

export interface PendingProposalOptions {
  ttlMs?: number;
  maxEntries?: number;
  now?: () => number;
}

const defaultTtlMs = 15 * 60 * 1000;
const defaultMaxEntries = 100;

/**
 * Port for the last proposal per trip. Implementations may be in-memory
 * (tests) or Postgres-backed (runtime). TTL is 15 minutes by default.
 */
export interface PendingProposalStore {
  set(tripId: string, proposal: PendingProposal): Promise<void>;
  get(tripId: string): Promise<PendingProposal | null>;
  clear(tripId: string): Promise<void>;
}

/**
 * In-process memory of the last proposal per trip. Bounded and short-lived.
 * Used in unit tests and as the L1 cache of the durable store.
 */
export class InMemoryPendingProposalStore implements PendingProposalStore {
  private readonly entries = new Map<string, Entry>();
  readonly ttlMs: number;
  private readonly maxEntries: number;
  private readonly now: () => number;

  constructor(options: PendingProposalOptions = {}) {
    this.ttlMs = options.ttlMs ?? defaultTtlMs;
    this.maxEntries = options.maxEntries ?? defaultMaxEntries;
    this.now = options.now ?? Date.now;
  }

  async set(tripId: string, proposal: PendingProposal): Promise<void> {
    this.entries.delete(tripId);
    this.entries.set(tripId, {
      proposal,
      expiresAt: this.now() + this.ttlMs,
    });
    while (this.entries.size > this.maxEntries) {
      const oldest = this.entries.keys().next();
      if (oldest.done) {
        break;
      }
      this.entries.delete(oldest.value);
    }
  }

  async get(tripId: string): Promise<PendingProposal | null> {
    const entry = this.entries.get(tripId);
    if (entry === undefined) {
      return null;
    }
    if (entry.expiresAt <= this.now()) {
      this.entries.delete(tripId);
      return null;
    }
    return entry.proposal;
  }

  async clear(tripId: string): Promise<void> {
    this.entries.delete(tripId);
  }

  /** Exposes the expiry used for the last `set` of a trip (tests / durable). */
  expiresAt(tripId: string): number | null {
    return this.entries.get(tripId)?.expiresAt ?? null;
  }

  /** Puts a revived proposal back into memory with its original expiry. */
  async restore(
    tripId: string,
    proposal: PendingProposal,
    expiresAt: number,
  ): Promise<void> {
    this.entries.delete(tripId);
    this.entries.set(tripId, { proposal, expiresAt });
  }
}

/** @deprecated Alias kept for existing imports in specs. */
export const PendingProposalStore = InMemoryPendingProposalStore;

export type PendingProposalPersister = {
  upsert(tripId: string, snapshot: unknown, expiresAt: Date): Promise<void>;
  load(tripId: string): Promise<{ snapshot: unknown; expiresAt: Date } | null>;
  delete(tripId: string): Promise<void>;
};

/**
 * Memory + Postgres write-through. Survives API restarts within the TTL.
 */
export class DurablePendingProposalStore implements PendingProposalStore {
  private readonly memory: InMemoryPendingProposalStore;

  constructor(
    private readonly persister: PendingProposalPersister,
    options: PendingProposalOptions = {},
  ) {
    this.memory = new InMemoryPendingProposalStore(options);
  }

  async set(tripId: string, proposal: PendingProposal): Promise<void> {
    await this.memory.set(tripId, proposal);
    const expiresAt = this.memory.expiresAt(tripId);
    if (expiresAt === null) {
      return;
    }
    const snapshot = snapshotPendingProposal(proposal, expiresAt);
    await this.persister.upsert(tripId, snapshot, new Date(expiresAt));
  }

  async get(tripId: string): Promise<PendingProposal | null> {
    const cached = await this.memory.get(tripId);
    if (cached !== null) {
      return cached;
    }
    const row = await this.persister.load(tripId);
    if (row === null) {
      return null;
    }
    if (row.expiresAt.getTime() <= Date.now()) {
      await this.persister.delete(tripId);
      return null;
    }
    const revived = revivePendingProposal(row.snapshot);
    if (revived === null) {
      await this.persister.delete(tripId);
      return null;
    }
    await this.memory.restore(tripId, revived, row.expiresAt.getTime());
    return revived;
  }

  async clear(tripId: string): Promise<void> {
    await this.memory.clear(tripId);
    await this.persister.delete(tripId);
  }
}
