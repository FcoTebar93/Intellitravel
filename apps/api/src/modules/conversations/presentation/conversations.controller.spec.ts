import { HttpStatus } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import {
  apiErrorBodySchema,
  postMessageFeedbackResponseSchema,
  postTripMessageResponseSchema,
  type PostTripMessageResponse,
} from "@intellitravel/contracts";
import type { Server } from "node:http";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiExceptionFilter } from "../../../infrastructure/http/api-exception.filter.js";
import { PlaceNotFoundError } from "../../places/application/place-not-found.error.js";
import { TripNotFoundError } from "../../trips/application/trip-not-found.error.js";
import { ConversationMessageNotFoundError } from "../application/conversation-message-not-found.error.js";
import { HandleTripMessage } from "../application/handle-trip-message.js";
import { ListTripMessages } from "../application/list-trip-messages.js";
import { MessageFeedbackNotAllowedError } from "../application/message-feedback-not-allowed.error.js";
import { RecordMessageFeedback } from "../application/record-message-feedback.js";
import { ConversationsController } from "./conversations.controller.js";

const tripId = "6b9f1c0e-1a2b-4c3d-8e9f-0a1b2c3d4e5f";
const placeId = "0d7f5f0e-7a52-4d6e-9d84-5f2b9a3c1e11";
const assistantMessageId = "1d7f5f0e-7a52-4d6e-9d84-5f2b9a3c1e11";

function message(role: "user" | "assistant", id: string) {
  return {
    id,
    tripId,
    role,
    content: "texto",
    metadata: {},
    createdAt: "2026-01-01T00:00:00.000Z",
  };
}

const response: PostTripMessageResponse = {
  reply: "Respuesta",
  intent: "unknown",
  sources: [],
  message: message("assistant", assistantMessageId),
  userMessage: message("user", "2d7f5f0e-7a52-4d6e-9d84-5f2b9a3c1e11"),
  provider: "mock",
  modelUsed: false,
  clarification: true,
  itineraryUpdated: false,
  proposalPending: false,
  actions: [],
};

describe("POST /api/v1/trips/:tripId/messages", () => {
  const handle = { execute: vi.fn<HandleTripMessage["execute"]>() };
  const list = { execute: vi.fn<ListTripMessages["execute"]>() };
  const feedback = { execute: vi.fn<RecordMessageFeedback["execute"]>() };

  beforeEach(() => {
    handle.execute.mockReset();
    list.execute.mockReset();
    feedback.execute.mockReset();
  });

  async function send(
    run: (server: Server) => Promise<request.Response>,
  ): Promise<request.Response> {
    const moduleRef = await Test.createTestingModule({
      controllers: [ConversationsController],
      providers: [
        { provide: HandleTripMessage, useValue: handle },
        { provide: ListTripMessages, useValue: list },
        { provide: RecordMessageFeedback, useValue: feedback },
      ],
    }).compile();
    const app = moduleRef.createNestApplication();
    app.useGlobalFilters(new ApiExceptionFilter());
    app.setGlobalPrefix("api/v1");
    await app.init();

    try {
      return await run(app.getHttpServer() as Server);
    } finally {
      await app.close();
    }
  }

  it("returns 201 with the assistant reply and passes the parsed body", async () => {
    handle.execute.mockResolvedValue(response);

    const result = await send((server) =>
      request(server)
        .post(`/api/v1/trips/${tripId}/messages`)
        .send({ text: "  hola  ", placeId }),
    );

    expect(result.status).toBe(HttpStatus.CREATED);
    expect(postTripMessageResponseSchema.parse(result.body)).toEqual(response);
    expect(handle.execute).toHaveBeenCalledWith(tripId, {
      text: "hola",
      placeId,
    });
  });

  it.each([
    ["an empty text", { text: "   " }],
    ["a missing text", {}],
    ["an oversized text", { text: "a".repeat(2001) }],
    ["a bad placeId", { text: "hola", placeId: "no-uuid" }],
  ])("returns 400 for %s", async (_label, body) => {
    const result = await send((server) =>
      request(server).post(`/api/v1/trips/${tripId}/messages`).send(body),
    );

    expect(result.status).toBe(HttpStatus.BAD_REQUEST);
    expect(apiErrorBodySchema.parse(result.body).error.code).toBe(
      "VALIDATION_ERROR",
    );
    expect(handle.execute).not.toHaveBeenCalled();
  });

  it("returns 400 for a malformed trip id", async () => {
    const result = await send((server) =>
      request(server)
        .post("/api/v1/trips/nope/messages")
        .send({ text: "hola" }),
    );

    expect(result.status).toBe(HttpStatus.BAD_REQUEST);
    expect(apiErrorBodySchema.parse(result.body).error.details).toEqual([
      expect.objectContaining({ field: "tripId" }),
    ]);
  });

  it.each([
    ["trip", new TripNotFoundError(tripId)],
    ["place", new PlaceNotFoundError(placeId)],
  ])("returns the stable 404 for an unknown %s", async (_label, error) => {
    handle.execute.mockRejectedValue(error);

    const result = await send((server) =>
      request(server)
        .post(`/api/v1/trips/${tripId}/messages`)
        .send({ text: "hola" }),
    );

    expect(result.status).toBe(HttpStatus.NOT_FOUND);
    expect(apiErrorBodySchema.parse(result.body).error.code).toBe("NOT_FOUND");
  });

  it("records message feedback", async () => {
    const rated = {
      ...message("assistant", assistantMessageId),
      metadata: { feedback: "useful" as const },
    };
    feedback.execute.mockResolvedValue({ message: rated });

    const result = await send((server) =>
      request(server)
        .post(`/api/v1/trips/${tripId}/messages/${assistantMessageId}/feedback`)
        .send({ rating: "useful" }),
    );

    expect(result.status).toBe(HttpStatus.OK);
    expect(postMessageFeedbackResponseSchema.parse(result.body)).toEqual({
      message: rated,
    });
    expect(feedback.execute).toHaveBeenCalledWith(
      tripId,
      assistantMessageId,
      "useful",
    );
  });

  it("returns 400 for an invalid feedback rating", async () => {
    const result = await send((server) =>
      request(server)
        .post(`/api/v1/trips/${tripId}/messages/${assistantMessageId}/feedback`)
        .send({ rating: "meh" }),
    );

    expect(result.status).toBe(HttpStatus.BAD_REQUEST);
    expect(apiErrorBodySchema.parse(result.body).error.code).toBe(
      "VALIDATION_ERROR",
    );
    expect(feedback.execute).not.toHaveBeenCalled();
  });

  it("returns 404 when the message is missing", async () => {
    feedback.execute.mockRejectedValue(
      new ConversationMessageNotFoundError(assistantMessageId),
    );

    const result = await send((server) =>
      request(server)
        .post(`/api/v1/trips/${tripId}/messages/${assistantMessageId}/feedback`)
        .send({ rating: "useful" }),
    );

    expect(result.status).toBe(HttpStatus.NOT_FOUND);
    expect(apiErrorBodySchema.parse(result.body).error.code).toBe("NOT_FOUND");
  });

  it("returns 400 when feedback is not allowed on the message", async () => {
    feedback.execute.mockRejectedValue(
      new MessageFeedbackNotAllowedError(assistantMessageId),
    );

    const result = await send((server) =>
      request(server)
        .post(`/api/v1/trips/${tripId}/messages/${assistantMessageId}/feedback`)
        .send({ rating: "useful" }),
    );

    expect(result.status).toBe(HttpStatus.BAD_REQUEST);
    expect(apiErrorBodySchema.parse(result.body).error.code).toBe(
      "VALIDATION_ERROR",
    );
  });
});
