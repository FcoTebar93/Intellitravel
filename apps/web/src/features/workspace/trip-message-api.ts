import {
  apiErrorBodySchema,
  listTripMessagesResponseSchema,
  postMessageFeedbackResponseSchema,
  postTripMessageResponseSchema,
  type ListTripMessagesResponse,
  type MessageFeedbackRating,
  type PostMessageFeedbackResponse,
  type PostTripMessageRequest,
  type PostTripMessageResponse,
} from "@intellitravel/contracts";
import { TripApiError } from "../trips/trip-api.js";

const apiBase = import.meta.env.VITE_API_BASE_URL;

export function listTripMessages(
  tripId: string,
  init: { signal?: AbortSignal } = {},
): Promise<ListTripMessagesResponse> {
  if (apiBase.length === 0) {
    return Promise.reject(new Error("Missing API base URL"));
  }

  return fetch(`${apiBase}/trips/${tripId}/messages`, {
    method: "GET",
    signal: init.signal,
  }).then(async (response) => {
    const json: unknown = await response.json();
    if (!response.ok) {
      throw new TripApiError(apiErrorBodySchema.parse(json));
    }
    return listTripMessagesResponseSchema.parse(json);
  });
}

export function postTripMessage(
  tripId: string,
  body: PostTripMessageRequest,
  init: { signal?: AbortSignal } = {},
): Promise<PostTripMessageResponse> {
  if (apiBase.length === 0) {
    return Promise.reject(new Error("Missing API base URL"));
  }

  return fetch(`${apiBase}/trips/${tripId}/messages`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: init.signal,
  }).then(async (response) => {
    const json: unknown = await response.json();
    if (!response.ok) {
      throw new TripApiError(apiErrorBodySchema.parse(json));
    }
    return postTripMessageResponseSchema.parse(json);
  });
}

export function postMessageFeedback(
  tripId: string,
  messageId: string,
  rating: MessageFeedbackRating,
  init: { signal?: AbortSignal } = {},
): Promise<PostMessageFeedbackResponse> {
  if (apiBase.length === 0) {
    return Promise.reject(new Error("Missing API base URL"));
  }

  return fetch(`${apiBase}/trips/${tripId}/messages/${messageId}/feedback`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ rating }),
    signal: init.signal,
  }).then(async (response) => {
    const json: unknown = await response.json();
    if (!response.ok) {
      throw new TripApiError(apiErrorBodySchema.parse(json));
    }
    return postMessageFeedbackResponseSchema.parse(json);
  });
}
