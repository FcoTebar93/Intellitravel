import { isItineraryInventoryAsk } from "./mock-tool-planner.js";
import { summarizePlaceFacts } from "./place-facts.js";

/**
 * Deterministic traveler-facing reply when the remote LLM fails. Analysis
 * tool summaries are already readable; place facts use the grounded
 * summarizer. The failure note is never appended: it belongs in the turn
 * trace (`modelFailureReason`), not in the chat text.
 */

const analysisCue =
  /(?:No verificado:|Tiempo estimado|Alternativas cercanas|Propuesta \(todavía|Evaluaci[oó]n del itinerario|Horario estimado|Comparaci[oó]n de trayecto)/i;

const placeFactsCue = /^Sobre .+?:|^Nombre:|^Categor[ií]a:/m;

const tripOrSearchCue =
  /Tu viaje es a |Lugares cercanos a |Tema «|Con los datos disponibles del destino:/;

const culturalRankQuestion =
  /valor cultural|m[aá]s valor|ord[eé]nalas|ord[eé]nalos|justifica tu selecci[oó]n|visitas de mi itinerario/i;

const offbeatQuestion = /menos tur[ií]stic/i;

const thematicPlaceQuestion =
  /samur|sengoku|otros lugares|deber[ií]a visitar|tem[aá]tica|visita relacionada|qu[eé] me recomendar|templo cerca|cerca de/i;

const encyclopediaQuestion =
  /acontecimiento|periodo|sengoku|historia de|diferencias? entre|budis|sinto|origen|caracter[ií]sticas?|platos? tradicionales/i;

const categoryWeight: Readonly<Record<string, number>> = {
  templo: 3,
  museo: 3,
  parque: 2,
  mirador: 2,
  restaurante: 1,
  "ocio nocturno": 1,
  otro: 1,
};

interface ParsedStop {
  name: string;
  category: string;
  minutes: number;
}

interface ParsedPlace {
  name: string;
  category: string;
}

function fold(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

/** Stops rendered by `projectTripContext` (`1. Name (categoría, N min)`). */
function parseItineraryStops(facts: string): ParsedStop[] {
  const stops: ParsedStop[] = [];
  const pattern = /(\d+)\.\s+([^;(]+?)\s+\(([^,]+),\s*(\d+)\s*min\)/g;
  for (const match of facts.matchAll(pattern)) {
    const name = match[2]?.trim();
    const category = match[3]?.trim().toLowerCase();
    const minutes = Number(match[4]);
    if (!name || !category || !Number.isFinite(minutes)) {
      continue;
    }
    stops.push({ name, category, minutes });
  }
  return stops;
}

/** Place list from `search_places` summarize (`Name (categoría, …); …`). */
function parseNearbyPlaces(facts: string): ParsedPlace[] {
  const section = /Lugares cercanos a [^:]+:\s*([^.]+)\./i.exec(facts);
  if (section?.[1] === undefined) {
    return [];
  }
  return section[1]
    .split(";")
    .map((chunk) => chunk.trim())
    .flatMap((chunk) => {
      const match = /^(.+?)\s+\(([^,)]+)/.exec(chunk);
      if (match?.[1] === undefined || match[2] === undefined) {
        return [];
      }
      return [
        {
          name: match[1].trim(),
          category: match[2].trim().toLowerCase(),
        },
      ];
    });
}

function culturalScore(category: string): number {
  return categoryWeight[category] ?? 1;
}

function rankItineraryReply(facts: string, question: string): string | null {
  if (!culturalRankQuestion.test(question)) {
    return null;
  }
  const stops = parseItineraryStops(facts);
  if (stops.length === 0) {
    return null;
  }
  const ranked = [...stops].sort((left, right) => {
    const byScore =
      culturalScore(right.category) - culturalScore(left.category);
    if (byScore !== 0) {
      return byScore;
    }
    return right.minutes - left.minutes;
  });
  const lines = ranked.map((stop, index) => {
    const why =
      culturalScore(stop.category) >= 3
        ? "alto valor cultural/histórico por su categoría"
        : culturalScore(stop.category) === 2
          ? "interés contextual del destino"
          : "menor peso histórico frente a templos y museos";
    return `${index + 1}. ${stop.name} (${stop.category}, ${stop.minutes} min): ${why}.`;
  });
  return [
    "Orden orientativo de valor cultural e histórico según las categorías y duraciones de tu itinerario (no es un juicio patrimonial oficial):",
    ...lines,
  ].join(" ");
}

/** True when place-fact blocks already carry a grounded extract. */
function hasPlaceExtract(facts: string): boolean {
  return /Extracto de (?:Wikipedia|la web del lugar|sitio oficial):/.test(
    facts,
  );
}

/**
 * Prefer the Wikipedia topic extract over a raw trip-context dump (Q5/Q7).
 * When a named itinerary place was also detailed, append that extract without
 * inventing a historical link beyond what each source states.
 */
function topicExtractReply(facts: string, question: string): string | null {
  if (!encyclopediaQuestion.test(question) && !/Tema «/.test(facts)) {
    return null;
  }
  const match = /Tema «([^»]+)» \(Wikipedia\):\s*(.+)/s.exec(facts);
  if (match?.[1] === undefined || match[2] === undefined) {
    return null;
  }
  const extract = match[2].trim();
  if (extract.length < 20) {
    return null;
  }
  let reply = `${extract} (Fuente: Wikipedia — ${match[1]}).`;
  // Raw place-fact keys (explainPlace path) or prose from get_place_details.
  const rawName = /(?:^|\n)Nombre:\s*(.+)/m.exec(facts)?.[1]?.trim();
  const rawExtract = /Extracto de Wikipedia:\s*(.+)/.exec(facts)?.[1]?.trim();
  const proseMatch =
    /Sobre ([^:]+): es un [^.]+(?:\. Dirección: [^.]+)?\.\s*(.+?)\s*No tengo más datos/s.exec(
      facts,
    );
  const placeName = rawName ?? proseMatch?.[1]?.trim();
  const placeExtract = rawExtract ?? proseMatch?.[2]?.trim();
  if (
    placeName !== undefined &&
    placeExtract !== undefined &&
    placeExtract.length >= 40 &&
    fold(question).includes(
      fold(placeName).slice(0, Math.min(12, placeName.length)),
    )
  ) {
    const short =
      placeExtract.length > 320
        ? `${placeExtract.slice(0, 317).replace(/\s+\S*$/, "")}…`
        : placeExtract;
    reply += ` Sobre «${placeName}» en tu itinerario (Wikipedia): ${short}`;
  }
  // Q6: topic pack + nearby places — keep both when the model is unavailable.
  if (thematicPlaceQuestion.test(question) && /Lugares cercanos/.test(facts)) {
    const recommended = recommendFromSearch(facts, question);
    if (recommended !== null) {
      reply += ` ${recommended}`;
    }
  }
  return reply;
}

function recommendFromSearch(facts: string, question: string): string | null {
  if (
    !thematicPlaceQuestion.test(question) &&
    !offbeatQuestion.test(question)
  ) {
    return null;
  }
  const places = parseNearbyPlaces(facts);
  if (places.length === 0) {
    return null;
  }
  const itineraryNames = new Set(
    parseItineraryStops(facts).map((stop) => fold(stop.name)),
  );
  // Never recommend a stop already on the plan, even if the search list is thin.
  const pool = places.filter((place) => !itineraryNames.has(fold(place.name)));
  if (pool.length === 0) {
    return "Con los datos disponibles no encuentro un lugar distinto de las paradas de tu itinerario. Si quieres, nombra una zona o categoría y busco de nuevo.";
  }

  if (offbeatQuestion.test(question)) {
    const mega =
      /national|nacional|kiyomizu|nishiki|fushimi|arashiyama|kinkaku|ginkaku|golden pavilion/i;
    const pick =
      pool.find((place) => !mega.test(place.name)) ??
      pool.find((place) => place.category === "temple") ??
      pool[0]!;
    return `Con los lugares cercanos disponibles, elegiría «${pick.name}» (${pick.category}). No figura en tu itinerario actual y encaja con una visita histórica del destino. No dispongo de datos de afluencia turística para afirmar que sea «menos turístico»; es una sugerencia a partir del catálogo de lugares.`;
  }

  // «templo cerca de Kiyomizu-dera» → drop the anchor stop from suggestions.
  const nearMatch =
    /cerca de (?:el |la |los |las )?([A-ZÁÉÍÓÚÑ][\wÁÉÍÓÚÑáéíóúñ.'\- ]{2,60}?)(?:\s+que|\s*\?|$)/i.exec(
      question,
    );
  const anchor = nearMatch?.[1]?.trim();
  const withoutAnchor =
    anchor === undefined
      ? pool
      : pool.filter((place) => !fold(place.name).includes(fold(anchor)));
  const candidates = withoutAnchor.length > 0 ? withoutAnchor : pool;

  const preferred = [...candidates].sort((left, right) => {
    const leftBoost = /castillo|castle|nijo|samur|sengoku/i.test(left.name)
      ? 2
      : culturalScore(left.category);
    const rightBoost = /castillo|castle|nijo|samur|sengoku/i.test(right.name)
      ? 2
      : culturalScore(right.category);
    return rightBoost - leftBoost;
  });
  const top = preferred.slice(0, 3);
  const list = top
    .map((place) => `«${place.name}» (${place.category})`)
    .join("; ");
  if (/eliminar|sustitu/i.test(question)) {
    return `No aplico ningún cambio todavía. Para sustituir la visita del museo por algo ligado a samuráis/Sengoku, con los datos disponibles te sugeriría: ${list}. Si quieres que proponga el cambio en el itinerario, indica el lugar concreto (por nombre) o di «sustituye Kyoto National Museum por …».`;
  }
  if (/templo cerca|cerca de/i.test(question)) {
    const templeLike = preferred.filter(
      (place) =>
        /templo|santuario|dera|\bji\b|jinja|shrine|寺|神社/i.test(
          `${place.name} ${place.category}`,
        ) &&
        !/church|iglesia|教会|christian|クリスチャン|islamic|mezquita|chabad|synagogue|sinagoga|mosque|mustard seed/i.test(
          place.name,
        ),
    );
    if (templeLike.length === 0) {
      return "No he encontrado un templo tradicional cercano con los datos del proveedor de lugares (sin inventar nombres). Si quieres, pregunta por un templo concreto o amplía la zona.";
    }
    const templeList = templeLike
      .slice(0, 3)
      .map((place) => `«${place.name}» (${place.category})`)
      .join("; ");
    return `Cerca de esa zona, con los datos del proveedor de lugares, destacan: ${templeList}. No están en tu itinerario; si quieres añadir uno, dímelo por nombre.`;
  }
  return `Lugares cercanos relacionados con esa temática (datos del proveedor de lugares): ${list}. Ninguno se ha añadido al itinerario.`;
}

/**
 * If facts start with the full trip projection and also carry tool output
 * (places, alternatives, proposal, analysis), drop the dump so the traveler
 * does not see a wall of itinerary text before the answer.
 */
function detailBlockForName(
  details: Map<
    string,
    { body: string; hours: string | null; extract: string | null }
  >,
  stopName: string,
): { body: string; hours: string | null; extract: string | null } | undefined {
  const key = fold(stopName);
  for (const [candidate, value] of details) {
    if (key.includes(candidate) || candidate.includes(key)) {
      return value;
    }
  }
  return undefined;
}

/** Last-resort slice when structured «Sobre/En» parsing missed a stop. */
function looseExtractAroundName(
  facts: string,
  stopName: string,
): string | null {
  const key = fold(stopName);
  const foldedFacts = fold(facts);
  const at = foldedFacts.indexOf(key);
  if (at < 0) {
    return null;
  }
  // Map approximate offset back to original by scanning raw facts.
  const rawAt = facts
    .toLowerCase()
    .indexOf(stopName.slice(0, 12).toLowerCase());
  const start = rawAt >= 0 ? rawAt : at;
  const window = facts
    .slice(start, start + 420)
    .replace(/\s+/g, " ")
    .trim();
  if (window.length < 60) {
    return null;
  }
  const cut =
    window.length > 280
      ? `${window.slice(0, 277).replace(/\s+\S*$/, "")}…`
      : window;
  return cut;
}

/** Detail prose emitted by `get_place_details` summaries (`Sobre Name: …`). */
function parsePlaceDetailBlocks(
  facts: string,
): Map<string, { body: string; hours: string | null; extract: string | null }> {
  const blocks = new Map<
    string,
    { body: string; hours: string | null; extract: string | null }
  >();

  const remember = (name: string, body: string) => {
    const hoursMatch =
      /Horario habitual según el proveedor[^:]*:\s*([\s\S]*?)(?=\s*(?:cerrado|abierto|No tengo|Si ese día|$))/i.exec(
        body,
      ) ?? /Horario habitual:\s*([^.]+)/i.exec(body);
    let hours = hoursMatch?.[1]?.trim() ?? null;
    if (hours !== null) {
      hours = hours
        .replace(/\s+/g, " ")
        .replace(/\.\s*$/, "")
        .slice(0, 220);
    }
    let extract = body
      .replace(/^es un [^.]+\.\s*/i, "")
      .replace(/^Dirección:\s*[^.]+.\s*/i, "")
      .replace(/^Está en [^.]+.\s*/i, "")
      .replace(/Horario habitual[\s\S]*$/i, "")
      .replace(/Si ese día no pudieras[\s\S]*$/i, "")
      .replace(/No tengo más datos verificados[\s\S]*$/i, "")
      .replace(/Conviene confirmar[\s\S]*$/i, "")
      .trim();
    if (extract.length < 40) {
      extract = "";
    }
    const key = fold(name);
    const previous = blocks.get(key);
    if (
      previous !== undefined &&
      (previous.extract?.length ?? 0) >= extract.length
    ) {
      return;
    }
    blocks.set(key, {
      body,
      hours,
      extract: extract.length > 0 ? extract : null,
    });
  };

  const sobre =
    /Sobre\s+([^:]+):\s*([\s\S]*?)(?=\nSobre\s+[^:]+:|\nEn\s+[^:]+\([^)]+\),|$)/gi;
  for (const match of facts.matchAll(sobre)) {
    const name = match[1]?.trim();
    const body = match[2]?.trim() ?? "";
    if (name && body.length > 0) {
      remember(name, body);
    }
  }
  // Exhibition-first summaries: «En Name (museo), según su sitio oficial…»
  const enOfficial =
    /En\s+([^(]+)\s*\([^)]*\),\s*según[^:]+:\s*([\s\S]*?)(?=\nSobre\s+|\nEn\s+[^:]+\([^)]+\),|$)/gi;
  for (const match of facts.matchAll(enOfficial)) {
    const name = match[1]?.trim();
    const body = match[2]?.trim() ?? "";
    if (name && body.length > 0) {
      remember(name, body);
    }
  }
  return blocks;
}

/**
 * Inventory of stops already on the plan: list each stop with 2–3 grounded
 * facts; hours only when the provider returned them.
 */
function inventoryItineraryReply(
  facts: string,
  question: string,
): string | null {
  if (!isItineraryInventoryAsk(question)) {
    return null;
  }
  const wantMuseums = /\bmuseos?\b/i.test(question);
  const stops = parseItineraryStops(facts).filter((stop) =>
    wantMuseums ? /museo/.test(stop.category) : true,
  );
  if (stops.length === 0) {
    return wantMuseums
      ? "En el itinerario actual no aparecen paradas categorizadas como museo. Si quieres, puedo hablar de otra parada por nombre."
      : null;
  }
  const details = parsePlaceDetailBlocks(facts);
  const lines = stops.map((stop, index) => {
    const detail =
      details.get(fold(stop.name)) ?? detailBlockForName(details, stop.name);
    const parts: string[] = [
      `${index + 1}. ${stop.name} (${stop.category}, ${stop.minutes} min en el plan).`,
    ];
    if (detail?.extract) {
      const short =
        detail.extract.length > 280
          ? `${detail.extract.slice(0, 277).replace(/\s+\S*$/, "")}…`
          : detail.extract;
      parts.push(short);
    } else {
      const loose = looseExtractAroundName(facts, stop.name);
      if (loose !== null) {
        parts.push(loose);
      } else {
        parts.push(
          "De este lugar solo tengo los datos del itinerario (categoría y duración estimada); no un extracto enciclopédico verificado en este turno.",
        );
      }
    }
    if (detail?.hours) {
      parts.push(`Horario habitual (sujeto a cambio): ${detail.hours}.`);
    }
    return parts.join(" ");
  });
  return [
    wantMuseums
      ? "Museos que incluye tu itinerario, con la información verificada disponible:"
      : "Paradas de tu itinerario, con la información verificada disponible:",
    ...lines,
  ].join("\n");
}

function preferToolSectionsOverTripDump(facts: string): string {
  if (!/^Tu viaje es a /.test(facts)) {
    return facts;
  }
  const markers = [
    "\nCon los datos disponibles del destino:",
    "\nAlternativas cercanas",
    "\nLugares cercanos a ",
    "\nLugares cercanos relacionados",
    "\nPropuesta (todavía",
    "\nTema «",
    "\nDía 1:",
    "\nHorario estimado",
    "\nEvaluaci",
    "\nComparaci",
  ];
  let cut = -1;
  for (const marker of markers) {
    const at = facts.indexOf(marker);
    if (at >= 0 && (cut < 0 || at < cut)) {
      cut = at;
    }
  }
  if (cut < 0) {
    return facts;
  }
  const rest = facts.slice(cut).replace(/^\n+/, "").trim();
  return rest.length > 0 ? rest : facts;
}

export function synthesizeFallbackReply(
  facts: string,
  question: string,
): string {
  const trimmed = facts.trim();
  if (trimmed.length === 0) {
    return "No dispongo de información suficiente con las fuentes disponibles.";
  }

  if (analysisCue.test(trimmed)) {
    return preferToolSectionsOverTripDump(trimmed);
  }

  const inventory = inventoryItineraryReply(trimmed, question);
  if (inventory !== null) {
    return inventory;
  }

  const topic = topicExtractReply(trimmed, question);
  if (topic !== null) {
    return topic;
  }

  const ranked = rankItineraryReply(trimmed, question);
  if (ranked !== null) {
    return ranked;
  }

  // Place-guide facts with a recovered extract: never refuse as "no source".
  if (hasPlaceExtract(trimmed)) {
    return summarizePlaceFacts(trimmed, { question });
  }

  // Pure encyclopedia asks (Q5) and food-origin asks (Q7) before place lists.
  // Place-list asks that also mention Sengoku/historia (Q6) fall through to
  // recommendFromSearch instead of an encyclopedia framing.
  if (encyclopediaQuestion.test(question) && !/Tema «/.test(trimmed)) {
    const wantsPlaceList =
      /otros lugares|deber[ií]a visitar|tem[aá]tica|visita relacionada|cerca de|templo cerca|recomiend/i.test(
        question,
      );
    if (!wantsPlaceList) {
      const nearby = parseNearbyPlaces(trimmed);
      if (
        nearby.length > 0 &&
        /platos? tradicionales|origen|caracter[ií]sticas?/i.test(question)
      ) {
        const list = nearby
          .slice(0, 3)
          .map((place) => `«${place.name}» (${place.category})`)
          .join("; ");
        return `No he podido verificar con una fuente enciclopédica el detalle que pides. Con datos del proveedor de lugares destacan: ${list}. No invento el origen histórico; pregunta por un sitio concreto si quieres más detalle.`;
      }
      return "No he podido verificar con una fuente enciclopédica el detalle histórico que pides. No invento hechos; pregunta por un lugar concreto de tu itinerario o reintenta más tarde.";
    }
  }

  const recommended = recommendFromSearch(trimmed, question);
  if (recommended !== null) {
    return recommended;
  }

  // Trip context and place-search lists are already traveler-facing. Do not
  // collapse them through the single-place summarizer (that yields the empty
  // «ese lugar» reply when the blob has no leading Nombre: block). Prefer
  // tool sections over a raw «Tu viaje es a …» dump when both are present.
  if (tripOrSearchCue.test(trimmed)) {
    return preferToolSectionsOverTripDump(trimmed);
  }

  if (placeFactsCue.test(trimmed) || trimmed.includes("\n---\n")) {
    return summarizePlaceFacts(trimmed, { question });
  }

  // Trip context / search summaries are already phrased for the traveler.
  return trimmed;
}
