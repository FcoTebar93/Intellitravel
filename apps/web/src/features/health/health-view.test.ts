import { describe, expect, it } from "vitest";
import { toHealthView } from "./health-view.js";

describe("toHealthView", () => {
  it("maps each health outcome", () => {
    expect(toHealthView("pending", undefined).kind).toBe("loading");
    expect(toHealthView("error", undefined).kind).toBe("network-error");
    expect(toHealthView("success", { status: "ok", database: "up" }).kind).toBe(
      "ok",
    );
    expect(
      toHealthView("success", { status: "degraded", database: "down" }).kind,
    ).toBe("degraded");
  });
});
