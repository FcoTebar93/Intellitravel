import { HttpStatus } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { DEMO_TRIP_ID, appConfigSchema } from "@intellitravel/contracts";
import type { Server } from "node:http";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { APP_ENV } from "../../infrastructure/config/app-env.token.js";
import { ApiExceptionFilter } from "../../infrastructure/http/api-exception.filter.js";
import { AppConfigController } from "./app-config.controller.js";

describe("app config HTTP", () => {
  it("exposes demo read-only flag and seed trip id", async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [AppConfigController],
      providers: [
        {
          provide: APP_ENV,
          useValue: { DEMO_READ_ONLY: true },
        },
      ],
    }).compile();
    const app = moduleRef.createNestApplication();
    app.useGlobalFilters(new ApiExceptionFilter());
    app.setGlobalPrefix("api/v1");
    await app.init();

    try {
      const response = await request(app.getHttpServer() as Server).get(
        "/api/v1/app/config",
      );
      expect(response.status).toBe(HttpStatus.OK);
      expect(appConfigSchema.parse(response.body)).toEqual({
        demoReadOnly: true,
        demoTripId: DEMO_TRIP_ID,
      });
    } finally {
      await app.close();
    }
  });
});
