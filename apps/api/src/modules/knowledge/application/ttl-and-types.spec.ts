import { describe, expect, it } from "vitest";
import {
  ttlMsForDocumentType,
  VOLATILE_DOCUMENT_TYPES,
} from "../domain/types.js";

describe("knowledge TTL policy", () => {
  it("marks hours and exhibitions as volatile", () => {
    expect(VOLATILE_DOCUMENT_TYPES.has("opening_hours")).toBe(true);
    expect(VOLATILE_DOCUMENT_TYPES.has("exhibitions")).toBe(true);
    expect(VOLATILE_DOCUMENT_TYPES.has("destination_overview")).toBe(false);
  });

  it("assigns short TTL only to volatile document types", () => {
    expect(ttlMsForDocumentType("opening_hours")).toBe(24 * 60 * 60 * 1000);
    expect(ttlMsForDocumentType("exhibitions")).toBe(12 * 60 * 60 * 1000);
    expect(ttlMsForDocumentType("destination_overview")).toBeNull();
  });
});
