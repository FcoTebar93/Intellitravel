import { HttpStatus } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { assistantTurnResponseSchema } from "@intellitravel/contracts";
import type { Server } from "node:http";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { ApiExceptionFilter } from "../../infrastructure/http/api-exception.filter.js";
import { AssistantController } from "./assistant.controller.js";
import { MockLanguageModel } from "./language-model.js";
import { LANGUAGE_MODEL, ReplyToTraveler } from "./reply-to-traveler.js";

describe("POST /api/v1/assistant/messages", () => {
  it("answers with the mock model and does not create a trip yet", async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [AssistantController],
      providers: [
        ReplyToTraveler,
        { provide: LANGUAGE_MODEL, useClass: MockLanguageModel },
      ],
    }).compile();
    const app = moduleRef.createNestApplication();
    app.useGlobalFilters(new ApiExceptionFilter());
    app.setGlobalPrefix("api/v1");
    await app.init();

    try {
      const response = await request(app.getHttpServer() as Server)
        .post("/api/v1/assistant/messages")
        .send({
          text: "Kioto",
          draft: {
            destinationQuery: null,
            durationDays: null,
            interests: null,
          },
          trip: null,
        });

      expect(response.status).toBe(HttpStatus.OK);
      expect(assistantTurnResponseSchema.parse(response.body)).toMatchObject({
        provider: "mock",
        modelUsed: false,
        createTrip: null,
        draft: { destinationQuery: "Kioto" },
      });
    } finally {
      await app.close();
    }
  });
});
