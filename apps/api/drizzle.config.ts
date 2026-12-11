import { defineConfig } from "drizzle-kit";
import { loadRootEnv } from "./src/infrastructure/config/load-env.js";

loadRootEnv();

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/infrastructure/database/schema.ts",
  out: "./drizzle",
  dbCredentials: {
    url:
      process.env.DATABASE_URL ??
      "postgresql://intellitravel:intellitravel@localhost:5432/intellitravel",
  },
});
