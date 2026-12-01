import { describe, expect, it } from "vitest";
import { toTripLoadView } from "./workspace-view.js";

const base = {
  tripId: "abc",
  tripIdIsValid: true,
  isLoading: false,
  isError: false,
};

describe("toTripLoadView", () => {
  it("has no state without a trip id", () => {
    expect(toTripLoadView({ ...base, tripId: undefined }).kind).toBe("none");
  });

  it("reports an invalid id", () => {
    expect(toTripLoadView({ ...base, tripIdIsValid: false }).kind).toBe(
      "invalid-id",
    );
  });

  it("reports loading", () => {
    expect(toTripLoadView({ ...base, isLoading: true }).kind).toBe("loading");
  });

  it("reports not found on error", () => {
    const view = toTripLoadView({ ...base, isError: true });
    expect(view.kind).toBe("not-found");
    expect("message" in view && view.message).toMatch(/No se ha encontrado/);
  });

  it("is none once the trip loaded", () => {
    expect(toTripLoadView(base).kind).toBe("none");
  });
});
