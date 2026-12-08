import { describe, expect, it } from "vitest";
import {
  assistantIntentSchema,
  conversationMessageSchema,
  intentClassificationSchema,
  postMessageFeedbackRequestSchema,
  postTripMessageRequestSchema,
  postTripMessageResponseSchema,
  tripFeedbackSummarySchema,
} from "./conversation.js";

const tripId = "6b9f1c0e-1a2b-4c3d-8e9f-0a1b2c3d4e5f";

function message(role: "user" | "assistant", id: string) {
  return {
    id,
    tripId,
    role,
    content: "Hola",
    metadata: {},
    createdAt: "2026-01-01T00:00:00.000Z",
  };
}

describe("postTripMessageRequestSchema", () => {
  it("trims text and accepts an optional placeId", () => {
    expect(
      postTripMessageRequestSchema.parse({ text: "  ¿Qué es esto?  " }),
    ).toEqual({ text: "¿Qué es esto?" });
    expect(
      postTripMessageRequestSchema.safeParse({ text: "x", placeId: "no" })
        .success,
    ).toBe(false);
  });

  it("rejects empty and oversized text", () => {
    expect(postTripMessageRequestSchema.safeParse({ text: "  " }).success).toBe(
      false,
    );
    expect(
      postTripMessageRequestSchema.safeParse({ text: "a".repeat(2001) })
        .success,
    ).toBe(false);
  });
});

describe("conversationMessageSchema", () => {
  it("drops unknown metadata keys", () => {
    const parsed = conversationMessageSchema.parse({
      ...message("assistant", "0d7f5f0e-7a52-4d6e-9d84-5f2b9a3c1e11"),
      metadata: { intent: "unknown", apiKey: "secret" },
    });

    expect(parsed.metadata).toEqual({ intent: "unknown" });
  });

  it("rejects content over 4000 characters", () => {
    expect(
      conversationMessageSchema.safeParse({
        ...message("user", "0d7f5f0e-7a52-4d6e-9d84-5f2b9a3c1e11"),
        content: "a".repeat(4001),
      }).success,
    ).toBe(false);
  });
});

describe("postTripMessageResponseSchema", () => {
  it("accepts a full response and caps sources at 8", () => {
    const base = {
      reply: "Respuesta",
      intent: "ask_about_place",
      sources: [{ label: "OpenStreetMap", url: "https://example.org/x" }],
      message: message("assistant", "0d7f5f0e-7a52-4d6e-9d84-5f2b9a3c1e11"),
      userMessage: message("user", "1d7f5f0e-7a52-4d6e-9d84-5f2b9a3c1e11"),
      provider: "mock",
      modelUsed: false,
      clarification: false,
      itineraryUpdated: false,
      proposalPending: false,
      actions: [],
    };

    expect(postTripMessageResponseSchema.safeParse(base).success).toBe(true);
    expect(
      postTripMessageResponseSchema.safeParse({
        ...base,
        proposalPending: true,
        actions: ["apply_proposal", "dismiss_proposal"],
      }).success,
    ).toBe(true);
    expect(
      postTripMessageResponseSchema.safeParse({
        ...base,
        sources: Array.from({ length: 9 }, () => ({ label: "x", url: null })),
      }).success,
    ).toBe(false);
  });
});

describe("message feedback schemas", () => {
  it("accepts useful / not_useful ratings", () => {
    expect(
      postMessageFeedbackRequestSchema.parse({ rating: "useful" }),
    ).toEqual({ rating: "useful" });
    expect(
      postMessageFeedbackRequestSchema.safeParse({ rating: "meh" }).success,
    ).toBe(false);
    expect(
      tripFeedbackSummarySchema.parse({
        useful: 2,
        notUseful: 1,
        rated: 3,
      }),
    ).toEqual({ useful: 2, notUseful: 1, rated: 3 });
  });

  it("keeps feedback in message metadata", () => {
    const parsed = conversationMessageSchema.parse({
      ...message("assistant", "0d7f5f0e-7a52-4d6e-9d84-5f2b9a3c1e11"),
      metadata: { intent: "ask_about_place", feedback: "not_useful" },
    });
    expect(parsed.metadata.feedback).toBe("not_useful");
  });
});

describe("intent schemas", () => {
  it("validates classification output strictly", () => {
    expect(
      intentClassificationSchema.safeParse({
        intent: "ask_about_place",
        placeNameHint: null,
      }).success,
    ).toBe(true);
    expect(
      intentClassificationSchema.safeParse({
        intent: "delete_everything",
        placeNameHint: null,
      }).success,
    ).toBe(false);
    expect(assistantIntentSchema.options).toHaveLength(5);
  });
});
