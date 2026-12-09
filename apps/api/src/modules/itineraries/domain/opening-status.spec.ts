import { describe, expect, it } from "vitest";
import { openingStatusFromOpenNow } from "./opening-status.js";

describe("openingStatusFromOpenNow", () => {
  it("maps boolean live status and leaves null/undefined unknown", () => {
    expect(openingStatusFromOpenNow(true)).toBe("reported_open");
    expect(openingStatusFromOpenNow(false)).toBe("reported_closed");
    expect(openingStatusFromOpenNow(null)).toBe("unknown");
    expect(openingStatusFromOpenNow(undefined)).toBe("unknown");
  });
});
