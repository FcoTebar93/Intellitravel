import type { PreparedItineraryChange } from "../../../itineraries/application/modify-itinerary.js";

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
 * In-process memory of the last proposal per trip, so «aplica los cambios» can
 * apply exactly what the traveler was shown. Bounded and short-lived; it is
 * lost on restart, in which case the traveler simply asks again. Not a queue,
 * cache server or persistence layer.
 */
export class PendingProposalStore {
  private readonly entries = new Map<string, Entry>();
  private readonly ttlMs: number;
  private readonly maxEntries: number;
  private readonly now: () => number;

  constructor(options: PendingProposalOptions = {}) {
    this.ttlMs = options.ttlMs ?? defaultTtlMs;
    this.maxEntries = options.maxEntries ?? defaultMaxEntries;
    this.now = options.now ?? Date.now;
  }

  set(tripId: string, proposal: PendingProposal): void {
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

  get(tripId: string): PendingProposal | null {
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

  clear(tripId: string): void {
    this.entries.delete(tripId);
  }
}
