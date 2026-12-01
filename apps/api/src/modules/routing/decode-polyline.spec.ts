import { describe, expect, it } from "vitest";
import { decodeEncodedPolyline } from "./decode-polyline.js";

describe("decodeEncodedPolyline", () => {
  it("decodes the published Google sample into lon/lat pairs", () => {
    expect(decodeEncodedPolyline("_p~iF~ps|U_ulLnnqC_mqNvxq`@")).toEqual([
      [-120.2, 38.5],
      [-120.95, 40.7],
      [-126.453, 43.252],
    ]);
  });
});
