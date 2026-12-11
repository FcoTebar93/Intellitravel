import type { AssistantSource, Trip } from "@intellitravel/contracts";
import { z } from "zod";
import type { AgentToolDescriptor } from "../../../assistant/agent-step.js";

/**
 * Allowlisted agent tools (ADR-0012). Each tool declares Zod schemas for its
 * input and output; the registry validates both, so neither model-chosen
 * arguments nor provider data reach application code unchecked.
 */

export interface AgentToolContext {
  /** Bound by the orchestrator: a tool can never act on another trip. */
  trip: Trip;
  /** Current traveler question (untrusted); only used to pick what to surface. */
  question: string;
  /**
   * Place ids a tool may open in this turn: itinerary stops plus results of
   * `search_places`. Mutated by tools; never populated from model output.
   */
  knownPlaceIds: Set<string>;
  /**
   * Current itinerary stops (ids + folded names) so `search_places` can exclude
   * them from recommendations. Empty when there is no itinerary yet.
   */
  itineraryStopIds: ReadonlySet<string>;
  itineraryStopNames: ReadonlySet<string>;
  /**
   * True only when the traveler's own message explicitly confirms a pending
   * proposal. Set by the orchestrator from deterministic text rules, never from
   * model output; write tools refuse to run without it.
   */
  writeAuthorized?: boolean;
  /** Side effects of tools in this turn, reported back to the orchestrator. */
  effects?: AgentTurnEffects;
}

export interface AgentTurnEffects {
  /** A tool stored a new itinerary revision. */
  itineraryUpdated: boolean;
}

export interface AgentToolDefinition<Input, Output> {
  name: string;
  description: string;
  inputSchema: z.ZodType<Input>;
  outputSchema: z.ZodType<Output>;
  execute(input: Input, context: AgentToolContext): Promise<Output>;
  /** Compact, already sanitized, traveler-readable text for the final facts. */
  summarize(output: Output, context: AgentToolContext): string;
  /** Text shown to the planner (may include ids it needs); defaults to `summarize`. */
  summarizeForPlanner?(output: Output, context: AgentToolContext): string;
  /** Sources worth showing to the traveler for this output. */
  sources?(output: Output): AssistantSource[];
  /** True when the run succeeded but found nothing worth answering with. */
  isEmpty?(output: Output): boolean;
}

export type AgentToolFailure = "invalid_input" | "failed";

export type AgentToolRunResult =
  | {
      ok: true;
      tool: string;
      output: unknown;
      summary: string;
      plannerSummary: string;
      sources: AssistantSource[];
      /** Valid output without useful content (e.g. a search with no results). */
      empty: boolean;
    }
  | { ok: false; tool: string; error: AgentToolFailure; summary: string };

export interface RegisteredAgentTool {
  readonly name: string;
  readonly descriptor: AgentToolDescriptor;
  run(
    rawInput: unknown,
    context: AgentToolContext,
  ): Promise<AgentToolRunResult>;
}

const failureSummaries: Record<AgentToolFailure, string> = {
  invalid_input: "Los argumentos de la herramienta no son válidos.",
  failed: "La herramienta no está disponible ahora mismo.",
};

/** Binds the generic definition to a type-erased, validating runner. */
export function defineAgentTool<Input, Output>(
  definition: AgentToolDefinition<Input, Output>,
): RegisteredAgentTool {
  const fail = (error: AgentToolFailure): AgentToolRunResult => ({
    ok: false,
    tool: definition.name,
    error,
    summary: failureSummaries[error],
  });

  return {
    name: definition.name,
    descriptor: {
      name: definition.name,
      description: definition.description,
      inputSchema: z.toJSONSchema(definition.inputSchema, {
        io: "input",
        unrepresentable: "any",
      }),
    },
    async run(rawInput, context) {
      const input = definition.inputSchema.safeParse(rawInput);
      if (!input.success) {
        return fail("invalid_input");
      }

      let output: Output;
      try {
        output = await definition.execute(input.data, context);
      } catch {
        return fail("failed");
      }

      const checked = definition.outputSchema.safeParse(output);
      if (!checked.success) {
        return fail("failed");
      }

      return {
        ok: true,
        tool: definition.name,
        output: checked.data,
        summary: definition.summarize(checked.data, context),
        plannerSummary: (
          definition.summarizeForPlanner ?? definition.summarize
        )(checked.data, context),
        sources: definition.sources?.(checked.data) ?? [],
        empty: definition.isEmpty?.(checked.data) ?? false,
      };
    },
  };
}

/** Closed set of tools: anything not registered is rejected, never executed. */
export class AgentToolRegistry {
  private readonly tools: ReadonlyMap<string, RegisteredAgentTool>;

  constructor(tools: readonly RegisteredAgentTool[]) {
    this.tools = new Map(tools.map((tool) => [tool.name, tool] as const));
  }

  get names(): string[] {
    return [...this.tools.keys()];
  }

  describe(): AgentToolDescriptor[] {
    return [...this.tools.values()].map((tool) => tool.descriptor);
  }

  has(name: string): boolean {
    return this.tools.has(name);
  }

  async run(
    name: string,
    rawInput: unknown,
    context: AgentToolContext,
  ): Promise<AgentToolRunResult> {
    const tool = this.tools.get(name);
    if (tool === undefined) {
      return {
        ok: false,
        tool: name.slice(0, 64),
        error: "invalid_input",
        summary: "Herramienta no permitida.",
      };
    }
    return tool.run(rawInput, context);
  }
}
