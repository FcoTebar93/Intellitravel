import { describe, expect, it } from "vitest";
import {
  isRelevantToTopic,
  topicRelevanceNeedles,
} from "./topic-relevance.js";

describe("topic-relevance", () => {
  it("detects religion needles for Buddhism/Shinto topics", () => {
    expect(topicRelevanceNeedles("Religión en Japón")).toEqual(
      expect.arrayContaining(["budis", "sinto", "shinto"]),
    );
  });

  it("rejects a manga museum guide for a religion topic", () => {
    expect(
      isRelevantToTopic(
        "Religión en Japón",
        "Museo Internacional Del Manga De Kioto",
        "Guía del visitante 2026. El museo promueve el manga como arte.",
      ),
    ).toBe(false);
  });

  it("rejects a generic temple architecture page for a religion topic", () => {
    expect(
      isRelevantToTopic(
        "Religión en Japón",
        "Templo",
        "El término templo designa un edificio sagrado. Muchas religiones poseen edificaciones sagradas.",
      ),
    ).toBe(false);
  });

  it("accepts a Buddhism/Shinto extract for a religion topic", () => {
    expect(
      isRelevantToTopic(
        "Religión en Japón",
        "Religión en Japón",
        "El budismo y el sintoísmo coexisten en Kioto desde siglos.",
      ),
    ).toBe(true);
  });

  it("does not filter generic destination topics", () => {
    expect(topicRelevanceNeedles("Prefectura de Kioto")).toEqual([]);
    expect(
      isRelevantToTopic(
        "Prefectura de Kioto",
        "Manga museum",
        "anything goes without needles",
      ),
    ).toBe(true);
  });
});
