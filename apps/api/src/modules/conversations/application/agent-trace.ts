import { createHash } from "node:crypto";
import type {
  AgentTrace,
  AgentTraceRoute,
  AgentTraceToolCall,
  AssistantIntent,
  AssistantSource,
  IntentResolution,
} from "@intellitravel/contracts";
import { sanitizeFactText } from "../../assistant/place-facts.js";
import type {
  ModelFailureReason,
  ToolLoopCall,
} from "./agent-tools/run-tool-loop.js";

/**
 * Turn diagnostics (docs/04, «Trazas del agente»). Pure functions that turn
 * what the orchestrator did into the bounded, secret-free `AgentTrace`
 * persisted in the assistant message metadata. The traveler's text is never
 * copied (the user message already holds it): only its length and a short
 * hash. Tool arguments are model-chosen and untrusted, so they are
 * sanitized before they are stored.
 */

const maxToolCallsTraced = 8;
const maxArgumentsLength = 300;
const maxDigestLength = 120;
const maxStringArgumentLength = 64;
const maxArrayItems = 8;
const maxDepth = 3;
const maxObjectKeys = 12;
const maxToolNameLength = 64;
const redacted = "[redacted]";
/** Argument names that could carry credentials. */
const sensitiveKey =
  /key|token|secret|password|passwd|authorization|cookie|credential/i;
/** Argument names that could carry a precise location. */
const coordinateKey = /^(lat|lon|lng|latitude|longitude|coordinates?)$/i;

export interface TurnTraceInput {
  route: AgentTraceRoute;
  messageText: string;
  classifiedIntent: AssistantIntent;
  publicIntent: AssistantIntent;
  ruledIntent?: AssistantIntent;
  modelIntent?: AssistantIntent;
  intentResolution?: IntentResolution;
  placeSelected: boolean;
  hasPlaceHint: boolean;
  contextFields: readonly string[];
  toolCalls: readonly ToolLoopCall[];
  provider: AgentTrace["provider"];
  modelUsed: boolean;
  modelFailureReason?: ModelFailureReason | undefined;
  clarification: boolean;
  itineraryUpdated: boolean;
  proposalPending: boolean;
  reply: string;
  sources: readonly AssistantSource[];
}

export function buildAgentTrace(input: TurnTraceInput): AgentTrace {
  return {
    version: 1,
    route: input.route,
    messageChars: Math.min(input.messageText.length, 2000),
    messageDigest: shortHash(input.messageText),
    classifiedIntent: input.classifiedIntent,
    publicIntent: input.publicIntent,
    ...(input.ruledIntent !== undefined
      ? { ruledIntent: input.ruledIntent }
      : {}),
    ...(input.modelIntent !== undefined
      ? { modelIntent: input.modelIntent }
      : {}),
    ...(input.intentResolution !== undefined
      ? { intentResolution: input.intentResolution }
      : {}),
    placeSelected: input.placeSelected,
    hasPlaceHint: input.hasPlaceHint,
    contextFields: input.contextFields
      .slice(0, 8)
      .map((field) => field.slice(0, 24)),
    toolCalls: input.toolCalls
      .slice(0, maxToolCallsTraced)
      .map(toTraceToolCall),
    provider: input.provider,
    modelUsed: input.modelUsed,
    ...(input.modelFailureReason
      ? { modelFailureReason: input.modelFailureReason }
      : {}),
    clarification: input.clarification,
    itineraryUpdated: input.itineraryUpdated,
    proposalPending: input.proposalPending,
    replyChars: Math.min(input.reply.length, 4000),
    sourcesCount: Math.min(input.sources.length, 8),
  };
}

export function toTraceToolCall(call: ToolLoopCall): AgentTraceToolCall {
  const { result } = call;
  const status = result.ok ? (result.empty ? "empty" : "ok") : result.error;
  return {
    tool: sanitizeFactText(call.tool, maxToolNameLength) || "unknown",
    arguments: digestToolArguments(call.arguments),
    status,
    resultDigest: sanitizeFactText(result.summary, maxDigestLength),
  };
}

/**
 * Compact JSON of tool arguments with credentials and coordinates redacted,
 * URLs masked and every value bounded. Returns `{}` for unusable input.
 */
export function digestToolArguments(value: unknown): string {
  if (value === undefined) {
    return "{}";
  }
  let json: string | undefined;
  try {
    json = JSON.stringify(sanitizeArgument(value, 0));
  } catch {
    json = undefined;
  }
  return (json ?? "{}").slice(0, maxArgumentsLength);
}

function sanitizeArgument(value: unknown, depth: number): unknown {
  if (value === null || typeof value === "boolean") {
    return value;
  }
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === "string") {
    return /^[a-z][a-z0-9+.-]*:\/\//i.test(value.trim())
      ? "[url]"
      : sanitizeFactText(value, maxStringArgumentLength);
  }
  if (depth >= maxDepth) {
    return "[truncated]";
  }
  if (Array.isArray(value)) {
    return value
      .slice(0, maxArrayItems)
      .map((item: unknown) => sanitizeArgument(item, depth + 1));
  }
  if (typeof value === "object") {
    const entries = Object.entries(value).slice(0, maxObjectKeys);
    return Object.fromEntries(
      entries.map(([key, item]) => [
        key.slice(0, 32),
        sensitiveKey.test(key) || coordinateKey.test(key)
          ? redacted
          : sanitizeArgument(item, depth + 1),
      ]),
    );
  }
  return null;
}

function shortHash(text: string): string {
  return createHash("sha256").update(text).digest("hex").slice(0, 12);
}
