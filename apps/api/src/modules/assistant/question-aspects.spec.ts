import { describe, expect, it } from "vitest";
import {
  aspectGapSentence,
  aspectHasEvidence,
  composeWikipediaExtractForQuestion,
  detectQuestionAspects,
} from "./question-aspects.js";

const q1 =
  "¿Qué importancia histórica tiene Kiyomizu-dera dentro del budismo japonés y qué características arquitectónicas lo hacen especial?";

describe("detectQuestionAspects", () => {
  it("detects history, religion and architecture on Q1", () => {
    const ids = detectQuestionAspects(q1).map((aspect) => aspect.id);
    expect(ids).toEqual(
      expect.arrayContaining(["history", "religion", "architecture"]),
    );
  });

  it("detects food asks", () => {
    expect(
      detectQuestionAspects(
        "¿Qué platos tradicionales debería probar en Nishiki Market?",
      ).map((aspect) => aspect.id),
    ).toContain("food");
  });
});

describe("composeWikipediaExtractForQuestion", () => {
  it("appends the architecture section for Q1", () => {
    const composed = composeWikipediaExtractForQuestion(
      "Kiyomizu-dera es un templo budista en Kioto, Patrimonio de la UNESCO.",
      [
        {
          title: "Arquitectura",
          extract:
            "La sala principal se asienta sobre una gran terraza de madera (butai) sostenida por pilares sin clavos metálicos.",
        },
      ],
      q1,
    );
    expect(composed).toMatch(/UNESCO|budista/i);
    expect(composed).toMatch(/terraza de madera|butai|sin clavos/i);
  });

  it("keeps the summary when there are no sections", () => {
    expect(
      composeWikipediaExtractForQuestion(
        "Solo el resumen del templo.",
        null,
        q1,
      ),
    ).toBe("Solo el resumen del templo.");
  });
});

describe("aspect gaps", () => {
  it("flags missing architecture evidence", () => {
    const architecture = detectQuestionAspects(q1).find(
      (aspect) => aspect.id === "architecture",
    );
    expect(architecture).toBeDefined();
    expect(
      aspectHasEvidence(
        architecture!,
        "Kiyomizu-dera es un templo budista en Kioto.",
      ),
    ).toBe(false);
    expect(aspectGapSentence(architecture!)).toMatch(/arquitectura/i);
  });
});
