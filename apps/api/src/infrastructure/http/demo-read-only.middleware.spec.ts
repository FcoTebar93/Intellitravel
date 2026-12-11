import { HttpStatus } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { Module, Controller, Get, Post, HttpCode } from "@nestjs/common";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { apiErrorBodySchema } from "@intellitravel/contracts";
import type { Server } from "node:http";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { ApiExceptionFilter } from "./api-exception.filter.js";
import { createDemoReadOnlyMiddleware } from "./demo-read-only.middleware.js";

@Controller("probe")
class ProbeController {
  @Get()
  @HttpCode(HttpStatus.OK)
  read(): { ok: true } {
    return { ok: true };
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  write(): { ok: true } {
    return { ok: true };
  }
}

@Module({ controllers: [ProbeController] })
class ProbeModule {}

describe("demo read-only middleware", () => {
  it("allows GET and blocks POST when enabled", async () => {
    const app = await NestFactory.create<NestExpressApplication>(ProbeModule, {
      logger: false,
    });
    app.useGlobalFilters(new ApiExceptionFilter());
    app.setGlobalPrefix("api/v1");
    app.use(createDemoReadOnlyMiddleware(true));
    await app.init();

    try {
      const server = app.getHttpServer() as Server;
      const getResponse = await request(server).get("/api/v1/probe");
      expect(getResponse.status).toBe(HttpStatus.OK);

      const postResponse = await request(server).post("/api/v1/probe").send({});
      expect(postResponse.status).toBe(HttpStatus.FORBIDDEN);
      expect(apiErrorBodySchema.parse(postResponse.body).error.code).toBe(
        "DEMO_READ_ONLY",
      );
    } finally {
      await app.close();
    }
  });
});
