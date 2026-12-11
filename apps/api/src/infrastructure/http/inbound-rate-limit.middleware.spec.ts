import { HttpStatus, Module, Controller, Get, HttpCode } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { apiErrorBodySchema } from "@intellitravel/contracts";
import type { Server } from "node:http";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { ApiExceptionFilter } from "./api-exception.filter.js";
import { createInboundRateLimitMiddleware } from "./inbound-rate-limit.middleware.js";

@Controller("probe")
class ProbeController {
  @Get()
  @HttpCode(HttpStatus.OK)
  read(): { ok: true } {
    return { ok: true };
  }
}

@Module({ controllers: [ProbeController] })
class ProbeModule {}

describe("inbound rate limit middleware", () => {
  it("returns RATE_LIMITED after the max is exceeded", async () => {
    const app = await NestFactory.create<NestExpressApplication>(ProbeModule, {
      logger: false,
    });
    app.useGlobalFilters(new ApiExceptionFilter());
    app.setGlobalPrefix("api/v1");
    app.use(
      createInboundRateLimitMiddleware({
        max: 2,
        windowMs: 60_000,
      }),
    );
    await app.init();

    try {
      const server = app.getHttpServer() as Server;
      expect((await request(server).get("/api/v1/probe")).status).toBe(
        HttpStatus.OK,
      );
      expect((await request(server).get("/api/v1/probe")).status).toBe(
        HttpStatus.OK,
      );

      const limited = await request(server).get("/api/v1/probe");
      expect(limited.status).toBe(HttpStatus.TOO_MANY_REQUESTS);
      expect(apiErrorBodySchema.parse(limited.body).error.code).toBe(
        "RATE_LIMITED",
      );
    } finally {
      await app.close();
    }
  });
});
