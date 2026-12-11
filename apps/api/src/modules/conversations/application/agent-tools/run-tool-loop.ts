import type { AssistantSource } from "@intellitravel/contracts";
import {
  agentStepSchema,
  maxAgentToolCalls,
  type AgentObservation,
  type AgentStep,
  type PlanToolStepInput,
} from "../../../assistant/agent-step.js";
import {
  LanguageModelRequestError,
  type ConversationTurn,
  type LanguageModel,
} from "../../../assistant/language-model.js";
import { planMockToolStep } from "../../../assistant/mock-tool-planner.js";
import type {
  AgentToolContext,
  AgentToolRegistry,
  AgentToolRunResult,
} from "./agent-tool.js";
import { agentToolNames } from "./agent-tools.js";

export type ModelFailureReason = "rate-limited" | "unavailable" | "malformed";

export interface ToolLoopInput {
  model: LanguageModel;
  registry: AgentToolRegistry;
  context: AgentToolContext;
  recentMessages: readonly ConversationTurn[];
  /** The trip/itinerary context is already part of the final facts. */
  contextProvided: boolean;
  hasItinerary: boolean;
  /** Named stops/catalog places the planner may open with get_place_details. */
  knownPlaces?: ReadonlyArray<{ id: string; name: string }>;
  maxToolCalls?: number;
}

/** A tool attempt with the arguments the planner chose (untrusted until sanitized). */
export interface ToolLoopCall {
  tool: string;
  arguments: unknown;
  result: AgentToolRunResult;
}

export interface ToolLoopResult {
  /** Every tool call attempted, in order (including rejected ones). */
  results: AgentToolRunResult[];
  /** Same attempts with their arguments, for the turn trace. */
  calls: ToolLoopCall[];
  /** Deduplicated sources from successful tools. */
  sources: AssistantSource[];
  modelFailureReason?: ModelFailureReason;
}

/**
 * Bounded planner/executor loop (ADR-0012). The model only picks the next
 * allowlisted tool; the registry validates name, arguments and output. Stops
 * on `final`, a repeated call, a planner failure or `maxToolCalls`.
 */
export async function runToolLoop(
  input: ToolLoopInput,
): Promise<ToolLoopResult> {
  const results: AgentToolRunResult[] = [];
  const calls: ToolLoopCall[] = [];
  const sources: AssistantSource[] = [];
  const observations: AgentObservation[] = [];
  const seen = new Set<string>();
  const limit = Math.min(
    input.maxToolCalls ?? maxAgentToolCalls,
    maxAgentToolCalls,
  );
  const plan = input.model.planToolStep?.bind(input.model);
  if (plan === undefined) {
    return { results, calls, sources };
  }

  // Remote providers only: if planning fails or returns an empty plan, finish
  // with deterministic heuristics. Mock (and test doubles with provider
  // "mock") keep their own `planToolStep` so suites can stub it.
  const allowHeuristicFallback = input.model.provider !== "mock";
  let heuristicFallback = false;
  let modelFailureReason: ModelFailureReason | undefined;

  for (let attempt = 0; attempt < limit; attempt += 1) {
    const planInput: PlanToolStepInput = {
      question: input.context.question,
      recentMessages: input.recentMessages,
      tools: input.registry.describe(),
      observations,
      remainingToolCalls: limit - attempt,
      contextProvided: input.contextProvided,
      hasItinerary: input.hasItinerary,
      ...(input.knownPlaces !== undefined && input.knownPlaces.length > 0
        ? { knownPlaces: input.knownPlaces }
        : {}),
    };

    let step: AgentStep;
    if (heuristicFallback) {
      step = planMockToolStep(planInput);
    } else {
      try {
        step = agentStepSchema.parse(await plan(planInput));
      } catch (error) {
        if (!allowHeuristicFallback) {
          return {
            results,
            calls,
            sources,
            modelFailureReason: failureReasonOf(error),
          };
        }
        modelFailureReason = failureReasonOf(error);
        heuristicFallback = true;
        step = planMockToolStep(planInput);
      }

      if (allowHeuristicFallback && observations.length === 0) {
        const heuristic = planMockToolStep(planInput);
        // Empty `final` → heal with heuristics (existing).
        // Encyclopedia/food topics: if the remote picks the wrong first tool
        // (e.g. search_places for budismo/sintoísmo) force trip KB / topic (Q4/Q7).
        if (heuristic.kind === "tool") {
          if (step.kind === "final") {
            step = heuristic;
            heuristicFallback = true;
          } else if (
            (heuristic.tool === "search_topic" ||
              heuristic.tool === "search_trip_knowledge") &&
            step.kind === "tool" &&
            step.tool !== "search_topic" &&
            step.tool !== "search_trip_knowledge"
          ) {
            step = heuristic;
            heuristicFallback = true;
          } else if (
            // Inventory of the current plan must not become a nearby search.
            (heuristic.tool === "get_trip_context" ||
              heuristic.tool === "get_place_details") &&
            step.kind === "tool" &&
            step.tool === "search_places"
          ) {
            step = heuristic;
            heuristicFallback = true;
          }
        }
      }
    }

    if (step.kind === "final") {
      break;
    }

    const signature = `${step.tool}:${stableJson(step.arguments)}`;
    if (seen.has(signature)) {
      break;
    }
    seen.add(signature);

    const result = await input.registry.run(
      step.tool,
      step.arguments,
      input.context,
    );
    results.push(result);
    calls.push({ tool: step.tool, arguments: step.arguments, result });
    observations.push({
      tool: result.tool,
      arguments: step.arguments,
      ok: result.ok,
      summary: result.ok ? result.plannerSummary : result.summary,
      ...(result.ok ? { data: result.output } : {}),
    });
    if (result.ok) {
      for (const source of result.sources) {
        if (!sources.some((entry) => entry.url === source.url)) {
          sources.push(source);
        }
      }
    }
  }

  return {
    results,
    calls,
    sources,
    ...(modelFailureReason ? { modelFailureReason } : {}),
  };
}

const toolIntro = "Con los datos disponibles del destino:";

/**
 * Traveler-readable facts from successful tool runs. `base` (e.g. the trip
 * context) goes first; a `get_trip_context` run is skipped when `base` already
 * carries the same data.
 */
export function composeFacts(
  base: string | null,
  results: readonly AgentToolRunResult[],
  options: { skipTripContext: boolean },
): string {
  const parts: string[] = [];
  if (base !== null && base.length > 0) {
    parts.push(base);
  }

  const extra = results.filter(
    (result): result is Extract<AgentToolRunResult, { ok: true }> =>
      result.ok &&
      !(
        options.skipTripContext && result.tool === agentToolNames.getTripContext
      ),
  );
  // The intro only fits place lookups; analysis tools state their own scope.
  const hasPlaces = extra.some(
    (result) =>
      result.tool === agentToolNames.searchPlaces ||
      result.tool === agentToolNames.getPlaceDetails ||
      result.tool === agentToolNames.searchTopic,
  );
  if (hasPlaces) {
    parts.push(toolIntro);
  }
  for (const result of extra) {
    parts.push(result.summary);
  }
  return parts.join("\n");
}

function failureReasonOf(error: unknown): ModelFailureReason {
  return error instanceof LanguageModelRequestError
    ? error.reason
    : "unavailable";
}

/** Order-independent JSON used only to detect repeated tool calls. */
function stableJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableJson(item)).join(",")}]`;
  }
  if (typeof value === "object" && value !== null) {
    return `{${Object.entries(value)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, item]) => `${JSON.stringify(key)}:${stableJson(item)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}
