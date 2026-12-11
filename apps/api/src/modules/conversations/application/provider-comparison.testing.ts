import type {
  AssistantIntent,
  IntentClassification,
} from "@intellitravel/contracts";
import { vi } from "vitest";
import { planMockToolStep } from "../../assistant/mock-tool-planner.js";
import { classifyIntentByRules } from "../../assistant/intent-rules.js";
import {
  MockLanguageModel,
  type AgentStep,
  type LanguageModel,
} from "../../assistant/language-model.js";
import {
  questionPreludes,
  regressionQuestions,
  setupKyoto,
  type RegressionQuestion,
} from "./agent-regression.testing.js";

/**
 * Provider-comparison harness (offline). It replays the same fixture and the
 * same questions with different `LanguageModel`s and reports where the
 * *business outcome* diverges (intent, route, tool sequence, writes). The
 * orchestrator, tools and fixtures are never touched: only the model changes.
 *
 * To compare a real adapter offline, keep its code and replace only the
 * transport: `GroqLanguageModel` / `GeminiLanguageModel` take `fetchImpl`, so
 * pass `createOfflineGroqFetch(...)` (or any `vi.fn<typeof fetch>()` that
 * returns recorded provider JSON) and call `runQuestions(model)`. See
 * docs/04, «Harness de comparación de proveedores».
 */

export interface TurnSummary {
  n: number;
  intent: AssistantIntent;
  route: string;
  tools: string[];
  toolStatuses: string[];
  clarification: boolean;
  itineraryUpdated: boolean;
  proposalPending: boolean;
  provider: string;
  modelUsed: boolean;
  modelFailureReason: string | null;
  replyChars: number;
}

/** Fresh Kyoto fixture per question (so questions do not influence each other). */
export async function runQuestions(
  createModel: () => LanguageModel,
  questions: readonly RegressionQuestion[] = regressionQuestions,
): Promise<TurnSummary[]> {
  const summaries: TurnSummary[] = [];
  for (const question of questions) {
    const harness = setupKyoto({ model: createModel() });
    const prelude = questionPreludes[question.n];
    if (prelude !== undefined) {
      await harness.useCase.execute(harness.trip.id, { text: prelude });
    }
    const { response, trace, modelFailureReason } =
      await harness.useCase.executeWithDiagnostics(harness.trip.id, {
        text: question.text,
      });
    summaries.push({
      n: question.n,
      intent: response.intent,
      route: trace.route,
      tools: trace.toolCalls.map((call) => call.tool),
      toolStatuses: trace.toolCalls.map((call) => call.status),
      clarification: response.clarification,
      itineraryUpdated: response.itineraryUpdated,
      proposalPending: trace.proposalPending,
      provider: response.provider,
      modelUsed: response.modelUsed,
      modelFailureReason: modelFailureReason ?? null,
      replyChars: response.reply.length,
    });
  }
  return summaries;
}

/**
 * Differences in business outcome between two runs. `provider`, `modelUsed`
 * and the reply text are expected to differ and are not compared.
 */
export function businessDiff(
  left: readonly TurnSummary[],
  right: readonly TurnSummary[],
): string[] {
  const differences: string[] = [];
  for (const a of left) {
    const b = right.find((entry) => entry.n === a.n);
    if (b === undefined) {
      differences.push(`Q${a.n}: missing in the second run`);
      continue;
    }
    const fields = [
      "intent",
      "route",
      "clarification",
      "itineraryUpdated",
      "proposalPending",
    ] as const;
    for (const field of fields) {
      if (a[field] !== b[field]) {
        differences.push(
          `Q${a.n}: ${field} ${String(a[field])} != ${String(b[field])}`,
        );
      }
    }
    if (a.tools.join(",") !== b.tools.join(",")) {
      differences.push(
        `Q${a.n}: tools [${a.tools.join(",")}] != [${b.tools.join(",")}]`,
      );
    }
    if (a.toolStatuses.join(",") !== b.toolStatuses.join(",")) {
      differences.push(
        `Q${a.n}: tool statuses [${a.toolStatuses.join(",")}] != [${b.toolStatuses.join(",")}]`,
      );
    }
  }
  return differences;
}

export interface RemoteLikeOptions {
  /** Provider label reported by the model. */
  provider?: "gemini" | "groq";
  /** Overrides the tool-selection step (default: the mock planner heuristics). */
  plan?: LanguageModel["planToolStep"];
  /** Overrides the classification (default: the deterministic rules). */
  classify?: (text: string) => IntentClassification;
}

/**
 * A fake «remote» model: it reports a remote provider and rewrites replies
 * (so `modelUsed` is true), but takes the same decisions as the mock unless
 * told otherwise. Use it to prove that business logic does not depend on the
 * provider, or inject divergent decisions to see how the orchestrator copes.
 */
export function createRemoteLikeModel(
  options: RemoteLikeOptions = {},
): LanguageModel {
  const mock = new MockLanguageModel();
  const provider = options.provider ?? "groq";
  return {
    provider,
    generateReply: async (facts, travelerText, recent) =>
      `Resumen del asistente: ${await mock.generateReply(facts, travelerText, recent)}`,
    classifyIntent: (input) =>
      Promise.resolve(
        options.classify
          ? options.classify(input.text)
          : classifyIntentByRules({
              ...input,
              recentMessages: input.recentMessages ?? [],
            }),
      ),
    explainPlace: async (input) =>
      `Según los datos disponibles: ${await mock.explainPlace(input)}`,
    proposeItinerary: (input) => mock.proposeItinerary(input),
    planToolStep: options.plan
      ? options.plan
      : (input) => Promise.resolve(planMockToolStep(input)),
  };
}

export interface OfflineGroqScript {
  /** Decides the classification from the traveler message (default: rules). */
  classify?: (text: string) => IntentClassification;
  /** Tool steps in order; after the last one the model answers `final`. */
  steps?: readonly AgentStep[];
  /** Text of the final reply (receives the facts block of the prompt). */
  reply?: (prompt: string) => string;
}

/**
 * `fetch` replacement that answers Groq chat-completions requests from a
 * script, with no network. It recognizes the request by its strict JSON schema
 * name (`intent_classification`, `agent_step`), exactly as the adapter sends
 * it, and returns provider-shaped JSON, so `GroqLanguageModel` itself runs.
 */
export function createOfflineGroqFetch(script: OfflineGroqScript = {}) {
  const queue = [...(script.steps ?? [])];
  return vi.fn<typeof fetch>(async (_url, init) => {
    const body = JSON.parse(String(init?.body)) as {
      messages?: Array<{ content?: unknown }>;
      response_format?: { json_schema?: { name?: string } };
    };
    const prompt = String(body.messages?.[0]?.content ?? "");
    const schemaName = body.response_format?.json_schema?.name;

    if (schemaName === "intent_classification") {
      const text = travelerMessageOf(prompt);
      const classification = script.classify
        ? script.classify(text)
        : classifyIntentByRules({
            text,
            hasTrip: true,
            placeIdSelected: false,
            placeNames: knownPlaceNamesOf(prompt),
            recentMessages: [],
          });
      return completion(JSON.stringify(classification));
    }
    if (schemaName === "agent_step") {
      const step = queue.shift() ?? ({ kind: "final" } as const);
      return completion(
        JSON.stringify(
          step.kind === "final"
            ? { action: "final", tool: null, argumentsJson: null }
            : {
                action: "tool",
                tool: step.tool,
                argumentsJson: JSON.stringify(step.arguments),
              },
        ),
      );
    }
    return completion(
      script.reply
        ? script.reply(prompt)
        : `Respuesta del modelo: ${hechosOf(prompt).slice(0, 400)}`,
    );
  });
}

function completion(content: string): Response {
  return Response.json({
    choices: [{ message: { role: "assistant", content } }],
  });
}

/** `Mensaje del viajero: "…"` line of the classifier prompt. */
function travelerMessageOf(prompt: string): string {
  return jsonLineOf(prompt, "Mensaje del viajero: ", "");
}

function knownPlaceNamesOf(prompt: string): string[] {
  const value: unknown = jsonLineOf(prompt, "Lugares conocidos: ", []);
  return Array.isArray(value)
    ? value.filter((name): name is string => typeof name === "string")
    : [];
}

/** Facts block of a reply prompt (`Hechos permitidos`) or place prompt (`Hechos del lugar`). */
function hechosOf(prompt: string): string {
  const placeFacts = jsonLineOf(prompt, "Hechos del lugar: ", "");
  if (placeFacts !== "") {
    return placeFacts;
  }
  const line = prompt
    .split("\n")
    .find((entry) => entry.startsWith("Hechos permitidos: "));
  return line ? line.slice("Hechos permitidos: ".length) : "";
}

function jsonLineOf<T>(prompt: string, prefix: string, fallback: T): T {
  const line = prompt.split("\n").find((entry) => entry.startsWith(prefix));
  if (line === undefined) {
    return fallback;
  }
  try {
    return JSON.parse(line.slice(prefix.length)) as T;
  } catch {
    return fallback;
  }
}
