import { describe, expect, it } from "vitest";
import {
  decodeHtmlEntities,
  formatExhibitionDigest,
  sanitizeFactText,
  summarizePlaceFacts,
} from "./place-facts.js";

describe("decodeHtmlEntities / sanitizeFactText", () => {
  it("decodes en dashes and collapses whitespace", () => {
    expect(decodeHtmlEntities("April 20&ndash;May 30")).toBe("April 20–May 30");
    expect(sanitizeFactText("  A  &amp;  B  ", 80)).toBe("A & B");
  });
});

describe("formatExhibitionDigest", () => {
  it("splits upcoming exhibition blocks into a numbered list", () => {
    const digest = formatExhibitionDigest(
      [
        "Upcoming Special Exhibition Special Exhibition The Great Kano School Part I April 20&ndash;May 30, 2027",
        "Upcoming Special Exhibition Special Exhibition Samurai Lords October 8&ndash;December 5, 2027",
      ].join(" "),
    );

    expect(digest).toContain("1)");
    expect(digest).toContain("2)");
    expect(digest).toContain(
      "The Great Kano School Part I April 20–May 30, 2027",
    );
    expect(digest).toContain("Samurai Lords October 8–December 5, 2027");
    expect(digest).not.toContain("&ndash;");
  });
});

describe("summarizePlaceFacts", () => {
  it("writes a natural exhibition summary without dumping tags", () => {
    const reply = summarizePlaceFacts(
      [
        "Nombre: Museo Nacional de Kioto",
        "Categoría: museo",
        "Dirección: Kyoto, Japón",
        "Etiquetas: art_museum, tourist_attraction, museum",
        "Atribución: Datos de Google Maps Platform.",
        "Extracto del sitio oficial: Upcoming Special Exhibition Special Exhibition The Great Kano School April 20&ndash;May 30, 2027",
      ].join("\n"),
    );

    expect(reply).toContain("Museo Nacional de Kioto");
    expect(reply).toContain("The Great Kano School");
    expect(reply).toContain("April 20–May 30, 2027");
    expect(reply).toContain("fuente oficial");
    expect(reply).not.toContain("Etiquetas de la fuente");
    expect(reply).not.toContain("art_museum");
    expect(reply).not.toContain("Sitio oficial:");
    expect(reply).not.toContain("&ndash;");
  });

  it("keeps a short grounded fallback when there is no official extract", () => {
    const reply = summarizePlaceFacts(
      "Nombre: Kiyomizu-dera\nCategoría: templo\nDirección: Kyoto, Japan",
    );

    expect(reply).toContain("Kiyomizu-dera");
    expect(reply).toContain("templo");
    expect(reply).toContain("No tengo más datos verificados");
  });
});
