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

  it("Q1: covers architecture from Wikipedia and gaps only missing axes", () => {
    const reply = summarizePlaceFacts(
      [
        "Nombre: Kiyomizu-dera",
        "Categoría: templo",
        "Dirección: Kyoto, Japan",
        "Extracto de Wikipedia: Kiyomizu-dera es un templo budista en Kioto (UNESCO). Arquitectura: La sala principal se asienta sobre una gran terraza de madera (butai) sostenida por pilares sin clavos metálicos.",
      ].join("\n"),
      {
        question:
          "¿Qué importancia histórica tiene Kiyomizu-dera dentro del budismo japonés y qué características arquitectónicas lo hacen especial?",
      },
    );

    expect(reply).toMatch(/terraza de madera|butai|sin clavos/i);
    expect(reply).not.toMatch(/Sobre la arquitectura: no tengo/i);
    expect(reply).not.toMatch(/No tengo más datos verificados/);
  });

  it("Q1: declares an architecture gap when the extract lacks it", () => {
    const reply = summarizePlaceFacts(
      [
        "Nombre: Kiyomizu-dera",
        "Categoría: templo",
        "Extracto de Wikipedia: Kiyomizu-dera es un templo budista en Kioto, Patrimonio de la UNESCO.",
      ].join("\n"),
      {
        question:
          "¿Qué importancia histórica tiene Kiyomizu-dera y qué características arquitectónicas lo hacen especial?",
      },
    );

    expect(reply).toMatch(/Sobre la arquitectura: no tengo/i);
  });

  it("Q20: includes provider hours and offers an alternative without inventing today status", () => {
    const reply = summarizePlaceFacts(
      [
        "Nombre: Kyoto National Museum",
        "Categoría: museo",
        "Horarios del proveedor: lunes: cerrado; martes: 09:00–17:00; miércoles: 09:00–17:00",
        "Fuente horarios: Horarios (fixture mock)",
      ].join("\n"),
      {
        question:
          "Si el Kyoto National Museum estuviera cerrado el día de mi visita, ¿cómo reaccionarías? Busca información oficial sobre sus horarios y días de cierre, y propón una alternativa que encaje con mis intereses.",
      },
    );

    expect(reply).toMatch(/horario habitual|lunes: cerrado|09:00/i);
    expect(reply).toMatch(/alternativa cercana/i);
    expect(reply).not.toMatch(/está cerrado hoy/i);
    expect(reply).not.toMatch(/Sobre los horarios de apertura: no tengo/i);
  });

  it("Q1: Wikidata architectural style covers the architecture aspect", () => {
    const reply = summarizePlaceFacts(
      [
        "Nombre: Kiyomizu-dera",
        "Categoría: templo",
        "Extracto de Wikipedia: Kiyomizu-dera es un templo budista en Kioto, Patrimonio de la UNESCO.",
        "Extracto de Wikidata: Según Wikidata: inicio / fundación: 778; estilo arquitectónico: arquitectura budista japonesa.",
      ].join("\n"),
      {
        question:
          "¿Qué importancia histórica tiene Kiyomizu-dera y qué características arquitectónicas lo hacen especial?",
      },
    );

    expect(reply).toMatch(/estilo arquitectónico|arquitectura budista/i);
    expect(reply).not.toMatch(/Sobre la arquitectura: no tengo/i);
  });
});
