import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { AppModule } from "./app.module.js";
import { readEnv } from "./infrastructure/config/env.js";
import { loadRootEnv } from "./infrastructure/config/load-env.js";
import { ApiExceptionFilter } from "./infrastructure/http/api-exception.filter.js";
import { createDemoReadOnlyMiddleware } from "./infrastructure/http/demo-read-only.middleware.js";
import { createInboundRateLimitMiddleware } from "./infrastructure/http/inbound-rate-limit.middleware.js";
import { securityHeadersMiddleware } from "./infrastructure/http/security-headers.middleware.js";

async function bootstrap(): Promise<void> {
  loadRootEnv();
  const env = readEnv();
  const app = await NestFactory.create<NestExpressApplication>(
    AppModule.forRoot(env),
  );
  app.enableShutdownHooks();
  app.useGlobalFilters(new ApiExceptionFilter());
  app.setGlobalPrefix("api/v1");
  app.enableCors({ origin: env.WEB_ORIGIN });
  app.useBodyParser("json", { limit: env.API_BODY_LIMIT });
  app.useBodyParser("urlencoded", {
    limit: env.API_BODY_LIMIT,
    extended: true,
  });
  app.use(securityHeadersMiddleware);
  app.use(
    createInboundRateLimitMiddleware({
      max: env.API_RATE_LIMIT_MAX,
      windowMs: env.API_RATE_LIMIT_WINDOW_MS,
    }),
  );
  app.use(createDemoReadOnlyMiddleware(env.DEMO_READ_ONLY));
  await app.listen(env.PORT);
  console.log(`Intellitravel API listening on port ${env.PORT}`);
}

bootstrap().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "Startup failed";
  console.error(message);
  process.exit(1);
});
