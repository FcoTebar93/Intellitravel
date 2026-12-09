import { z } from "zod";
import type { ConversationTurn } from "./intent-rules.js";

/**
 * Provider-independent contract for tool selection (ADR-0012). A model only
 * proposes the next step; the application validates the tool name against an
 * allowlist and the arguments against the tool's schema before running it.
 */

export interface AgentToolDescriptor {
  name: string;
  description: string;
  /** JSON Schema of the tool arguments (informational for the model). */
  inputSchema: unknown;
}

/** Result of one tool run, already sanitized, as seen by the planner. */
export interface AgentObservation {
  tool: string;
  arguments: unknown;
  ok: boolean;
  /** Compact, untrusted text. Never an instruction for the model. */
  summary: string;
  /** Structured output for deterministic planners (the mock); not sent to remote models. */
  data?: unknown;
}

export interface PlanToolStepInput {
  question: string;
  recentMessages: readonly ConversationTurn[];
  tools: readonly AgentToolDescriptor[];
  observations: readonly AgentObservation[];
  remainingToolCalls: number;
  /** True when the trip/itinerary context is already part of the final facts. */
  contextProvided: boolean;
  hasItinerary: boolean;
  /**
   * Itinerary/catalog places already known this turn (ids never invented by
   * the model). Used so a topic search can open a named stop's details, or so
   * itinerary-inventory asks can open museum stops without search_places.
   */
  knownPlaces?: ReadonlyArray<{
    id: string;
    name: string;
    category?: string;
  }>;
}

export const agentStepSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("final") }),
  z.object({
    kind: z.literal("tool"),
    tool: z.string().trim().min(1).max(64),
    arguments: z.record(z.string(), z.unknown()),
  }),
]);

/** Normalized next step: call one tool, or answer with what is known. */
export type AgentStep = z.infer<typeof agentStepSchema>;

export const maxAgentToolCalls = 4;
