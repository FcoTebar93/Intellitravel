import { describe, expect, it } from "vitest";
import { healthResponseSchema } from "./health.js";

describe("healthResponseSchema", () => {
  it("accepts an operational payload", () => {
    expect(
      healthResponseSchema.parse({ status: "ok", database: "up" }),
    ).toEqual({
      status: "ok",
      database: "up",
    });
  });

  it("rejects an incomplete payload", () => {
    expect(healthResponseSchema.safeParse({ status: "ok" }).success).toBe(
      false,
    );
  });
});
