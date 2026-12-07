import { describe, expect, it } from "vitest";
import { synthesizeFallbackReply } from "./synthesize-fallback-reply.js";

describe("synthesizeFallbackReply", () => {
  it("returns analysis tool text without a model-failure suffix", () => {
    const facts =
      "Evaluación del itinerario: día 1 ~180 min. No verificado: horarios de apertura.";
    expect(synthesizeFallbackReply(facts, "¿Cuánto dura?")).toBe(facts);
    expect(synthesizeFallbackReply(facts, "¿Cuánto dura?")).not.toMatch(
      /no ha respondido/i,
    );
  });

  it("summarizes place fact blocks for a place question", () => {
    const facts =
      "Sobre Kiyomizu-dera: es un templo.\nWikipedia: templo budista en Kioto.";
    const reply = synthesizeFallbackReply(
      facts,
      "¿Qué importancia histórica tiene?",
    );
    expect(reply.length).toBeGreaterThan(0);
    expect(reply).not.toMatch(/no ha respondido/i);
  });

  it("passes through trip context text", () => {
    const facts =
      "Tu viaje es a Kyoto, Japan durante 2 día(s). Itinerario actual: revisión 1.";
    expect(synthesizeFallbackReply(facts, "¿Qué visitas hay?")).toBe(facts);
  });

  it("handles empty facts", () => {
    expect(synthesizeFallbackReply("  ", "hola")).toMatch(/suficiente/i);
  });
});
