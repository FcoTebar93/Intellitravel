import { describe, expect, it } from "vitest";
import {
  distributeAcrossDays,
  orderStopsNearestNeighbor,
} from "./order-stops.js";

const at = (name: string, longitude: number) => ({
  name,
  latitude: 0,
  longitude,
});

describe("orderStopsNearestNeighbor", () => {
  it("walks to the closest remaining stop starting from the origin", () => {
    const ordered = orderStopsNearestNeighbor(
      [at("c", 0.03), at("a", 0.01), at("b", 0.02)],
      { latitude: 0, longitude: 0 },
    );

    expect(ordered.map((stop) => stop.name)).toEqual(["a", "b", "c"]);
  });

  it("keeps the first item first when there is no origin", () => {
    const ordered = orderStopsNearestNeighbor(
      [at("start", 0.05), at("near", 0.04), at("origin", 0)],
      null,
    );

    expect(ordered.map((stop) => stop.name)).toEqual([
      "start",
      "near",
      "origin",
    ]);
  });

  it("breaks ties by input order and does not mutate the input", () => {
    const input = [at("left", -0.01), at("right", 0.01)];
    const ordered = orderStopsNearestNeighbor(input, {
      latitude: 0,
      longitude: 0,
    });

    expect(ordered.map((stop) => stop.name)).toEqual(["left", "right"]);
    expect(input.map((stop) => stop.name)).toEqual(["left", "right"]);
  });

  it("returns an empty list for no stops", () => {
    expect(orderStopsNearestNeighbor([], null)).toEqual([]);
  });
});

describe("distributeAcrossDays", () => {
  it("splits evenly, giving the remainder to earlier days", () => {
    const chunks = distributeAcrossDays([1, 2, 3, 4, 5, 6, 7], 3);

    expect(chunks).toEqual([
      [1, 2, 3],
      [4, 5],
      [6, 7],
    ]);
  });

  it("leaves trailing days empty when there are fewer stops than days", () => {
    expect(distributeAcrossDays([1, 2], 4)).toEqual([[1], [2], [], []]);
  });
});
