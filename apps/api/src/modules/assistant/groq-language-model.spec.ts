import { describe, expect, it, vi } from "vitest";
import {
  GroqLanguageModel,
  groqEndpoint,
  readGroqText,
} from "./groq-language-model.js";
import { LanguageModelRequestError } from "./language-model.js";

const settings = { apiKey: "test-key", model: "openai/gpt-oss-20b" };

describe("readGroqText", () => {
  it("reads the assistant message content", () => {
    expect(
      readGroqText({
        choices: [{ message: { role: "assistant", content: " Hola " } }],
      }),
    ).toBe("Hola");
    expect(readGroqText({ choices: [] })).toBeNull();
  });
});

describe("GroqLanguageModel", () => {
  it("posts to chat completions with a Bearer key that is not logged in the body", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({
        choices: [{ message: { content: "Dos días en Kioto." } }],
      }),
    );
    const model = new GroqLanguageModel(settings, fetchImpl);

    await expect(model.generateReply("Hecho", "Kioto")).resolves.toBe(
      "Dos días en Kioto.",
    );

    expect(fetchImpl).toHaveBeenCalledOnce();
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(String(url)).toBe(groqEndpoint());
    expect(new Headers(init?.headers).get("authorization")).toBe(
      "Bearer test-key",
    );
    expect(JSON.stringify(init?.body)).not.toContain("test-key");
    expect(JSON.parse(String(init?.body))).toMatchObject({
      model: settings.model,
      max_tokens: 1024,
      temperature: 0.2,
    });
  });

  it("requests a strict JSON schema for intent classification", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({
        choices: [
          {
            message: {
              content: JSON.stringify({
                intent: "ask_about_place",
                placeNameHint: "Kiyomizu",
              }),
            },
          },
        ],
      }),
    );
    const model = new GroqLanguageModel(settings, fetchImpl);

    await expect(
      model.classifyIntent({
        text: "¿Qué es Kiyomizu?",
        hasTrip: true,
        placeIdSelected: false,
        placeNames: ["Kiyomizu"],
        recentMessages: [],
      }),
    ).resolves.toEqual({
      intent: "ask_about_place",
      placeNameHint: "Kiyomizu",
    });

    expect(JSON.parse(String(fetchImpl.mock.calls[0]![1]?.body))).toMatchObject(
      {
        response_format: {
          type: "json_schema",
          json_schema: {
            name: "intent_classification",
            strict: true,
          },
        },
      },
    );
  });

  it("maps HTTP 429 to rate-limited", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response("nope", { status: 429 }));
    const model = new GroqLanguageModel(settings, fetchImpl);

    await expect(model.generateReply("Hecho", "Kioto")).rejects.toMatchObject({
      reason: "rate-limited",
    } satisfies Partial<LanguageModelRequestError>);
  });

  it("rejects a response without text", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(Response.json({ choices: [] }));
    const model = new GroqLanguageModel(settings, fetchImpl);

    await expect(model.generateReply("Hecho", "Kioto")).rejects.toMatchObject({
      reason: "malformed",
    });
  });

  it("proposes an itinerary from structured JSON", async () => {
    const placeId = "00000000-0000-4000-8000-000000000001";
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({
        choices: [
          {
            message: {
              content: JSON.stringify({
                planningSummary: "Un día de museos.",
                stops: [
                  {
                    placeId,
                    dayNumber: 1,
                    reason: "Encaja con museos.",
                  },
                ],
              }),
            },
          },
        ],
      }),
    );
    const model = new GroqLanguageModel(settings, fetchImpl);

    await expect(
      model.proposeItinerary({
        destination: "Tokio",
        durationDays: 1,
        pace: "balanced",
        maxStopsPerDay: 4,
        interests: ["museos"],
        freeTextPreferences: "",
        additionalInstructions: "",
        candidates: [
          {
            id: placeId,
            name: "Museo",
            category: "museum",
            latitude: 35.68,
            longitude: 139.69,
          },
        ],
      }),
    ).resolves.toMatchObject({
      planningSummary: "Un día de museos.",
      stops: [{ placeId, dayNumber: 1 }],
    });
  });
});
