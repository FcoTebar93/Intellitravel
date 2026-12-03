import { HttpStatus } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { mapConfigSchema } from "@travelmind/contracts";
import type { Server } from "node:http";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { ApiExceptionFilter } from "../../infrastructure/http/api-exception.filter.js";
import { MapController } from "./map.controller.js";
import { APP_ENV } from "../../infrastructure/config/app-env.token.js";

describe("map HTTP", () => {
  it("returns the configured style URL", async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [MapController],
      providers: [
        {
          provide: APP_ENV,
          useValue: {
            mapStyleUrl: "https://example.com/style.json",
          },
        },
      ],
    }).compile();
    const app = moduleRef.createNestApplication();
    app.useGlobalFilters(new ApiExceptionFilter());
    app.setGlobalPrefix("api/v1");
    await app.init();

    try {
      const response = await request(app.getHttpServer() as Server).get(
        "/api/v1/map/config",
      );
      expect(response.status).toBe(HttpStatus.OK);
      expect(mapConfigSchema.parse(response.body)).toMatchObject({
        styleUrl: "https://example.com/style.json",
      });
    } finally {
      await app.close();
    }
  });
});
