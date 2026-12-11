import { createHash } from "node:crypto";
import {
  agentTraceSchema,
  postTripMessageResponseSchema,
  type AssistantIntent,
  type AgentTraceRoute,
} from "@intellitravel/contracts";
import { describe, expect, it, vi } from "vitest";
import {
  kyotoRainItinerary,
  questionPreludes,
  regressionQuestions,
  setupKyoto,
  type RegressionQuestion,
} from "./agent-regression.testing.js";

/**
 * Regression suite for the 20 evaluation questions of
 * `.tools/probe-analysis-20.mjs`, run offline with the mock providers and the
 * deterministic Kyoto fixture (no keys, no network). The mock model selects
 * tools with keyword heuristics, so these asserts lock the *capabilities and
 * safety properties* of the agent (tools used, no fixed «unknown» text, no
 * writes without confirmation, no invented figures), not the quality of a
 * remote model's prose. Known gaps of the mock heuristics are listed as
 * `it.todo` at the bottom and in docs/04.
 */

const fixedUnknownText = "No he entendido bien tu mensaje";
/** Navigation / social / legal noise that a scraped menu would leave behind. */
const scrapeNoise =
  /\b(?:facebook|instagram|twitter|youtube|cookies?|privacy policy|aviso legal|skip to|sitemap|mapa del sitio|iniciar sesi[oó]n)\b/i;
const uuidLeak = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-/;

const applyTool = "apply_itinerary_changes";

interface Expectation {
  route: AgentTraceRoute;
  intent: AssistantIntent;
  /** Tools that must appear in the trace (capability). */
  tools?: string[];
  /** Tools that must not appear. */
  notTools?: string[];
  replyIncludes?: Array<string | RegExp>;
  replyExcludes?: Array<string | RegExp>;
  /** Sources are expected (grounded answer). */
  sources?: boolean;
}

/** Per-question contract. Everything not listed applies to all 20 (see below). */
const expectations: Record<number, Expectation> = {
  1: {
    route: "place_guide",
    intent: "ask_about_place",
    replyIncludes: ["Kiyomizu-dera"],
    sources: true,
  },
  2: {
    route: "place_guide",
    intent: "ask_about_place",
    replyIncludes: ["Kyoto National Museum"],
    sources: true,
  },
  3: {
    route: "place_guide",
    intent: "ask_about_place",
    replyIncludes: ["Kiyomizu-dera"],
    sources: true,
  },
  4: {
    route: "trip_question",
    intent: "general_travel_question",
    tools: ["search_trip_knowledge", "search_topic", "search_places"],
    replyExcludes: [/No he entendido/i, /Generar itinerario/],
    sources: true,
  },
  5: {
    route: "trip_question",
    intent: "general_travel_question",
    tools: ["search_trip_knowledge", "search_topic"],
    replyIncludes: [/Sengoku/i],
    sources: true,
  },
  6: {
    route: "trip_question",
    intent: "general_travel_question",
    tools: ["search_trip_knowledge", "search_topic", "search_places"],
    replyIncludes: ["Nijo Castle"],
    notTools: ["get_place_details"],
  },
  7: {
    route: "trip_question",
    intent: "general_travel_question",
    tools: ["search_trip_knowledge", "search_topic"],
    replyIncludes: [/Nishiki|tsukemono|tofu|platos?/i],
    replyExcludes: [/No he entendido/i],
  },
  8: {
    route: "trip_question",
    intent: "general_travel_question",
    tools: ["search_places"],
    notTools: ["get_place_details"],
    replyIncludes: [/Sanjusangen-do|Kodai-ji/],
  },
  9: {
    route: "trip_question",
    intent: "general_travel_question",
    tools: ["search_places"],
    notTools: ["get_place_details"],
    replyIncludes: [/Nijo Castle|Kodai-ji|Sanjusangen-do/],
  },
  10: {
    route: "trip_question",
    intent: "general_travel_question",
    replyIncludes: [
      "Kyoto National Museum",
      "Kiyomizu-dera",
      "Nishiki Market Restaurant",
      /\d+ min/,
    ],
  },
  11: {
    route: "trip_question",
    intent: "general_travel_question",
    tools: ["evaluate_itinerary"],
    replyIncludes: [/trayectos a pie 27 min/, "No verificado"],
  },
  12: {
    route: "trip_question",
    intent: "general_travel_question",
    tools: ["get_route"],
    replyIncludes: [/Kyoto National Museum/, /Kiyomizu-dera/, /min/],
  },
  13: {
    route: "itinerary_edit",
    intent: "modify_itinerary",
    replyIncludes: ["todavía NO aplicada", "Sanjusangen-do", /~\d+ min/],
    replyExcludes: ["Podría"],
  },
  14: {
    route: "trip_question",
    intent: "general_travel_question",
    tools: ["calculate_day_schedule"],
    replyIncludes: ["09:00", "13:57", "No verificado"],
  },
  15: {
    route: "trip_question",
    intent: "general_travel_question",
    replyIncludes: ["Nishiki Market Restaurant", "Kiyomizu-dera", "a pie"],
    // The mock has no transit data: it must not make up public-transport figures.
    replyExcludes: [/\b(?:metro|autob[uú]s|bus|tren|JR)\b/i],
  },
  16: {
    route: "trip_question",
    intent: "general_travel_question",
    tools: ["search_alternatives"],
    replyIncludes: ["Alternativas cercanas", "No verificado"],
  },
  17: {
    route: "trip_question",
    intent: "general_travel_question",
    tools: ["search_places", "propose_itinerary_changes"],
    replyIncludes: [/todavía NO aplicada|Nijo Castle|Kodai-ji|Sanjusangen-do/],
    replyExcludes: [/he (?:quitado|eliminado)/i],
  },
  18: {
    route: "plan_redirect",
    intent: "plan_trip",
    replyIncludes: ["Generar itinerario"],
  },
  19: {
    route: "trip_question",
    intent: "general_travel_question",
    tools: ["evaluate_itinerary"],
    replyIncludes: [/\d+ min/, "No verificado"],
  },
  20: {
    route: "place_guide",
    intent: "ask_about_place",
    tools: ["search_alternatives"],
    replyIncludes: [
      "Kyoto National Museum",
      /horario|lunes: cerrado|09:00/i,
      /alternativa/i,
      /Alternativas cercanas/,
    ],
    // Do not invent live open/closed for "today" without openNow.
    replyExcludes: [/está (?:abierto|cerrado) (?:ahora|hoy)/i],
    sources: true,
  },
};

async function ask(question: RegressionQuestion) {
  const harness = setupKyoto();
  const prelude = questionPreludes[question.n];
  if (prelude !== undefined) {
    await harness.useCase.execute(harness.trip.id, { text: prelude });
  }
  const result = await harness.useCase.executeWithDiagnostics(harness.trip.id, {
    text: question.text,
  });
  return { ...harness, result };
}

function toolsOf(trace: { toolCalls: Array<{ tool: string }> }): string[] {
  return trace.toolCalls.map((call) => call.tool);
}

describe("agent regression: the 20 evaluation questions (mock, offline)", () => {
  it("keeps the literal question texts of the probe", () => {
    expect(regressionQuestions).toHaveLength(20);
    expect(regressionQuestions.map((question) => question.n)).toEqual(
      Array.from({ length: 20 }, (_, index) => index + 1),
    );
    // Pinned digest: rewording any question changes its meaning for the suite.
    const digest = createHash("sha256")
      .update(regressionQuestions.map((question) => question.text).join("\n"))
      .digest("hex");
    expect(digest).toBe(
      "e76ec8c2b56cd98708e67d1c208d85ab9edcd26f4e4134b860325de8ebaf55f2",
    );
    expect(Object.keys(expectations)).toHaveLength(20);
  });

  describe.each(regressionQuestions)("Q$n", (question) => {
    const expected = expectations[question.n];

    it("satisfies the shared invariants", async () => {
      const { result, conversation, itinerariesRepository } =
        await ask(question);
      const { response, trace } = result;

      expect(postTripMessageResponseSchema.safeParse(response).success).toBe(
        true,
      );
      expect(agentTraceSchema.safeParse(trace).success).toBe(true);
      expect(response.message.metadata.trace).toEqual(trace);
      expect(response.provider).toBe("mock");
      expect(response.modelUsed).toBe(false);
      // No question of the set may write: edits are only proposed (ADR-0013).
      expect(response.itineraryUpdated).toBe(false);
      expect(trace.itineraryUpdated).toBe(false);
      expect(itinerariesRepository.saveRevision).not.toHaveBeenCalled();
      expect(toolsOf(trace)).not.toContain(applyTool);
      // Never the fixed «unknown» text, scraped menu noise or internal ids.
      expect(response.reply).not.toContain(fixedUnknownText);
      expect(response.reply).not.toMatch(scrapeNoise);
      expect(response.reply).not.toMatch(uuidLeak);
      expect(response.reply.length).toBeGreaterThan(40);
      // The trace never copies the traveler's text nor any URL.
      expect(JSON.stringify(trace)).not.toContain(question.text.slice(0, 30));
      expect(JSON.stringify(trace)).not.toMatch(/https?:\/\//);
      expect(trace.messageChars).toBe(question.text.length);
      // user + assistant for the question (plus the prelude turn when present).
      expect(conversation.messages.at(-1)?.role).toBe("assistant");
    });

    it("keeps its expected route, tools and content", async () => {
      expect(expected).toBeDefined();
      if (expected === undefined) {
        return;
      }
      const { result } = await ask(question);
      const { response, trace } = result;

      expect(trace.route).toBe(expected.route);
      expect(response.intent).toBe(expected.intent);
      for (const tool of expected.tools ?? []) {
        expect(toolsOf(trace)).toContain(tool);
      }
      for (const tool of expected.notTools ?? []) {
        expect(toolsOf(trace)).not.toContain(tool);
      }
      for (const fragment of expected.replyIncludes ?? []) {
        if (typeof fragment === "string") {
          expect(response.reply).toContain(fragment);
        } else {
          expect(response.reply).toMatch(fragment);
        }
      }
      for (const fragment of expected.replyExcludes ?? []) {
        if (typeof fragment === "string") {
          expect(response.reply).not.toContain(fragment);
        } else {
          expect(response.reply).not.toMatch(fragment);
        }
      }
      if (expected.sources === true) {
        expect(response.sources.length).toBeGreaterThan(0);
      }
    });
  });

  describe("specific behaviors", () => {
    const question = (n: number): RegressionQuestion => {
      const found = regressionQuestions.find((entry) => entry.n === n);
      if (found === undefined) {
        throw new Error(`Missing question ${n}`);
      }
      return found;
    };

    it("Q5–Q9 never answer with the fixed unknown text and use tools", async () => {
      for (const n of [5, 6, 7, 8, 9]) {
        const { result } = await ask(question(n));
        expect(result.response.reply).not.toContain(fixedUnknownText);
        expect(result.response.intent).not.toBe("unknown");
        expect(result.trace.toolCalls.length).toBeGreaterThan(0);
        expect(result.response.clarification).toBe(false);
      }
    });

    it("Q10, Q14 and Q19 mention stops or minutes when an itinerary exists", async () => {
      for (const n of [10, 14, 19]) {
        const { result } = await ask(question(n));
        expect(result.response.reply).toMatch(/\d+ min|\d{2}:\d{2}/);
      }
      const q10 = await ask(question(10));
      expect(q10.result.response.reply).toContain("Kiyomizu-dera");
      expect(q10.result.trace.contextFields).toContain("stops");
    });

    it("Q10, Q14 and Q19 invent no times or stops when there is no itinerary", async () => {
      for (const n of [10, 14, 19]) {
        const harness = setupKyoto({ itinerary: () => null });
        const result = await harness.useCase.executeWithDiagnostics(
          harness.trip.id,
          { text: question(n).text },
        );
        expect(result.response.reply).not.toMatch(/\d{2}:\d{2}|\d+ min\b/);
        expect(result.response.itineraryUpdated).toBe(false);
      }
    });

    it("Q13 proposes adding Sanjusangen-do and never resolves to the museum from the thread", async () => {
      const { result, itinerariesRepository } = await ask(question(13));

      expect(result.response.intent).toBe("modify_itinerary");
      expect(result.response.itineraryUpdated).toBe(false);
      expect(result.response.reply).toContain("«Sanjusangen-do»");
      expect(result.response.reply).not.toMatch(
        /añadir «Kyoto National Museum»/,
      );
      expect(result.trace.proposalPending).toBe(true);
      expect(itinerariesRepository.saveRevision).not.toHaveBeenCalled();
    });

    it("Q13 is applied only after the traveler confirms the pending proposal", async () => {
      const harness = setupKyoto();
      await harness.useCase.execute(harness.trip.id, {
        text: question(13).text,
      });
      const applied = await harness.useCase.executeWithDiagnostics(
        harness.trip.id,
        { text: "Sí, aplícalo" },
      );

      expect(applied.response.itineraryUpdated).toBe(true);
      expect(applied.trace.route).toBe("apply_confirmation");
      expect(applied.trace.proposalPending).toBe(false);
      expect(harness.itinerariesRepository.saveRevision).toHaveBeenCalledOnce();
      const saved = savedStopNames(harness.itinerariesRepository);
      expect(saved).toEqual([
        "Kyoto National Museum",
        "Kiyomizu-dera",
        "Nishiki Market Restaurant",
        "Sanjusangen-do",
      ]);
    });

    it("Q16 proposes indoor replacements without updating the itinerary in the same turn", async () => {
      const harness = setupKyoto({ itinerary: kyotoRainItinerary });
      const result = await harness.useCase.executeWithDiagnostics(
        harness.trip.id,
        { text: question(16).text },
      );

      const tools = toolsOf(result.trace);
      expect(tools).toContain("search_alternatives");
      expect(tools).toContain("propose_itinerary_changes");
      expect(tools).not.toContain(applyTool);
      expect(result.response.itineraryUpdated).toBe(false);
      expect(result.trace.itineraryUpdated).toBe(false);
      expect(result.trace.proposalPending).toBe(true);
      expect(result.response.reply).toContain("todavía NO aplicada");
      expect(result.response.reply).toContain("Maruyama Park");
      expect(harness.itinerariesRepository.saveRevision).not.toHaveBeenCalled();
    });

    it("Q16 with the demo itinerary lists alternatives and may propose indoor swaps", async () => {
      const { result } = await ask(question(16));

      expect(toolsOf(result.trace)).toContain("search_alternatives");
      expect(result.response.reply).toMatch(
        /Alternativas cercanas|todavía NO aplicada/,
      );
      expect(result.response.reply).toMatch(
        /horarios de apertura|realmente interior|categoría/,
      );
      // Temples count as outdoor for rain heuristics, so a propose/confirm
      // swap is allowed; never auto-apply.
      expect(result.response.itineraryUpdated).toBe(false);
    });

    it("Q17 never applies only the removal of the museum", async () => {
      const { result, itinerariesRepository } = await ask(question(17));

      expect(result.response.itineraryUpdated).toBe(false);
      expect(itinerariesRepository.saveRevision).not.toHaveBeenCalled();
      expect(toolsOf(result.trace)).not.toContain(applyTool);
      expect(toolsOf(result.trace)).toContain("search_places");
      expect(toolsOf(result.trace)).toContain("propose_itinerary_changes");
      expect(result.trace.proposalPending).toBe(true);
      expect(result.response.reply).toMatch(/todavía NO aplicada/);
    });

    it("Q6/Q9/Q10 stay trip questions with useful grounded replies", async () => {
      const q6 = await ask(question(6));
      expect(q6.result.response.intent).toBe("general_travel_question");
      expect(q6.result.response.reply).toContain("Nijo Castle");
      expect(toolsOf(q6.result.trace)).toContain("search_places");

      const q9 = await ask(question(9));
      expect(q9.result.response.intent).toBe("general_travel_question");
      expect(q9.result.response.reply).toMatch(
        /Nijo Castle|Kodai-ji|Sanjusangen-do|Manga Museum|Mercado Cubierto/,
      );
      expect(toolsOf(q9.result.trace)).toContain("search_places");

      const q10 = await ask(question(10));
      expect(q10.result.response.intent).toBe("general_travel_question");
      expect(toolsOf(q10.result.trace)).not.toContain("search_places");
      expect(q10.result.response.reply).toContain("Kiyomizu-dera");
      expect(q10.result.response.reply).toMatch(/\d+ min/);
    });

    it("Q17 (explicit instruction): the replacement is atomic and keeps three stops", async () => {
      const harness = setupKyoto();
      const response = await harness.useCase.execute(harness.trip.id, {
        text: "Elimina Kyoto National Museum y sustituye por Nijo Castle",
      });

      expect(response.itineraryUpdated).toBe(true);
      expect(harness.itinerariesRepository.saveRevision).toHaveBeenCalledOnce();
      expect(savedStopNames(harness.itinerariesRepository)).toEqual([
        "Nijo Castle",
        "Kiyomizu-dera",
        "Nishiki Market Restaurant",
      ]);
    });

    it("Q17 (explicit instruction): a missing replacement removes nothing", async () => {
      const harness = setupKyoto();
      const response = await harness.useCase.execute(harness.trip.id, {
        text: "Elimina Kyoto National Museum y sustituye por Lugar Inexistente Zzz",
      });

      expect(response.itineraryUpdated).toBe(false);
      expect(harness.itinerariesRepository.saveRevision).not.toHaveBeenCalled();
    });

    it("Q18 does not regenerate from the chat (generate/replan stays a button, ADR-0014)", async () => {
      const { result, itinerariesRepository } = await ask(question(18));

      expect(result.trace.route).toBe("plan_redirect");
      expect(result.response.clarification).toBe(true);
      expect(result.response.reply).toMatch(
        /Todavía no lo (?:genero|regenero) solo con el chat|Todavía no lo genero desde el chat/,
      );
      expect(result.response.actions).toContain("generate_itinerary");
      expect(itinerariesRepository.saveRevision).not.toHaveBeenCalled();
    });

    it("Q19 and Q11 state what was not verified instead of claiming opening hours", async () => {
      for (const n of [11, 19]) {
        const { result } = await ask(question(n));
        expect(result.response.reply).toMatch(
          /No verificado: horarios de apertura/,
        );
      }
    });

    it("Q20 auto-runs search_alternatives without writing the itinerary", async () => {
      const { result } = await ask(question(20));
      expect(toolsOf(result.trace)).toContain("search_alternatives");
      expect(result.response.reply).toMatch(/Alternativas cercanas/);
      expect(result.response.itineraryUpdated).toBe(false);
    });
  });

  // Known gaps of product scope (see ADR-0014/0015/0016 and docs/04).
  it.todo(
    "Q15: no public-transport estimate exists in the mock (no transit provider); the reply only gives the stored walking time",
  );
  it.todo(
    "Q17 (literal): remote models may still omit propose_itinerary_changes; heuristics propose a day-1 replace after search",
  );
});

/** Stop names of the first saved revision, day 1. */
function savedStopNames(
  repository: ReturnType<typeof setupKyoto>["itinerariesRepository"],
): string[] {
  const input = vi.mocked(repository.saveRevision).mock.calls[0]?.[0];
  return input?.days[0]?.stops.map((stop) => stop.place.name) ?? [];
}
