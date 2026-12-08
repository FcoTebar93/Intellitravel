import { describe, expect, it, vi } from "vitest";
import type { AgentStep } from "../../../assistant/agent-step.js";
import {
  LanguageModelRequestError,
  type LanguageModel,
} from "../../../assistant/language-model.js";
import { buildTrip } from "../../../itineraries/itineraries.testing.js";
import { AgentToolRegistry, defineAgentTool } from "./agent-tool.js";
import { runToolLoop } from "./run-tool-loop.js";
import { z } from "zod";

function stubRegistry() {
  return new AgentToolRegistry([
    defineAgentTool({
      name: "evaluate_itinerary",
      description: "Evaluate.",
      inputSchema: z.strictObject({
        dayNumber: z.number().int().min(1).max(7).optional(),
      }),
      outputSchema: z.object({ ok: z.literal(true) }),
      execute: () => Promise.resolve({ ok: true as const }),
      summarize: () =>
        "Evaluación del itinerario: día 1 ~100 min. No verificado: horarios de apertura.",
    }),
  ]);
}

function remoteModel(plan: () => Promise<AgentStep>): LanguageModel {
  return {
    provider: "groq",
    generateReply: (facts) => Promise.resolve(facts),
    classifyIntent: () =>
      Promise.resolve({
        intent: "general_travel_question",
        placeNameHint: null,
      }),
    explainPlace: () => Promise.resolve("ok"),
    proposeItinerary: () => Promise.reject(new Error("not used")),
    planToolStep: plan,
  };
}

describe("runToolLoop remote fallback", () => {
  it("uses mock heuristics when the remote planner fails", async () => {
    const model = remoteModel(() =>
      Promise.reject(new LanguageModelRequestError("rate-limited")),
    );

    const result = await runToolLoop({
      model,
      registry: stubRegistry(),
      context: {
        trip: buildTrip(),
        question:
          "¿Cuánto tiempo necesitaría para visitar los lugares incluyendo desplazamientos?",
        knownPlaceIds: new Set(),
        itineraryStopIds: new Set(),
        itineraryStopNames: new Set(),
      },
      recentMessages: [],
      contextProvided: true,
      hasItinerary: true,
    });

    expect(result.modelFailureReason).toBe("rate-limited");
    expect(result.calls.map((call) => call.tool)).toContain(
      "evaluate_itinerary",
    );
  });

  it("uses mock heuristics when the remote returns an empty final plan", async () => {
    const plan = vi.fn(() => Promise.resolve({ kind: "final" as const }));
    const model = remoteModel(plan);

    const result = await runToolLoop({
      model,
      registry: stubRegistry(),
      context: {
        trip: buildTrip(),
        question:
          "Revisa si las duraciones de las visitas y los desplazamientos son razonables.",
        knownPlaceIds: new Set(),
        itineraryStopIds: new Set(),
        itineraryStopNames: new Set(),
      },
      recentMessages: [],
      contextProvided: true,
      hasItinerary: true,
    });

    expect(result.calls.map((call) => call.tool)).toContain(
      "evaluate_itinerary",
    );
    expect(plan).toHaveBeenCalled();
  });
});
