import { Module, type DynamicModule } from "@nestjs/common";
import type { AppEnv } from "../../infrastructure/config/env.js";
import { AssistantController } from "./assistant.controller.js";
import { GroqLanguageModel } from "./groq-language-model.js";
import {
  GeminiLanguageModel,
  MockLanguageModel,
  type LanguageModel,
} from "./language-model.js";
import { LANGUAGE_MODEL, ReplyToTraveler } from "./reply-to-traveler.js";

@Module({})
export class AssistantModule {
  static forRoot(env: AppEnv): DynamicModule {
    return {
      module: AssistantModule,
      controllers: [AssistantController],
      providers: [
        {
          provide: LANGUAGE_MODEL,
          useFactory: (): LanguageModel => {
            switch (env.languageModel) {
              case "gemini":
                return new GeminiLanguageModel(
                  { apiKey: env.GEMINI_API_KEY, model: env.GEMINI_MODEL },
                  fetch,
                );
              case "groq":
                return new GroqLanguageModel(
                  { apiKey: env.GROQ_API_KEY, model: env.GROQ_MODEL },
                  fetch,
                );
              case "mock":
                return new MockLanguageModel();
            }
          },
        },
        ReplyToTraveler,
      ],
      exports: [LANGUAGE_MODEL],
    };
  }
}
