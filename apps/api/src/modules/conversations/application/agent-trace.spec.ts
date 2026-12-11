import {
  agentTraceSchema,
  conversationMessageMetadataSchema,
} from "@intellitravel/contracts";
import { randomUUID } from "node:crypto";
import { buildPlace } from "../../itineraries/itineraries.testing.js";
import { describe, expect, it, vi } from "vitest";
import {
  GeminiRequestError,
  type AgentStep,
  type LanguageModel,
  MockLanguageModel,
  type PlanToolStepInput,
} from "../../assistant/language-model.js";
import { kiyomizu, museum, setup } from "./agent-turn.testing.js";
import {
  buildAgentTrace,
  digestToolArguments,
  toTraceToolCall,
} from "./agent-trace.js";

describe("digestToolArguments", () => {
  it("keeps harmless arguments as compact JSON", () => {
    expect(
      digestToolArguments({ categories: ["museum", "temple"], limit: 5 }),
    ).toBe('{"categories":["museum","temple"],"limit":5}');
  });

  it("redacts credentials and coordinates and masks URLs", () => {
    const digest = digestToolArguments({
      apiKey: "sk-secret-123",
      token: "abc",
      password: "hunter2",
      lat: 35.011,
      longitude: 135.768,
      link: "https://example.com/path?key=zzz",
      nested: { Authorization: "Bearer xyz", ok: "fine" },
    });

    expect(digest).not.toContain("sk-secret-123");
    expect(digest).not.toContain("hunter2");
    expect(digest).not.toContain("Bearer xyz");
    expect(digest).not.toContain("35.011");
    expect(digest).not.toContain("135.768");
    expect(digest).not.toContain("example.com");
    expect(digest).toContain("[redacted]");
    expect(digest).toContain("[url]");
    expect(digest).toContain('"ok":"fine"');
  });

  it("bounds long strings, arrays, depth and total length", () => {
    const digest = digestToolArguments({
      text: "x".repeat(500),
      list: Array.from({ length: 50 }, (_, index) => index),
      deep: { a: { b: { c: { d: 1 } } } },
      many: Object.fromEntries(
        Array.from({ length: 40 }, (_, index) => [
          `key${index}`,
          "v".repeat(40),
        ]),
      ),
    });

    expect(digest.length).toBeLessThanOrEqual(300);
    expect(digest).not.toContain("x".repeat(100));
  });

  it("returns an empty object for unusable input and strips control characters", () => {
    expect(digestToolArguments(undefined)).toBe("{}");
    expect(digestToolArguments("a\u0000b\nc")).toBe('"a b c"');
    expect(digestToolArguments(Symbol("x"))).toBe("null");
  });
});

describe("toTraceToolCall", () => {
  it("maps ok, empty and rejected runs to a status and a short digest", () => {
    const base = { tool: "search_places", arguments: { limit: 2 } };
    expect(
      toTraceToolCall({
        ...base,
        result: {
          ok: true,
          tool: "search_places",
          output: {},
          summary: "Lugares: A",
          plannerSummary: "A",
          sources: [],
          empty: false,
        },
      }).status,
    ).toBe("ok");
    expect(
      toTraceToolCall({
        ...base,
        result: {
          ok: true,
          tool: "search_places",
          output: {},
          summary: "Sin resultados",
          plannerSummary: "",
          sources: [],
          empty: true,
        },
      }).status,
    ).toBe("empty");
    const rejected = toTraceToolCall({
      tool: "delete_trip",
      arguments: {},
      result: {
        ok: false,
        tool: "delete_trip",
        error: "invalid_input",
        summary: "Herramienta no permitida.",
      },
    });
    expect(rejected).toMatchObject({
      tool: "delete_trip",
      status: "invalid_input",
      resultDigest: "Herramienta no permitida.",
    });
  });
});

describe("buildAgentTrace", () => {
  it("never copies the traveler's text and produces a valid trace", () => {
    const text = "Mi correo es persona@example.com, ¿qué ver en Kioto?";
    const trace = buildAgentTrace({
      route: "trip_question",
      messageText: text,
      classifiedIntent: "unknown",
      publicIntent: "general_travel_question",
      placeSelected: false,
      hasPlaceHint: false,
      contextFields: ["summary"],
      toolCalls: [],
      provider: "mock",
      modelUsed: false,
      clarification: false,
      itineraryUpdated: false,
      proposalPending: false,
      reply: "respuesta",
      sources: [],
    });

    expect(agentTraceSchema.safeParse(trace).success).toBe(true);
    expect(JSON.stringify(trace)).not.toContain("persona@example.com");
    expect(trace.messageChars).toBe(text.length);
    expect(trace.messageDigest).toMatch(/^[0-9a-f]{12}$/);
    expect(trace.replyChars).toBe("respuesta".length);
  });

  it("records ruled vs model intent resolution without traveler text", () => {
    const text = "¿Qué museos incluye mi itinerario?";
    const trace = buildAgentTrace({
      route: "trip_question",
      messageText: text,
      classifiedIntent: "general_travel_question",
      publicIntent: "general_travel_question",
      ruledIntent: "general_travel_question",
      modelIntent: "modify_itinerary",
      intentResolution: "override_rules_read",
      placeSelected: false,
      hasPlaceHint: false,
      contextFields: ["summary"],
      toolCalls: [],
      provider: "groq",
      modelUsed: false,
      clarification: false,
      itineraryUpdated: false,
      proposalPending: false,
      reply: "museos…",
      sources: [],
    });
    expect(agentTraceSchema.safeParse(trace).success).toBe(true);
    expect(trace.ruledIntent).toBe("general_travel_question");
    expect(trace.modelIntent).toBe("modify_itinerary");
    expect(trace.intentResolution).toBe("override_rules_read");
    expect(JSON.stringify(trace)).not.toContain("museos incluye");
  });
});

describe("conversation metadata schema", () => {
  const trace = buildAgentTrace({
    route: "clarification",
    messageText: "asdf",
    classifiedIntent: "unknown",
    publicIntent: "unknown",
    placeSelected: false,
    hasPlaceHint: false,
    contextFields: [],
    toolCalls: [],
    provider: "mock",
    modelUsed: false,
    clarification: true,
    itineraryUpdated: false,
    proposalPending: false,
    reply: "x",
    sources: [],
  });

  it("keeps the typed trace and still drops unknown keys", () => {
    const parsed = conversationMessageMetadataSchema.parse({
      intent: "unknown",
      trace,
      secret: "nope",
      trace2: { apiKey: "nope" },
    });

    expect(parsed).toEqual({ intent: "unknown", trace });
  });

  it("drops nothing from old messages without a trace and rejects malformed traces", () => {
    expect(
      conversationMessageMetadataSchema.parse({ intent: "unknown" }),
    ).toEqual({
      intent: "unknown",
    });
    expect(
      conversationMessageMetadataSchema.safeParse({
        trace: { ...trace, toolCalls: [{ tool: "x" }] },
      }).success,
    ).toBe(false);
  });
});

const sanjusangendo = buildPlace("node:2001", {
  name: "Sanjusangen-do",
  category: "temple",
});

function plannerModel(
  plan: (input: PlanToolStepInput) => AgentStep,
  overrides: Partial<LanguageModel> = {},
): LanguageModel {
  const mock = new MockLanguageModel();
  return {
    provider: "mock",
    generateReply: (facts) => mock.generateReply(facts),
    classifyIntent: (input) => mock.classifyIntent(input),
    explainPlace: (input) => mock.explainPlace(input),
    proposeItinerary: (input) => mock.proposeItinerary(input),
    planToolStep: (input) => Promise.resolve(plan(input)),
    ...overrides,
  };
}

describe("turn trace persisted by HandleTripMessage", () => {
  it("records route, intent, context fields, tool calls and state for a tool turn", async () => {
    const { useCase, trip, conversation } = setup({
      itineraryPlaces: [museum, kiyomizu],
      itinerarySegments: true,
      catalog: [museum, kiyomizu],
    });

    const { response, trace } = await useCase.executeWithDiagnostics(trip.id, {
      text: "Si salgo a las 9:00, ¿a qué hora termino el día 1?",
    });

    expect(trace).toMatchObject({
      version: 1,
      route: "trip_question",
      classifiedIntent: "general_travel_question",
      publicIntent: "general_travel_question",
      provider: "mock",
      modelUsed: false,
      itineraryUpdated: false,
      proposalPending: false,
      clarification: false,
    });
    expect(trace.toolCalls).toEqual([
      expect.objectContaining({
        tool: "calculate_day_schedule",
        arguments: '{"startTime":"09:00","dayNumber":1}',
        status: "ok",
      }),
    ]);
    expect(trace.toolCalls[0]?.resultDigest).toContain("11:12");
    // The analysis tool carries its own figures, so the base context is not included.
    expect(trace.contextFields).toEqual([]);
    expect(response.message.metadata.trace).toEqual(trace);
    expect(conversation.messages.at(-1)?.metadata.trace).toEqual(trace);
  });

  it("records the base context fields when the answer uses them", async () => {
    const { useCase, trip } = setup({ itineraryPlaces: [museum, kiyomizu] });

    const { trace } = await useCase.executeWithDiagnostics(trip.id, {
      text: "¿Cuántos días dura el viaje?",
    });

    expect(trace.route).toBe("trip_question");
    expect(trace.contextFields).toEqual(
      expect.arrayContaining(["summary", "stops"]),
    );
  });

  it("records a pending proposal, then its confirmation and the update", async () => {
    const { useCase, trip } = setup({
      itineraryPlaces: [museum, kiyomizu],
      searchResult: [sanjusangendo],
    });

    const proposed = await useCase.executeWithDiagnostics(trip.id, {
      text: "¿Podrías sustituir Kyoto National Museum por Sanjusangen-do?",
    });
    expect(proposed.trace).toMatchObject({
      route: "itinerary_edit",
      itineraryUpdated: false,
      proposalPending: true,
    });

    const applied = await useCase.executeWithDiagnostics(trip.id, {
      text: "Sí, aplícalo",
    });
    expect(applied.trace).toMatchObject({
      route: "apply_confirmation",
      publicIntent: "modify_itinerary",
      itineraryUpdated: true,
      proposalPending: false,
    });
    expect(applied.trace.toolCalls).toEqual([
      expect.objectContaining({
        tool: "apply_itinerary_changes",
        arguments: '{"confirm":true}',
      }),
    ]);
  });

  it("records rejected tool calls with sanitized arguments and no secrets", async () => {
    const steps: AgentStep[] = [
      { kind: "tool", tool: "delete_trip", arguments: { apiKey: "sk-abc" } },
      {
        kind: "tool",
        tool: "search_places",
        arguments: { lat: 1, lon: 2, limit: 3 },
      },
      {
        kind: "tool",
        tool: "get_place_details",
        arguments: { placeId: randomUUID() },
      },
    ];
    let index = 0;
    const { useCase, trip } = setup({
      model: plannerModel(() => steps[index++] ?? { kind: "final" }),
      searchResult: [museum],
    });

    const { trace } = await useCase.executeWithDiagnostics(trip.id, {
      text: "asdf",
    });

    expect(trace.route).toBe("trip_question");
    expect(trace.toolCalls.map((call) => [call.tool, call.status])).toEqual([
      ["delete_trip", "invalid_input"],
      ["search_places", "invalid_input"],
      ["get_place_details", "failed"],
    ]);
    const serialized = JSON.stringify(trace);
    expect(serialized).not.toContain("sk-abc");
    expect(trace.toolCalls[0]?.arguments).toContain("[redacted]");
    expect(trace.toolCalls[1]?.arguments).toContain("[redacted]");
  });

  it("records the model failure reason on the trace but not in the response", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const model: LanguageModel = {
        provider: "gemini",
        generateReply: () =>
          Promise.reject(new GeminiRequestError("rate-limited")),
        classifyIntent: () =>
          Promise.resolve({
            intent: "general_travel_question",
            placeNameHint: null,
          }),
        explainPlace: () =>
          Promise.reject(new GeminiRequestError("unavailable")),
        proposeItinerary: () =>
          Promise.reject(new GeminiRequestError("unavailable")),
      };
      const { useCase, trip } = setup({ model });

      const { response, trace, modelFailureReason } =
        await useCase.executeWithDiagnostics(trip.id, {
          text: "¿Cuántos días dura el viaje?",
        });

      expect(modelFailureReason).toBe("rate-limited");
      expect(trace.modelFailureReason).toBe("rate-limited");
      expect(trace.provider).toBe("gemini");
      expect(trace.modelUsed).toBe(false);
      expect(response).not.toHaveProperty("modelFailureReason");
    } finally {
      spy.mockRestore();
    }
  });

  it("marks a clarification turn without tools", async () => {
    const { useCase, trip } = setup();

    const { trace } = await useCase.executeWithDiagnostics(trip.id, {
      text: "asdf",
    });

    expect(trace).toMatchObject({
      route: "clarification",
      classifiedIntent: "unknown",
      publicIntent: "unknown",
      clarification: true,
      toolCalls: [],
    });
  });
});
