import { beforeEach, describe, expect, it, vi } from "vitest";
import { TripNotFoundError } from "../../trips/application/trip-not-found.error.js";
import { ConversationMessageNotFoundError } from "./conversation-message-not-found.error.js";
import { InMemoryConversation } from "./agent-turn.testing.js";
import { MessageFeedbackNotAllowedError } from "./message-feedback-not-allowed.error.js";
import { RecordMessageFeedback } from "./record-message-feedback.js";

const tripId = "6b9f1c0e-1a2b-4c3d-8e9f-0a1b2c3d4e5f";

describe("RecordMessageFeedback", () => {
  const getTrip = { execute: vi.fn() };
  let conversations: InMemoryConversation;
  let useCase: RecordMessageFeedback;

  beforeEach(() => {
    getTrip.execute.mockReset();
    getTrip.execute.mockResolvedValue({ id: tripId });
    conversations = new InMemoryConversation();
    useCase = new RecordMessageFeedback(getTrip as never, conversations);
  });

  it("stores useful / not_useful on an assistant message and allows overwrite", async () => {
    const assistant = await conversations.append({
      tripId,
      role: "assistant",
      content: "Respuesta",
      metadata: { intent: "ask_about_place" },
    });

    const first = await useCase.execute(tripId, assistant.id, "useful");
    expect(first.message.metadata.feedback).toBe("useful");
    expect(first.message.metadata.intent).toBe("ask_about_place");

    const second = await useCase.execute(tripId, assistant.id, "not_useful");
    expect(second.message.metadata.feedback).toBe("not_useful");
  });

  it("rejects feedback on user messages", async () => {
    const user = await conversations.append({
      tripId,
      role: "user",
      content: "Hola",
    });

    await expect(
      useCase.execute(tripId, user.id, "useful"),
    ).rejects.toBeInstanceOf(MessageFeedbackNotAllowedError);
  });

  it("rejects unknown messages and missing trips", async () => {
    await expect(
      useCase.execute(tripId, "0d7f5f0e-7a52-4d6e-9d84-5f2b9a3c1e11", "useful"),
    ).rejects.toBeInstanceOf(ConversationMessageNotFoundError);

    getTrip.execute.mockRejectedValue(new TripNotFoundError(tripId));
    await expect(
      useCase.execute(tripId, "0d7f5f0e-7a52-4d6e-9d84-5f2b9a3c1e11", "useful"),
    ).rejects.toBeInstanceOf(TripNotFoundError);
  });
});
