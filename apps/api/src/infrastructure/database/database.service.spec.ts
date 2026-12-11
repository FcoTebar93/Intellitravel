import { Test } from "@nestjs/testing";
import { Pool } from "pg";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DATABASE_URL, DatabaseService } from "./database.service.js";

describe("DatabaseService", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("reuses one pool and closes it when the application shuts down", async () => {
    const end = vi.spyOn(Pool.prototype, "end");
    const moduleRef = await Test.createTestingModule({
      providers: [
        DatabaseService,
        {
          provide: DATABASE_URL,
          useValue:
            "postgresql://intellitravel:intellitravel@127.0.0.1:1/intellitravel",
        },
      ],
    }).compile();
    const app = moduleRef.createNestApplication();
    await app.init();

    const first = app.get(DatabaseService);
    const second = app.get(DatabaseService);

    expect(first).toBe(second);
    await app.close();
    expect(end).toHaveBeenCalledTimes(1);
  });
});
