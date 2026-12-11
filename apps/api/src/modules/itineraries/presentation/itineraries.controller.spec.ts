import { HttpStatus } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import {
  apiErrorBodySchema,
  itinerarySchema,
  type Itinerary,
} from "@intellitravel/contracts";
import type { Server } from "node:http";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiExceptionFilter } from "../../../infrastructure/http/api-exception.filter.js";
import { TripNotFoundError } from "../../trips/application/trip-not-found.error.js";
import { ApplyItineraryEdit } from "../application/apply-itinerary-edit.js";
import { GenerateItinerary } from "../application/generate-itinerary.js";
import { GetCurrentItinerary } from "../application/get-current-itinerary.js";
import {
  ItineraryNotFoundError,
  ItineraryValidationFailedError,
} from "../application/itinerary-errors.js";
import { ItinerariesController } from "./itineraries.controller.js";

const tripId = "6b9f1c0e-1a2b-4c3d-8e9f-0a1b2c3d4e5f";

const itinerary: Itinerary = itinerarySchema.parse({
  id: "0d7f5f0e-7a52-4d6e-9d84-5f2b9a3c1e11",
  tripId,
  status: "ready",
  revisionNumber: 1,
  planningSummary: "1 stop(s) over 1 day(s).",
  createdBy: "assistant",
  days: [
    {
      id: "1d7f5f0e-7a52-4d6e-9d84-5f2b9a3c1e11",
      dayNumber: 1,
      title: "Day 1",
      notes: "",
      stops: [],
      segments: [],
    },
  ],
  warnings: [],
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
});

describe("itineraries HTTP", () => {
  const generate = { execute: vi.fn<GenerateItinerary["execute"]>() };
  const current = { execute: vi.fn<GetCurrentItinerary["execute"]>() };
  const edit = { execute: vi.fn<ApplyItineraryEdit["execute"]>() };

  beforeEach(() => {
    generate.execute.mockReset();
    current.execute.mockReset();
    edit.execute.mockReset();
  });

  async function send(
    run: (server: Server) => Promise<request.Response>,
  ): Promise<request.Response> {
    const moduleRef = await Test.createTestingModule({
      controllers: [ItinerariesController],
      providers: [
        { provide: GenerateItinerary, useValue: generate },
        { provide: GetCurrentItinerary, useValue: current },
        { provide: ApplyItineraryEdit, useValue: edit },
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

  it("returns 201 with the generated itinerary", async () => {
    generate.execute.mockResolvedValue(itinerary);

    const response = await send((server) =>
      request(server)
        .post(`/api/v1/trips/${tripId}/itineraries/generate`)
        .send({ additionalInstructions: " Prioritize temples " }),
    );

    expect(response.status).toBe(HttpStatus.CREATED);
    expect(itinerarySchema.parse(response.body)).toEqual(itinerary);
    expect(generate.execute).toHaveBeenCalledWith(tripId, {
      additionalInstructions: "Prioritize temples",
    });
  });

  it("accepts an empty body when generating", async () => {
    generate.execute.mockResolvedValue(itinerary);

    const response = await send((server) =>
      request(server).post(`/api/v1/trips/${tripId}/itineraries/generate`),
    );

    expect(response.status).toBe(HttpStatus.CREATED);
    expect(generate.execute).toHaveBeenCalledWith(tripId, {
      additionalInstructions: "",
    });
  });

  it("rejects invalid instructions with a validation error", async () => {
    const response = await send((server) =>
      request(server)
        .post(`/api/v1/trips/${tripId}/itineraries/generate`)
        .send({ additionalInstructions: "x".repeat(501) }),
    );

    expect(response.status).toBe(HttpStatus.BAD_REQUEST);
    expect(apiErrorBodySchema.parse(response.body).error.code).toBe(
      "VALIDATION_ERROR",
    );
    expect(generate.execute).not.toHaveBeenCalled();
  });

  it("rejects a malformed trip id", async () => {
    const response = await send((server) =>
      request(server).post("/api/v1/trips/nope/itineraries/generate"),
    );

    expect(response.status).toBe(HttpStatus.BAD_REQUEST);
    expect(apiErrorBodySchema.parse(response.body).error.details).toEqual([
      { field: "tripId", message: "Trip id must be a UUID." },
    ]);
  });

  it("maps validation failures to ITINERARY_VALIDATION_FAILED", async () => {
    generate.execute.mockRejectedValue(
      new ItineraryValidationFailedError("No coordinates.", [
        { field: "destination", message: "Coordinates are required." },
      ]),
    );

    const response = await send((server) =>
      request(server).post(`/api/v1/trips/${tripId}/itineraries/generate`),
    );

    expect(response.status).toBe(HttpStatus.UNPROCESSABLE_ENTITY);
    expect(apiErrorBodySchema.parse(response.body).error).toMatchObject({
      code: "ITINERARY_VALIDATION_FAILED",
      details: [{ field: "destination", message: "Coordinates are required." }],
    });
  });

  it("maps an unknown trip to NOT_FOUND when generating", async () => {
    generate.execute.mockRejectedValue(new TripNotFoundError(tripId));

    const response = await send((server) =>
      request(server).post(`/api/v1/trips/${tripId}/itineraries/generate`),
    );

    expect(response.status).toBe(HttpStatus.NOT_FOUND);
    expect(apiErrorBodySchema.parse(response.body).error.code).toBe(
      "NOT_FOUND",
    );
  });

  it("returns the current itinerary", async () => {
    current.execute.mockResolvedValue(itinerary);

    const response = await send((server) =>
      request(server).get(`/api/v1/trips/${tripId}/itineraries/current`),
    );

    expect(response.status).toBe(HttpStatus.OK);
    expect(itinerarySchema.parse(response.body)).toEqual(itinerary);
  });

  it("maps a missing itinerary to NOT_FOUND", async () => {
    current.execute.mockRejectedValue(new ItineraryNotFoundError(tripId));

    const response = await send((server) =>
      request(server).get(`/api/v1/trips/${tripId}/itineraries/current`),
    );

    expect(response.status).toBe(HttpStatus.NOT_FOUND);
    expect(apiErrorBodySchema.parse(response.body).error.code).toBe(
      "NOT_FOUND",
    );
  });
});
