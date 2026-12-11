import type {
  IntentClassification,
  ItineraryProposal,
} from "@intellitravel/contracts";
import {
  classifyPromptFor,
  explainPlacePromptFor,
  groundedExplanation,
  LanguageModelRequestError,
  parseAgentStep,
  parseIntentClassification,
  parseItineraryProposal,
  planToolPromptFor,
  proposalPromptFor,
  replyPromptFor,
  type AgentStep,
  type ClassifyIntentInput,
  type ConversationTurn,
  type ExplainPlaceInput,
  type LanguageModel,
  type PlanToolStepInput,
  type ProposeItineraryInput,
} from "./language-model.js";

const chatCompletionsUrl = "https://api.groq.com/openai/v1/chat/completions";

/** JSON Schema (strict) for itinerary proposals. */
export const groqProposalSchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    planningSummary: { type: "string" },
    stops: {
      type: "array",
      minItems: 1,
      maxItems: 56,
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          placeId: { type: "string" },
          dayNumber: { type: "integer", minimum: 1, maximum: 7 },
          reason: { type: "string" },
        },
        required: ["placeId", "dayNumber", "reason"],
      },
    },
  },
  required: ["planningSummary", "stops"],
} as const;

/** JSON Schema (strict) for intent classification. */
export const groqClassifySchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    intent: {
      type: "string",
      enum: [
        "ask_about_place",
        "plan_trip",
        "modify_itinerary",
        "general_travel_question",
        "unknown",
      ],
    },
    placeNameHint: { type: ["string", "null"] },
  },
  required: ["intent", "placeNameHint"],
} as const;

/** JSON Schema (strict) for tool selection; arguments travel as a JSON string. */
export const groqAgentStepSchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    action: { type: "string", enum: ["tool", "final"] },
    tool: { type: ["string", "null"] },
    argumentsJson: { type: ["string", "null"] },
  },
  required: ["action", "tool", "argumentsJson"],
} as const;

/**
 * Groq OpenAI-compatible chat completions. Free-plan models support strict
 * JSON Schema. The API key is a Bearer header and is never logged.
 */
export class GroqLanguageModel implements LanguageModel {
  readonly provider = "groq" as const;

  constructor(
    private readonly settings: { apiKey: string; model: string },
    private readonly fetchImpl: typeof fetch,
  ) {}

  async generateReply(
    facts: string,
    travelerText: string,
    recentMessages: readonly ConversationTurn[] = [],
  ): Promise<string> {
    const body = await this.chat(
      {
        messages: [
          {
            role: "user",
            content: replyPromptFor(facts, travelerText, recentMessages),
          },
        ],
        max_tokens: 1024,
      },
      45_000,
    );

    const text = readGroqText(body);
    if (!text) {
      throw new LanguageModelRequestError("malformed");
    }

    return text;
  }

  async classifyIntent(
    input: ClassifyIntentInput,
  ): Promise<IntentClassification> {
    const body = await this.chat(
      {
        messages: [{ role: "user", content: classifyPromptFor(input) }],
        max_tokens: 256,
        response_format: {
          type: "json_schema",
          json_schema: {
            name: "intent_classification",
            strict: true,
            schema: groqClassifySchema,
          },
        },
      },
      20_000,
    );

    const text = readGroqText(body);
    if (!text) {
      throw new LanguageModelRequestError("malformed");
    }

    return parseIntentClassification(text);
  }

  async explainPlace(input: ExplainPlaceInput): Promise<string> {
    const body = await this.chat(
      {
        messages: [{ role: "user", content: explainPlacePromptFor(input) }],
        max_tokens: 1024,
      },
      45_000,
    );

    const text = readGroqText(body);
    if (!text) {
      throw new LanguageModelRequestError("malformed");
    }

    return groundedExplanation(text, input.placeFacts, input.question);
  }

  async planToolStep(input: PlanToolStepInput): Promise<AgentStep> {
    const body = await this.chat(
      {
        messages: [{ role: "user", content: planToolPromptFor(input) }],
        max_tokens: 256,
        response_format: {
          type: "json_schema",
          json_schema: {
            name: "agent_step",
            strict: true,
            schema: groqAgentStepSchema,
          },
        },
      },
      20_000,
    );

    const text = readGroqText(body);
    if (!text) {
      throw new LanguageModelRequestError("malformed");
    }

    return parseAgentStep(text);
  }

  async proposeItinerary(
    input: ProposeItineraryInput,
  ): Promise<ItineraryProposal> {
    const body = await this.chat(
      {
        messages: [{ role: "user", content: proposalPromptFor(input) }],
        max_tokens: 2048,
        response_format: {
          type: "json_schema",
          json_schema: {
            name: "itinerary_proposal",
            strict: true,
            schema: groqProposalSchema,
          },
        },
      },
      60_000,
    );

    const text = readGroqText(body);
    if (!text) {
      throw new LanguageModelRequestError("malformed");
    }

    return parseItineraryProposal(text);
  }

  private async chat(
    payload: Record<string, unknown>,
    timeoutMs: number,
  ): Promise<unknown> {
    let response: Response;
    try {
      response = await this.fetchImpl(chatCompletionsUrl, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${this.settings.apiKey}`,
        },
        body: JSON.stringify({
          model: this.settings.model,
          temperature: 0.2,
          ...payload,
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      throw new LanguageModelRequestError("unavailable");
    }

    if (response.status === 429) {
      throw new LanguageModelRequestError("rate-limited");
    }
    if (!response.ok) {
      throw new LanguageModelRequestError("unavailable");
    }

    try {
      return await response.json();
    } catch {
      throw new LanguageModelRequestError("malformed");
    }
  }
}

export function groqEndpoint(): string {
  return chatCompletionsUrl;
}

export function readGroqText(body: unknown): string | null {
  if (typeof body !== "object" || body === null) {
    return null;
  }

  const choices = (body as { choices?: unknown }).choices;
  if (!Array.isArray(choices) || choices.length === 0) {
    return null;
  }

  const first = choices[0];
  if (typeof first !== "object" || first === null) {
    return null;
  }

  const message = (first as { message?: unknown }).message;
  if (typeof message !== "object" || message === null) {
    return null;
  }

  const content = (message as { content?: unknown }).content;
  if (typeof content !== "string") {
    return null;
  }

  const trimmed = content.trim();
  return trimmed.length > 0 ? trimmed : null;
}
