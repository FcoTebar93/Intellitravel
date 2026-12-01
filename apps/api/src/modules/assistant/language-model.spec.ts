import { describe, expect, it, vi } from "vitest";
import {
  GeminiLanguageModel,
  GeminiRequestError,
  geminiEndpoint,
} from "./language-model.js";

const settings = { apiKey: "secret", model: "gemini-3.5-flash" };

describe("GeminiLanguageModel", () => {
  it("posts to the official generateContent endpoint and returns the text", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          candidates: [
            { content: { parts: [{ text: "Dos días en Kioto." }] } },
          ],
        }),
        { status: 200 },
      ),
    );
    const model = new GeminiLanguageModel(settings, fetchImpl);

    await expect(model.generateReply("Hecho", "Kioto")).resolves.toBe(
      "Dos días en Kioto.",
    );

    const call = fetchImpl.mock.calls[0];
    expect(call?.[0]).toBe(geminiEndpoint(settings.model));
    const init = call?.[1];
    expect(init?.headers).toMatchObject({ "x-goog-api-key": "secret" });
    expect(JSON.stringify(init?.body)).not.toContain("secret");
  });

  it("maps a rate limit without exposing the response body", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response("nope", { status: 429 }));
    const model = new GeminiLanguageModel(settings, fetchImpl);

    await expect(model.generateReply("Hecho", "Kioto")).rejects.toMatchObject({
      reason: "rate-limited",
    } satisfies Partial<GeminiRequestError>);
  });

  it("rejects a response without text", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        new Response(JSON.stringify({ candidates: [] }), { status: 200 }),
      );
    const model = new GeminiLanguageModel(settings, fetchImpl);

    await expect(model.generateReply("Hecho", "Kioto")).rejects.toMatchObject({
      reason: "malformed",
    });
  });
});
