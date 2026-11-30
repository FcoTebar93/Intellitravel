import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module.js";
import { readEnv } from "./infrastructure/config/env.js";
import { loadRootEnv } from "./infrastructure/config/load-env.js";
import { ApiExceptionFilter } from "./infrastructure/http/api-exception.filter.js";

async function bootstrap(): Promise<void> {
  loadRootEnv();
  const env = readEnv();
  const app = await NestFactory.create(AppModule.forRoot(env));
  app.enableShutdownHooks();
  app.useGlobalFilters(new ApiExceptionFilter());
  app.setGlobalPrefix("api/v1");
  app.enableCors({ origin: env.WEB_ORIGIN });
  await app.listen(env.PORT);
  console.log(`TravelMind API listening on port ${env.PORT}`);
}

bootstrap().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "Startup failed";
  console.error(message);
  process.exit(1);
});
