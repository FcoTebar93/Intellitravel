import {
  itinerarySchema,
  placeSchema,
  type Itinerary,
  type Place,
} from "@intellitravel/contracts";
import { z } from "zod";
import type { PlannedDayStop } from "../../../itineraries/application/itinerary-day-builder.js";
import type { PreparedItineraryChange } from "../../../itineraries/application/modify-itinerary.js";
import type { PendingProposal } from "./pending-proposals.js";

const plannedStopSchema = z.object({
  place: placeSchema,
  visitMinutes: z.number().int().min(15).max(240),
  reason: z.string().min(1).max(500),
});

/** JSON shape stored in Postgres for a pending propose/confirm proposal. */
export const pendingProposalSnapshotSchema = z.object({
  baseRevision: z.number().int().min(1),
  expiresAt: z.number().int().positive(),
  tripId: z.uuid(),
  itinerary: itinerarySchema,
  drafts: z
    .array(
      z.object({
        dayNumber: z.number().int().min(1).max(7),
        stops: z.array(plannedStopSchema).max(8),
      }),
    )
    .max(7),
  affected: z.array(z.number().int().min(1).max(7)).max(7),
  places: z.array(placeSchema).max(8),
  summaryLead: z.string().min(1).max(1000),
  plan: z.string().min(1).max(1000),
});

export type PendingProposalSnapshot = z.infer<
  typeof pendingProposalSnapshotSchema
>;

export function snapshotPendingProposal(
  proposal: PendingProposal,
  expiresAt: number,
): PendingProposalSnapshot {
  const { change } = proposal;
  return {
    baseRevision: proposal.baseRevision,
    expiresAt,
    tripId: change.tripId,
    itinerary: change.itinerary,
    drafts: [...change.drafts.entries()].map(([dayNumber, stops]) => ({
      dayNumber,
      stops,
    })),
    affected: [...change.affected],
    places: change.places,
    summaryLead: change.summaryLead,
    plan: change.plan,
  };
}

export function revivePendingProposal(
  raw: unknown,
): PendingProposal | null {
  const parsed = pendingProposalSnapshotSchema.safeParse(raw);
  if (!parsed.success) {
    return null;
  }
  const snapshot = parsed.data;
  const drafts = new Map<number, PlannedDayStop[]>();
  for (const day of snapshot.drafts) {
    drafts.set(day.dayNumber, day.stops);
  }
  const change: PreparedItineraryChange = {
    tripId: snapshot.tripId,
    itinerary: snapshot.itinerary as Itinerary,
    drafts,
    affected: snapshot.affected,
    places: snapshot.places as Place[],
    summaryLead: snapshot.summaryLead,
    plan: snapshot.plan,
    reply: (revision, verified) =>
      `He aplicado todos los cambios en una sola revisión: ${snapshot.summaryLead} Nueva revisión ${revision}; la anterior se conserva. ${
        verified
          ? "He vuelto a calcular los trayectos afectados."
          : "No he podido verificar el tiempo de trayecto a pie; la revisión sí está guardada."
      }`,
  };
  return { change, baseRevision: snapshot.baseRevision };
}
