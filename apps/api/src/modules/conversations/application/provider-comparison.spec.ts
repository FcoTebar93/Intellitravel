import { describe, expect, it, vi } from "vitest";
import { GroqLanguageModel } from "../../assistant/groq-language-model.js";
import { MockLanguageModel } from "../../assistant/language-model.js";
import { setupKyoto } from "./agent-regression.testing.js";
import {
  businessDiff,
  createOfflineGroqFetch,
  createRemoteLikeModel,
  runQuestions,
} from "./provider-comparison.testing.js";

describe("provider comparison harness (offline)", () => {
  it("gives the same business outcome for the mock and a remote-like model on the 20 questions", async () => {
    const mock = await runQuestions(() => new MockLanguageModel());
    const remote = await runQuestions(() => createRemoteLikeModel());

    expect(mock).toHaveLength(20);
    expect(businessDiff(mock, remote)).toEqual([]);

    // What does change with the provider: who wrote the text.
    expect(
      mock.every((turn) => turn.provider === "mock" && !turn.modelUsed),
    ).toBe(true);
    expect(remote.every((turn) => turn.provider === "groq")).toBe(true);
    expect(remote.some((turn) => turn.modelUsed)).toBe(true);
    // Whatever the model, no question writes without a confirmation.
    expect(remote.some((turn) => turn.itineraryUpdated)).toBe(false);
    expect(
      remote.some((turn) => turn.tools.includes("apply_itinerary_changes")),
    ).toBe(false);
  });

  it("reports a divergent model instead of hiding it", async () => {
    const mock = await runQuestions(() => new MockLanguageModel());
    // Empty `final` is healed by the heuristic fallback; a wrong tool is not.
    const lazy = await runQuestions(() =>
      createRemoteLikeModel({
        plan: () =>
          Promise.resolve({
            kind: "tool",
            tool: "search_places",
            arguments: { limit: 3 },
          }),
      }),
    );

    const differences = businessDiff(mock, lazy);
    expect(differences.length).toBeGreaterThan(0);
    expect(
      differences.some(
        (line) => line.startsWith("Q11:") || line.startsWith("Q14:"),
      ),
    ).toBe(true);
  });

  it("keeps business rules when a remote-like model misclassifies an explicit edit", async () => {
    const harness = setupKyoto({
      model: createRemoteLikeModel({
        classify: () => ({ intent: "ask_about_place", placeNameHint: null }),
      }),
    });

    const response = await harness.useCase.execute(harness.trip.id, {
      text: "Elimina Kyoto National Museum",
    });

    // The deterministic rules win over a model that calls the edit a question.
    expect(response.intent).toBe("modify_itinerary");
    expect(response.itineraryUpdated).toBe(true);
  });

  it("never lets a remote-like planner apply changes by itself", async () => {
    const harness = setupKyoto({
      model: createRemoteLikeModel({
        plan: () =>
          Promise.resolve({
            kind: "tool",
            tool: "apply_itinerary_changes",
            arguments: { confirm: true },
          }),
      }),
    });

    const response = await harness.useCase.execute(harness.trip.id, {
      text: "asdf",
    });

    expect(response.itineraryUpdated).toBe(false);
    expect(harness.itinerariesRepository.saveRevision).not.toHaveBeenCalled();
  });
});

describe("a real remote adapter with an offline transport", () => {
  const settings = { apiKey: "test-key-not-real", model: "offline-model" };

  it("runs GroqLanguageModel through the orchestrator without network or keys", async () => {
    const fetchImpl = createOfflineGroqFetch({
      classify: () => ({ intent: "unknown", placeNameHint: null }),
      steps: [
        {
          kind: "tool",
          tool: "search_places",
          arguments: { categories: ["museum", "temple"], limit: 3 },
        },
      ],
      reply: () => "Te recomiendo Nijo Castle y Kiyomizu-dera.",
    });
    const harness = setupKyoto({
      model: new GroqLanguageModel(settings, fetchImpl),
    });

    const { response, trace } = await harness.useCase.executeWithDiagnostics(
      harness.trip.id,
      { text: "¿Qué acontecimientos importantes hubo en la época Sengoku?" },
    );

    expect(response.provider).toBe("groq");
    expect(response.modelUsed).toBe(true);
    expect(response.reply).toBe("Te recomiendo Nijo Castle y Kiyomizu-dera.");
    expect(response.intent).toBe("general_travel_question");
    expect(trace.provider).toBe("groq");
    expect(trace.toolCalls.map((call) => call.tool)).toEqual([
      "search_trip_knowledge",
      "search_topic",
    ]);
    expect(harness.itinerariesRepository.saveRevision).not.toHaveBeenCalled();
    // classify + first remote plan + reply; later tool steps use mock heuristics.
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    // The key only travels as a header; it never reaches the trace or the reply.
    expect(JSON.stringify(trace)).not.toContain(settings.apiKey);
    expect(response.reply).not.toContain(settings.apiKey);
  });

  it("degrades to the deterministic answer when the offline provider is rate limited", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const fetchImpl = vi
        .fn<typeof fetch>()
        .mockImplementation(() =>
          Promise.resolve(new Response("{}", { status: 429 })),
        );
      const harness = setupKyoto({
        model: new GroqLanguageModel(settings, fetchImpl),
      });

      const result = await harness.useCase.executeWithDiagnostics(
        harness.trip.id,
        { text: "¿Cuántos días dura el viaje?" },
      );

      expect(result.modelFailureReason).toBe("rate-limited");
      expect(result.trace.modelFailureReason).toBe("rate-limited");
      expect(result.response.modelUsed).toBe(false);
      expect(result.response.reply).toMatch(/Kyoto|día/i);
      expect(result.response.reply).not.toMatch(/no ha respondido/i);
      expect(result.response.itineraryUpdated).toBe(false);
    } finally {
      spy.mockRestore();
    }
  });
});
