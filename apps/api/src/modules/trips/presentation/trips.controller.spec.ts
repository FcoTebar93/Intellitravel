import { HttpStatus } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { apiErrorBodySchema, type Trip } from "@intellitravel/contracts";
import type { Server } from "node:http";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiExceptionFilter } from "../../../infrastructure/http/api-exception.filter.js";
import { MockGeocodingProvider } from "../../geocoding/geocoding-provider.js";
import { GEOCODING_PROVIDER } from "../../geocoding/geocoding.module.js";
import { CreateTrip } from "../application/create-trip.js";
import { DeleteTrip } from "../application/delete-trip.js";
import { GetTrip } from "../application/get-trip.js";
import { ListTrips } from "../application/list-trips.js";
import {
  TRIPS_REPOSITORY,
  type TripsRepository,
} from "../application/trips.repository.js";
import { TripsController } from "./trips.controller.js";

const trip: Trip = {
  id: "6b9f1c0e-1a2b-4c3d-8e9f-0a1b2c3d4e5f",
  destinationQuery: "Kyoto, Japan",
  destinationName: null,
  destinationLat: null,
  destinationLon: null,
  durationDays: 3,
  interests: ["Buddhism"],
  freeTextPreferences: "Temples",
  pace: "balanced",
  transportMode: "walking",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

const requestBody = {
  destinationQuery: "Kyoto, Japan",
  durationDays: 3,
  interests: ["Buddhism"],
  freeTextPreferences: "Temples",
  pace: "balanced",
  transportMode: "walking",
};

describe("trips HTTP", () => {
  const trips: TripsRepository = {
    create: vi.fn<TripsRepository["create"]>(),
    findById: vi.fn<TripsRepository["findById"]>(),
    listRecent: vi.fn<TripsRepository["listRecent"]>(),
    deleteById: vi.fn<TripsRepository["deleteById"]>(),
    rememberDestination: vi.fn<TripsRepository["rememberDestination"]>(),
  };

  beforeEach(() => {
    vi.mocked(trips.create).mockReset();
    vi.mocked(trips.findById).mockReset();
  });

  async function send(
    run: (server: Server) => Promise<request.Response>,
  ): Promise<request.Response> {
    const moduleRef = await Test.createTestingModule({
      controllers: [TripsController],
      providers: [
        CreateTrip,
        GetTrip,
        ListTrips,
        DeleteTrip,
        { provide: TRIPS_REPOSITORY, useValue: trips },
        { provide: GEOCODING_PROVIDER, useClass: MockGeocodingProvider },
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

  it("returns 201 when the trip is created", async () => {
    vi.mocked(trips.create).mockResolvedValue(trip);

    const response = await send((server) =>
      request(server).post("/api/v1/trips").send(requestBody),
    );

    expect(response.status).toBe(HttpStatus.CREATED);
    expect(response.body).toEqual(trip);
    expect(trips.create).toHaveBeenCalledWith({
      ...requestBody,
      destinationName: null,
      destinationLat: null,
      destinationLon: null,
    });
  });

  it("returns a stable validation error for an invalid duration", async () => {
    const response = await send((server) =>
      request(server)
        .post("/api/v1/trips")
        .send({ ...requestBody, durationDays: 8 }),
    );

    expect(response.status).toBe(HttpStatus.BAD_REQUEST);
    expect(apiErrorBodySchema.parse(response.body).error).toMatchObject({
      code: "VALIDATION_ERROR",
      message: "The request is invalid.",
      details: [{ field: "durationDays", message: "Must be between 1 and 7." }],
    });
    expect(trips.create).not.toHaveBeenCalled();
  });

  it("returns 404 when the trip is missing", async () => {
    vi.mocked(trips.findById).mockResolvedValue(null);

    const response = await send((server) =>
      request(server).get(`/api/v1/trips/${trip.id}`),
    );

    expect(response.status).toBe(HttpStatus.NOT_FOUND);
    expect(apiErrorBodySchema.parse(response.body).error.code).toBe(
      "NOT_FOUND",
    );
  });

  it("returns a validation error when the trip id is not a uuid", async () => {
    const response = await send((server) =>
      request(server).get("/api/v1/trips/not-a-uuid"),
    );

    expect(response.status).toBe(HttpStatus.BAD_REQUEST);
    expect(apiErrorBodySchema.parse(response.body).error.details).toEqual([
      { field: "tripId", message: "Trip id must be a UUID." },
    ]);
    expect(trips.findById).not.toHaveBeenCalled();
  });
});
