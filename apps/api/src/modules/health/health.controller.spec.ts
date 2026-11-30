import { HttpStatus } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DatabaseService } from "../../infrastructure/database/database.service.js";
import { ApiExceptionFilter } from "../../infrastructure/http/api-exception.filter.js";
import { HealthController } from "./health.controller.js";
import { HealthService } from "./health.service.js";

describe("GET /api/v1/health", () => {
  const database = {
    check: vi.fn<() => Promise<boolean>>(),
  };

  beforeEach(() => {
    database.check.mockReset();
  });

  async function sendRequest(): Promise<request.Response> {
    const moduleRef = await Test.createTestingModule({
      controllers: [HealthController],
      providers: [
        HealthService,
        { provide: DatabaseService, useValue: database },
      ],
    }).compile();
    const app = moduleRef.createNestApplication();
    app.useGlobalFilters(new ApiExceptionFilter());
    app.setGlobalPrefix("api/v1");
    await app.init();

    try {
      return await request(app.getHttpServer()).get("/api/v1/health");
    } finally {
      await app.close();
    }
  }

  it("returns 200 when the database check succeeds", async () => {
    database.check.mockResolvedValue(true);

    const response = await sendRequest();

    expect(response.status).toBe(HttpStatus.OK);
    expect(response.body).toEqual({ status: "ok", database: "up" });
  });

  it("returns 503 when the database check fails", async () => {
    database.check.mockResolvedValue(false);

    const response = await sendRequest();

    expect(response.status).toBe(HttpStatus.SERVICE_UNAVAILABLE);
    expect(response.body).toEqual({ status: "degraded", database: "down" });
  });
});
