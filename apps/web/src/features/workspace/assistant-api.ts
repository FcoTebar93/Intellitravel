import {
  apiErrorBodySchema,
  assistantTurnResponseSchema,
  type AssistantTurnRequest,
  type AssistantTurnResponse,
} from "@intellitravel/contracts";
import { TripApiError } from "../trips/trip-api.js";

const apiBase = import.meta.env.VITE_API_BASE_URL;

export function askAssistant(
  input: AssistantTurnRequest,
  init: { signal?: AbortSignal } = {},
): Promise<AssistantTurnResponse> {
  return requestAssistant("/assistant/messages", input, init.signal);
}

async function requestAssistant(
  path: string,
  input: AssistantTurnRequest,
  signal?: AbortSignal,
): Promise<AssistantTurnResponse> {
  if (apiBase.length === 0) {
    throw new Error("Missing API base URL");
  }

  const response = await fetch(`${apiBase}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
    signal,
  });
  const json: unknown = await response.json();
  if (!response.ok) {
    throw new TripApiError(apiErrorBodySchema.parse(json));
  }

  return assistantTurnResponseSchema.parse(json);
}
