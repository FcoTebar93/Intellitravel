import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module.js";
import { readEnv } from "./infrastructure/config/env.js";
import { loadRootEnv } from "./infrastructure/config/load-env.js";

async function bootstrap(): Promise<void> {
  loadRootEnv();
  const env = readEnv();
  const app = await NestFactory.create(AppModule.forRoot(env));
  app.enableShutdownHooks();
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
