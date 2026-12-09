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
    defineAgentTool({
      name: "search_trip_knowledge",
      description: "Trip KB.",
      inputSchema: z.strictObject({
        query: z.string().trim().min(1).max(160),
      }),
      outputSchema: z.object({
        hits: z.array(z.object({ title: z.string(), content: z.string() })),
      }),
      execute: () => Promise.reject(new Error("No stored knowledge")),
      summarize: () => "Sin conocimiento persistido.",
    }),
    defineAgentTool({
      name: "search_topic",
      description: "Topic.",
      inputSchema: z.strictObject({
        query: z.string().trim().min(1).max(120),
      }),
      outputSchema: z.object({
        title: z.string(),
        extract: z.string(),
        url: z.url(),
      }),
      execute: () =>
        Promise.resolve({
          title: "Religión en Japón",
          extract: "Budismo y sintoísmo coexisten.",
          url: "https://es.wikipedia.org/wiki/Religi%C3%B3n_en_Jap%C3%B3n",
        }),
      summarize: (output) =>
        `Tema «${output.title}» (Wikipedia): ${output.extract}`,
    }),
    defineAgentTool({
      name: "search_places",
      description: "Places.",
      inputSchema: z.strictObject({
        categories: z.array(z.string()).optional(),
        limit: z.number().optional(),
      }),
      outputSchema: z.object({ places: z.array(z.unknown()) }),
      execute: () => Promise.resolve({ places: [] }),
      summarize: () => "Lugares cercanos: ninguno.",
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

  it("forces search_topic when the remote picks search_places for an encyclopedia ask", async () => {
    const plan = vi.fn(() =>
      Promise.resolve({
        kind: "tool" as const,
        tool: "search_places",
        arguments: { categories: ["temple"], limit: 5 },
      }),
    );
    const model = remoteModel(plan);

    const result = await runToolLoop({
      model,
      registry: stubRegistry(),
      context: {
        trip: buildTrip(),
        question:
          "¿Qué diferencias existen entre el budismo y el sintoísmo en Japón? ¿Hay algún lugar cercano a mi itinerario?",
        knownPlaceIds: new Set(),
        itineraryStopIds: new Set(),
        itineraryStopNames: new Set(),
      },
      recentMessages: [],
      contextProvided: true,
      hasItinerary: true,
      maxToolCalls: 2,
    });

    expect(result.calls[0]?.tool).toBe("search_trip_knowledge");
  });

  it("forces search_trip_knowledge when the remote picks search_places for a samurai ask (Q6)", async () => {
    const plan = vi.fn(() =>
      Promise.resolve({
        kind: "tool" as const,
        tool: "search_places",
        arguments: {
          categories: ["museum", "temple", "viewpoint"],
          limit: 5,
        },
      }),
    );
    const model = remoteModel(plan);

    const result = await runToolLoop({
      model,
      registry: stubRegistry(),
      context: {
        trip: buildTrip(),
        question:
          "Me interesa especialmente la historia de los samuráis y el período Sengoku. ¿Qué otros lugares debería visitar en Kioto relacionados con esta temática?",
        knownPlaceIds: new Set(),
        itineraryStopIds: new Set(),
        itineraryStopNames: new Set(),
      },
      recentMessages: [],
      contextProvided: true,
      hasItinerary: true,
      maxToolCalls: 2,
    });

    expect(result.calls[0]?.tool).toBe("search_trip_knowledge");
  });
});
