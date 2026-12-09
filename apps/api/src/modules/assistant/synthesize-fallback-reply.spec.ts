import { describe, expect, it } from "vitest";
import { synthesizeFallbackReply } from "./synthesize-fallback-reply.js";

const tripContext =
  "Tu viaje es a Kyoto, Japan durante 3 día(s), con ritmo equilibrado. Itinerario actual: revisión 1, 3 parada(s). Día 1: 3 parada(s), ~270 min de visita en total: 1. Kyoto National Museum (museo, 90 min); 2. Kiyomizu-dera (templo, 90 min); 3. Nishiki Market Restaurant (restaurante, 90 min).";

const nearby =
  "Con los datos disponibles del destino:\nLugares cercanos a Kyoto, Japan (datos del proveedor de lugares): Nijo Castle (museo, Kyoto, Japan); Kodai-ji (templo, Kyoto, Japan); Sanjusangen-do (templo, Kyoto, Japan).";

describe("synthesizeFallbackReply", () => {
  it("drops the trip dump when alternatives follow", () => {
    const reply = synthesizeFallbackReply(
      [
        "Tu viaje es a Kyoto, Japan durante 2 día(s), con ritmo equilibrado.",
        "Itinerario actual: revisión 1, 3 parada(s).",
        "Alternativas cercanas que aún no están en el itinerario (datos del proveedor de lugares): Museo Manga (museo, a ~2 km).",
      ].join("\n"),
      "Si llueve, ¿qué hago?",
    );
    expect(reply).toContain("Alternativas cercanas");
    expect(reply).not.toMatch(/^Tu viaje es a /);
  });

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

  it("Q3: inventories itinerary museums with extracts, hours only when present", () => {
    const facts = [
      tripContext,
      "Con los datos disponibles del destino:",
      "Sobre Kyoto National Museum: es un museo. Dirección: Kyoto, Japan. Es uno de los tres museos imperiales de Japón y su colección se centra en el arte japonés y asiático premoderno. Horario habitual según el proveedor (sujeto a cambio): martes a domingo 9:30–17:00.",
      "Sobre Kiyomizu-dera: es un templo. Dirección: Kyoto, Japan. Templo budista en las colinas orientales.",
    ].join("\n");
    const reply = synthesizeFallbackReply(
      facts,
      "¿Qué museos incluye mi itinerario y qué información tienes sobre ellos?",
    );
    expect(reply).toContain("Kyoto National Museum");
    expect(reply).toMatch(/arte japonés|museos imperiales/i);
    expect(reply).toMatch(/Horario habitual/);
    expect(reply).not.toContain("Kiyomizu-dera");
    expect(reply).not.toMatch(/Seoul|Photography/i);
  });

  it("handles empty facts", () => {
    expect(synthesizeFallbackReply("  ", "hola")).toMatch(/suficiente/i);
  });

  it("Q10: ranks itinerary stops by cultural category without inventing places", () => {
    const reply = synthesizeFallbackReply(
      tripContext,
      "¿Qué visitas de mi itinerario tienen más valor cultural e histórico? Ordénalas y justifica tu selección.",
    );
    expect(reply).toContain("Kiyomizu-dera");
    expect(reply).toContain("Kyoto National Museum");
    expect(reply).toContain("Nishiki Market Restaurant");
    expect(reply).toMatch(/90 min/);
    expect(reply.indexOf("Kiyomizu-dera")).toBeLessThan(
      reply.indexOf("Nishiki Market Restaurant"),
    );
    expect(reply).not.toMatch(/ese lugar/i);
  });

  it("Q9: picks an off-itinerary place from the search list", () => {
    const reply = synthesizeFallbackReply(
      `${tripContext}\n${nearby}`,
      "Si tuvieses que recomendarme un lugar menos turístico de Kioto relacionado con su historia, ¿cuál elegirías y por qué?",
    );
    expect(reply).toMatch(/Nijo Castle|Kodai-ji|Sanjusangen-do/);
    expect(reply).toMatch(/no figura en tu itinerario/i);
    expect(reply).not.toMatch(/Kyoto National Museum/);
    expect(reply).not.toMatch(/ese lugar/i);
  });

  it("does not fall back to itinerary stops when search only returns them", () => {
    const onlyPlan =
      "Con los datos disponibles del destino:\nLugares cercanos a Kyoto, Japan (datos del proveedor de lugares): Kyoto National Museum (museo, Kyoto, Japan); Kiyomizu-dera (templo, Kyoto, Japan).";
    const reply = synthesizeFallbackReply(
      `${tripContext}\n${onlyPlan}`,
      "¿Un lugar menos turístico de Kioto?",
    );
    expect(reply).toMatch(/distinto de las paradas/i);
    expect(reply).not.toMatch(/elegiría «Kyoto National Museum»/);
  });

  it("Q6: lists thematic places from the search summary", () => {
    const reply = synthesizeFallbackReply(
      `${tripContext}\n${nearby}`,
      "Me interesa especialmente la historia de los samuráis y el período Sengoku. ¿Qué otros lugares debería visitar en Kioto relacionados con esta temática?",
    );
    expect(reply).toContain("Nijo Castle");
    expect(reply).not.toMatch(/ese lugar/i);
  });

  it("Q17: suggests samurai-related places without applying a removal", () => {
    const reply = synthesizeFallbackReply(
      `${tripContext}\n${nearby}`,
      "Quiero eliminar el Kyoto National Museum y sustituirlo por una visita relacionada con los samuráis. ¿Qué me recomendarías?",
    );
    expect(reply).toMatch(/Nijo Castle|Kodai-ji|Sanjusangen-do/);
    expect(reply).toMatch(/No aplico ningún cambio/i);
    expect(reply).not.toMatch(/he (?:quitado|eliminado)/i);
    expect(reply).not.toMatch(/ese lugar/i);
  });

  it("Q5: prefers the Wikipedia topic extract over trip context", () => {
    const facts = `${tripContext}\nTema «Período Sengoku» (Wikipedia): El período Sengoku fue una era de conflictos civiles en Japón.`;
    const reply = synthesizeFallbackReply(
      facts,
      "¿Qué acontecimientos históricos importantes sucedieron en Kioto durante el período Sengoku?",
    );
    expect(reply).toMatch(/Sengoku/);
    expect(reply).toMatch(/Wikipedia/);
    expect(reply).not.toMatch(/Itinerario actual/);
  });

  it("Q1-like: historical ask with a place Wikipedia extract is not refused", () => {
    const facts = [
      "Nombre: Kiyomizu-dera",
      "Categoría: templo",
      "Dirección: Kyoto, Japan",
      "Extracto de Wikipedia: Kiyomizu-dera es un templo budista situado en las colinas orientales de Kioto, famoso por su gran terraza de madera y su papel en la vida religiosa de la ciudad.",
    ].join("\n");
    const reply = synthesizeFallbackReply(
      facts,
      "¿Qué importancia histórica tiene Kiyomizu-dera dentro del budismo japonés y qué características arquitectónicas lo hacen especial?",
    );
    expect(reply).toMatch(/Kiyomizu-dera/);
    expect(reply).toMatch(/terraza|budista|Kioto/i);
    expect(reply).not.toMatch(/no he podido verificar/i);
  });

  it("juxtaposes topic extract and a named itinerary place extract", () => {
    const facts = [
      "Tema «Guerra de Ōnin» (Wikipedia): La guerra de Ōnin devastó Kioto al inicio del período Sengoku.",
      "Sobre Kiyomizu-dera: es un templo. Dirección: Kyoto, Japan. Kiyomizu-dera es un templo budista en las colinas orientales de Kioto, famoso por su terraza de madera. No tengo más datos verificados (historia, horarios u otros detalles) más allá de esto.",
    ].join("\n");
    const reply = synthesizeFallbackReply(
      facts,
      "¿Qué relación hay entre Kiyomizu-dera y la historia del período Sengoku en Kioto?",
    );
    expect(reply).toMatch(/Ōnin|Onin|Sengoku/i);
    expect(reply).toMatch(/Kiyomizu-dera/);
    expect(reply).toMatch(/itinerario/i);
  });

  it("Q5: refuses to answer encyclopedia asks with only trip context", () => {
    const reply = synthesizeFallbackReply(
      tripContext,
      "¿Qué acontecimientos históricos importantes sucedieron en Kioto durante el período Sengoku?",
    );
    expect(reply).toMatch(/no he podido verificar|fuente enciclop/i);
    expect(reply).not.toMatch(/Itinerario actual/);
  });

  it("Q7: encyclopedia miss with nearby places does not dump the itinerary", () => {
    const reply = synthesizeFallbackReply(
      `${tripContext}\n${nearby}`,
      "¿Qué platos tradicionales debería probar en Nishiki Market? Explícame su origen y características.",
    );
    expect(reply).toMatch(/no he podido verificar|fuente enciclop/i);
    expect(reply).not.toMatch(/Itinerario actual/);
    expect(reply).toMatch(/Kodai-ji|Sanjusangen-do|Nishiki|Kyoto/i);
  });

  it("Q5: encyclopedia miss does not become a thematic place list", () => {
    const reply = synthesizeFallbackReply(
      `${tripContext}\n${nearby}`,
      "¿Qué acontecimientos históricos importantes sucedieron en Kioto durante el período Sengoku?",
    );
    expect(reply).toMatch(/no he podido verificar|fuente enciclop/i);
    expect(reply).not.toMatch(/Lugares cercanos relacionados/);
    expect(reply).not.toMatch(/Itinerario actual/);
  });

  it("Q6: place-list asks still recommend nearby stops after a topic miss", () => {
    const reply = synthesizeFallbackReply(
      `${tripContext}\n${nearby}`,
      "Me interesa la historia de los samuráis y el período Sengoku. ¿Qué otros lugares debería visitar?",
    );
    expect(reply).toMatch(/Kodai-ji|Sanjusangen-do|relacionados/i);
    expect(reply).not.toMatch(/Itinerario actual/);
  });

  it("Q6: keeps topic extract and nearby places together", () => {
    const reply = synthesizeFallbackReply(
      `${tripContext}\nTema «Sengoku y samuráis en Kioto» (Wikipedia): El período Sengoku fue una era de conflictos entre clanes; Kioto sufrió la guerra de Ōnin.\n${nearby}`,
      "Me interesa la historia de los samuráis y el período Sengoku. ¿Qué otros lugares debería visitar?",
    );
    expect(reply).toMatch(/Sengoku|Ōnin|Onin/i);
    expect(reply).toMatch(/Kodai-ji|Sanjusangen-do|relacionados/i);
    expect(reply).not.toMatch(/Itinerario actual/);
  });

  it("Q8: recommends nearby temples excluding the anchor stop", () => {
    const reply = synthesizeFallbackReply(
      `${tripContext}\n${nearby}`,
      "¿Hay algún templo cerca de Kiyomizu-dera que merezca la pena visitar?",
    );
    expect(reply).toMatch(/Kodai-ji|Sanjusangen-do/);
    expect(reply).not.toMatch(/«Kiyomizu-dera»/);
  });

  it("does not collapse a place-search blob into the empty place reply", () => {
    const facts = `${tripContext}\n${nearby}\nSobre Kyoto National Museum: es un museo. Dirección: Kyoto, Japan.`;
    const reply = synthesizeFallbackReply(
      facts,
      "¿Qué otros lugares debería visitar?",
    );
    expect(reply).not.toBe(
      "No dispongo de información suficiente sobre ese lugar.",
    );
    expect(reply.length).toBeGreaterThan(40);
  });
});
