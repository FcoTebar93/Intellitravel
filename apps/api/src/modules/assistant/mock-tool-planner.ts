import type { PlaceCategory } from "@intellitravel/contracts";
import type { AgentStep, PlanToolStepInput } from "./agent-step.js";

/**
 * Deterministic tool selection for `MockLanguageModel` (no network, no keys).
 * Keyword heuristics stand in for a model: they only choose between the
 * allowlisted tools and never invent ids, URLs or coordinates.
 */

const itineraryTopic =
  /itinerari|parada|visita|trayecto|recorrido|manana|tarde|duracion|cuanto tiempo|cuanto dura/;

const topicCategories: ReadonlyArray<{
  pattern: RegExp;
  categories: PlaceCategory[];
}> = [
  {
    pattern:
      /gastronom|\bcomer\b|comida|restaurante|cenar|almorzar|desayun|plato|ramen|sushi|tapas|cocina|mercado/,
    categories: ["restaurant"],
  },
  {
    pattern:
      /sengoku|histori|samurai|castillo|periodo|epoca|\bera\b|cultur|\barte\b|museo|exposicion/,
    // viewpoint → Google tourist_attraction often includes castles (Nijō).
    categories: ["museum", "temple", "viewpoint"],
  },
  {
    pattern: /templo|santuario|budis|sinto|shinto|religio/,
    categories: ["temple"],
  },
  {
    pattern: /parque|naturaleza|jardin|paseo/,
    categories: ["park"],
  },
  {
    pattern: /mirador|vistas|atardecer|panoram/,
    categories: ["viewpoint"],
  },
  {
    pattern: /noche|nocturn|copas|\bbar\b|nightlife/,
    categories: ["nightlife"],
  },
];

const recommendationTopic =
  /recomiend|recomendaci|sugier|sugerenc|que hacer|que ver|imprescindible|merece la pena|curiosidad/;

function fold(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function categoriesFor(text: string): PlaceCategory[] | null {
  // Explicit temple/shrine asks must not pick up museum from «histórica».
  if (/\b(?:templo|santuario)\b/.test(text) && !/\bmuseo\b/.test(text)) {
    return ["temple"];
  }
  const found: PlaceCategory[] = [];
  for (const topic of topicCategories) {
    if (topic.pattern.test(text)) {
      for (const category of topic.categories) {
        if (!found.includes(category)) {
          found.push(category);
        }
      }
    }
  }
  if (found.length > 0) {
    return found.slice(0, 4);
  }
  return recommendationTopic.test(text) ? [] : null;
}

/** Rain or another restriction that calls for alternatives (never an automatic apply). */
const restrictionTopic =
  /llueve|lluvia|llover|lloviendo|mal tiempo|tormenta|bajo techo|cubiert|indoor|plan b/;
/** Time questions that include travel between stops. */
const durationTopic =
  /desplazamiento|trayecto|cuanto tiempo|tiempo total|cuantas horas|cuantos minutos|duracion(?:es)?\b|realista|jornada|agotador|apretad|cargad|sobrecarg/;
const evaluateTopic =
  /\b(?:revisa|revisar|evalua|evaluar|comprueba|comprobar|verifica|verificar|analiza|analizar|valida|validar|review|evaluate|check)\b/;
const orderTopic =
  /\borden\b|al reves|invert|antes (?:de|que)|despues|primero|reorden|intercambi|en vez de ir|tiene sentido visitar|cambiar el orden/;
/** Narrative / encyclopedia topics better served by Wikipedia than a place list. */
const encyclopediaTopic =
  /\b(?:acontecimiento|periodo|sengoku|historia de|diferencias? entre|budis|sinto|origen|caracteristicas?(?: de)?|que es el|platos? tradicionales)\b/;
const placeListTopic =
  /\b(?:lugares?|lugar|visitar|visita|cerca|cercan\w*|recomiend|deberia visitar|templo cerca|otros lugares|menos turistic)\b/;
/** Food / dish origin questions: Wikipedia topic beats a restaurant POI list. */
const foodEncyclopediaTopic =
  /\b(?:platos? tradicionales|origen|caracteristicas|gastronom)\b/;
/** Rank or justify stops already on the itinerary (no new place search). */
const itineraryRankTopic =
  /\b(?:valor cultural|mas valor|ordena(?:las|los)?|ordenalas|ordenalos|justifica tu seleccion|visitas de mi itinerario)\b/;
/**
 * Inventory of stops already on the plan («qué museos incluye mi itinerario»).
 * Must use trip context / place details — never a fresh search_places dump.
 */
/** Exported for the general-question fact composer (keep trip context). */
export function isItineraryInventoryAsk(text: string): boolean {
  const folded = fold(text);
  if (!/\b(?:itinerario|itinerary|mi plan)\b/.test(folded)) {
    return false;
  }
  // Reviews, timings and cultural rankings are not inventory dumps.
  if (
    evaluateTopic.test(folded) ||
    durationTopic.test(folded) ||
    itineraryRankTopic.test(folded) ||
    orderTopic.test(folded)
  ) {
    return false;
  }
  // «qué museos incluye…» / «lista las paradas…»
  if (/\bmuseos?\b/.test(folded)) {
    return true;
  }
  return (
    /\b(?:que|cual(?:es)?|what|which|lista|muestrame|dime)\b/.test(folded) &&
    /\b(?:paradas?|visitas?|stops?|incluye)\b/.test(folded)
  );
}

/** Stops to open after trip context for an inventory ask (museums first). */
function inventoryPlaceIds(
  question: string,
  knownPlaces: PlanToolStepInput["knownPlaces"],
): string[] {
  if (knownPlaces === undefined || knownPlaces.length === 0) {
    return [];
  }
  const wantMuseums = /\bmuseo|\bmuseum/.test(question);
  const matched = knownPlaces.filter((place) => {
    const name = fold(place.name);
    if (wantMuseums) {
      return (
        place.category === "museum" || /museo|museum|manga/.test(name)
      );
    }
    return true;
  });
  return (matched.length > 0 ? matched : knownPlaces).map((place) => place.id);
}

/**
 * Recommendation lists: keep the search result, do not open the first place
 * (which would collapse the reply into a single place guide).
 */
const listRecommendationTopic =
  /\b(?:otros lugares|deberia visitar|menos turistic\w*|que me recomend\w*|recomiendame|recomendarme|visita relacionada|relacionad[oa]s? con esta tematica|tematica|templo cerca|cerca de)\b/;
/** Advisory «elimina X / sustituye por tema» → search then propose, never apply. */
const replacementAdviceTopic =
  /\b(?:eliminar|elimina|sustituir|sustituye|sustituirlo|reemplazar)\b.*\b(?:recomend|sugier|visita relacionada|samur|sengoku)\b|\b(?:recomend|sugier)\b.*\b(?:eliminar|sustitu)/;

const clockPatterns: readonly RegExp[] = [
  /\b([01]?\d|2[0-3])[:.h]([0-5]\d)\b/,
  /\b(?:a|desde|sobre|hacia) las? ([01]?\d|2[0-3])\b/,
  /\b([01]?\d|2[0-3]) ?(?:h|horas)\b/,
];

/** `HH:MM` from phrases such as «a las 9», «9:30», «9h»; null when none. */
function clockTimeIn(text: string): string | null {
  for (const pattern of clockPatterns) {
    const match = pattern.exec(text);
    if (match?.[1] === undefined) {
      continue;
    }
    let hours = Number(match[1]);
    const minutes = match[2] ?? "00";
    if (/\b(?:pm|de la tarde|de la noche)\b/.test(text) && hours < 12) {
      hours += 12;
    }
    return `${String(hours).padStart(2, "0")}:${minutes}`;
  }
  return null;
}

function dayNumberIn(text: string): number | null {
  const match = /\b(?:dia|day) ?([1-7])\b/.exec(text);
  return match?.[1] === undefined ? null : Number(match[1]);
}

/** «paradas 1 y 3» → [1, 3]; the first two stops when none are named. */
function stopPositionsIn(text: string): [number, number] {
  const match =
    /\b(?:paradas?|stops?|entre) (?:la |las )?([1-8]) (?:y|and|con|a) (?:la |las )?([1-8])\b/.exec(
      text,
    );
  return match?.[1] !== undefined && match[2] !== undefined
    ? [Number(match[1]), Number(match[2])]
    : [1, 2];
}

interface AlternativesData {
  candidates: string[];
  replaceable: Array<{ dayNumber: number; position: number }>;
}

/** Narrows the validated `search_alternatives` output the registry hands to the planner. */
function alternativesIn(data: unknown): AlternativesData | null {
  if (typeof data !== "object" || data === null) {
    return null;
  }
  const candidates: unknown = "candidates" in data ? data.candidates : null;
  const replaceable: unknown =
    "replaceableStops" in data ? data.replaceableStops : null;
  if (!Array.isArray(candidates) || !Array.isArray(replaceable)) {
    return null;
  }
  const ids = candidates.flatMap((entry: unknown) =>
    typeof entry === "object" &&
    entry !== null &&
    "id" in entry &&
    typeof entry.id === "string"
      ? [entry.id]
      : [],
  );
  const stops = replaceable.flatMap((entry: unknown) =>
    typeof entry === "object" &&
    entry !== null &&
    "dayNumber" in entry &&
    "position" in entry &&
    typeof entry.dayNumber === "number" &&
    typeof entry.position === "number"
      ? [{ dayNumber: entry.dayNumber, position: entry.position }]
      : [],
  );
  return { candidates: ids, replaceable: stops };
}

/** Replaces up to two outdoor stops with the best new alternatives; nothing is applied. */
function proposeFromAlternatives(data: unknown): AgentStep {
  const found = alternativesIn(data);
  if (found === null) {
    return { kind: "final" };
  }
  const changes = found.replaceable
    .slice(0, Math.min(2, found.candidates.length))
    .flatMap((stop, index) => {
      const withPlaceId = found.candidates[index];
      return withPlaceId === undefined
        ? []
        : [
            {
              action: "replace",
              dayNumber: stop.dayNumber,
              position: stop.position,
              withPlaceId,
            },
          ];
    });
  return changes.length === 0
    ? { kind: "final" }
    : {
        kind: "tool",
        tool: "propose_itinerary_changes",
        arguments: { changes },
      };
}

function firstSearchedPlaceId(data: unknown): string | null {
  return placeIdsFromSearch(data)[0] ?? null;
}

/** Match a known itinerary/catalog place named in the traveler question. */
function namedKnownPlaceId(
  question: string,
  knownPlaces: PlanToolStepInput["knownPlaces"],
): string | null {
  if (knownPlaces === undefined || knownPlaces.length === 0) {
    return null;
  }
  const foldedQuestion = fold(question);
  let best: { id: string; length: number } | null = null;
  for (const place of knownPlaces) {
    const foldedName = fold(place.name);
    const token = foldedName.split(/[\s-]+/)[0] ?? "";
    const hit =
      (foldedName.length >= 4 && foldedQuestion.includes(foldedName)) ||
      (token.length >= 5 && foldedQuestion.includes(token));
    if (!hit) {
      continue;
    }
    if (best === null || foldedName.length > best.length) {
      best = { id: place.id, length: foldedName.length };
    }
  }
  return best?.id ?? null;
}

function placeIdsFromSearch(data: unknown): string[] {
  if (typeof data !== "object" || data === null || !("places" in data)) {
    return [];
  }
  const places: unknown = data.places;
  if (!Array.isArray(places)) {
    return [];
  }
  return places.flatMap((entry: unknown) => {
    if (typeof entry !== "object" || entry === null || !("id" in entry)) {
      return [];
    }
    return typeof entry.id === "string" ? [entry.id] : [];
  });
}

/** Prefer castle/samurai-sounding names when proposing a thematic replacement. */
function preferredReplacementPlaceId(data: unknown): string | null {
  if (typeof data !== "object" || data === null || !("places" in data)) {
    return null;
  }
  const places: unknown = data.places;
  if (!Array.isArray(places)) {
    return null;
  }
  const scored = places.flatMap((entry: unknown) => {
    if (
      typeof entry !== "object" ||
      entry === null ||
      !("id" in entry) ||
      typeof entry.id !== "string"
    ) {
      return [];
    }
    const name =
      "name" in entry && typeof entry.name === "string" ? fold(entry.name) : "";
    const boost = /castillo|castle|nijo|samur|sengoku/.test(name) ? 2 : 0;
    return [{ id: entry.id, boost }];
  });
  scored.sort((left, right) => right.boost - left.boost);
  return scored[0]?.id ?? null;
}

export function planMockToolStep(input: PlanToolStepInput): AgentStep {
  if (input.remainingToolCalls <= 0) {
    return { kind: "final" };
  }

  const alternatives = input.observations.find(
    (observation) =>
      observation.tool === "search_alternatives" && observation.ok,
  );
  const proposed = input.observations.some(
    (observation) => observation.tool === "propose_itinerary_changes",
  );
  if (alternatives && !proposed) {
    return proposeFromAlternatives(alternatives.data);
  }

  const searched = input.observations.find(
    (observation) => observation.tool === "search_places" && observation.ok,
  );
  const detailed = input.observations.some(
    (observation) => observation.tool === "get_place_details",
  );
  const questionFolded = fold(input.question);
  // Q17-like: after searching replacements, propose (never apply) using the
  // first stop of day 1 as the named removal target when the wording matches.
  if (
    searched &&
    !proposed &&
    input.hasItinerary &&
    replacementAdviceTopic.test(questionFolded)
  ) {
    const withPlaceId = preferredReplacementPlaceId(searched.data);
    if (withPlaceId !== null) {
      return {
        kind: "tool",
        tool: "propose_itinerary_changes",
        arguments: {
          changes: [
            {
              action: "replace",
              dayNumber: 1,
              position: 1,
              withPlaceId,
            },
          ],
        },
      };
    }
  }
  if (searched && !detailed && !listRecommendationTopic.test(questionFolded)) {
    const placeId = firstSearchedPlaceId(searched.data);
    return placeId === null
      ? { kind: "final" }
      : { kind: "tool", tool: "get_place_details", arguments: { placeId } };
  }
  const topicOk = input.observations.find(
    (observation) => observation.tool === "search_topic" && observation.ok,
  );
  // Encyclopedia ask that names an itinerary stop: open that place after the
  // topic extract so synthesis can juxtapose both (no invented link).
  // Skip for Q6/Q17-style place lists or replacement advice — those need
  // search_places, not a deeper guide of the stop being replaced.
  if (topicOk && !detailed) {
    const namedId = namedKnownPlaceId(input.question, input.knownPlaces);
    const skipNamedDetails =
      replacementAdviceTopic.test(questionFolded) ||
      (/\b(?:sengoku|samur)/.test(questionFolded) &&
        placeListTopic.test(questionFolded));
    if (namedId !== null && !skipNamedDetails) {
      return {
        kind: "tool",
        tool: "get_place_details",
        arguments: { placeId: namedId },
      };
    }
  }

  // Q3-like inventory: must run before the observations short-circuit below,
  // so get_trip_context can be followed by get_place_details on plan stops.
  if (input.hasItinerary && isItineraryInventoryAsk(questionFolded)) {
    if (!input.contextProvided) {
      const contextDone = input.observations.some(
        (observation) => observation.tool === "get_trip_context",
      );
      if (!contextDone) {
        return { kind: "tool", tool: "get_trip_context", arguments: {} };
      }
    }
    const opened = new Set(
      input.observations.flatMap((observation) => {
        if (
          observation.tool !== "get_place_details" ||
          typeof observation.arguments !== "object" ||
          observation.arguments === null ||
          !("placeId" in observation.arguments) ||
          typeof observation.arguments.placeId !== "string"
        ) {
          return [];
        }
        return [observation.arguments.placeId];
      }),
    );
    const nextId = inventoryPlaceIds(questionFolded, input.knownPlaces).find(
      (placeId) => !opened.has(placeId),
    );
    if (nextId !== undefined) {
      return {
        kind: "tool",
        tool: "get_place_details",
        arguments: { placeId: nextId },
      };
    }
    return { kind: "final" };
  }

  // Religion / dish / Sengoku / pure history: trip KB then Wikipedia, even
  // when the KB returns a weak hit (FTS noise must not skip encyclopedia).
  const forceTopicFirst =
    foodEncyclopediaTopic.test(questionFolded) ||
    /\b(?:diferencias? entre|budis|sinto|shinto)/.test(questionFolded) ||
    (/\b(?:sengoku|samur)/.test(questionFolded) &&
      !replacementAdviceTopic.test(questionFolded)) ||
    (encyclopediaTopic.test(questionFolded) &&
      !placeListTopic.test(questionFolded));

  // Trip KB miss or hit → still call search_topic when the ask needs a
  // verified encyclopedia extract (Q1/Q4/Q5).
  const onlyKnowledge =
    input.observations.length === 1 &&
    input.observations[0]?.tool === "search_trip_knowledge";
  if (onlyKnowledge && forceTopicFirst) {
    return {
      kind: "tool",
      tool: "search_topic",
      arguments: { query: topicQueryFrom(input.question) },
    };
  }

  // A lone failed `search_topic` may fall through for food/place-list asks
  // (Q7). Pure encyclopedia history (Q5) must stop here so we do not invent
  // a museum dump as a fake answer.
  const onlyFailedTopic =
    input.observations.length === 1 &&
    input.observations[0]?.tool === "search_topic" &&
    input.observations[0]?.ok === false;
  if (onlyFailedTopic) {
    const pureEncyclopedia =
      encyclopediaTopic.test(questionFolded) &&
      !placeListTopic.test(questionFolded) &&
      !foodEncyclopediaTopic.test(questionFolded);
    if (pureEncyclopedia) {
      return { kind: "final" };
    }
  } else if (input.observations.length > 0) {
    // Q4: after religion topic, still list nearby temples/shrines.
    // Q6: after Sengoku/samurai pack, still list castles/museums/temples.
    // Allow trip-KB miss → search_topic hit (two observations).
    const onlyTopicOk =
      (input.observations.length === 1 &&
        input.observations[0]?.tool === "search_topic" &&
        input.observations[0]?.ok === true) ||
      (input.observations.length === 2 &&
        input.observations[0]?.tool === "search_trip_knowledge" &&
        input.observations[1]?.tool === "search_topic" &&
        input.observations[1]?.ok === true);
    if (
      onlyTopicOk &&
      /\b(?:diferencias? entre|budis|sinto|shinto)/.test(questionFolded) &&
      /\b(?:lugar|lugares|cerca|cercan\w*|itinerario|paradas?)\b/.test(
        questionFolded,
      )
    ) {
      return {
        kind: "tool",
        tool: "search_places",
        arguments: { categories: ["temple"], limit: 5 },
      };
    }
    if (
      onlyTopicOk &&
      /\b(?:sengoku|samur)/.test(questionFolded) &&
      placeListTopic.test(questionFolded)
    ) {
      return {
        kind: "tool",
        tool: "search_places",
        arguments: {
          categories: ["museum", "temple", "viewpoint"],
          limit: 5,
        },
      };
    }
    return { kind: "final" };
  }

  const text = questionFolded;
  if (input.hasItinerary) {
    const dayNumber = dayNumberIn(text);
    const day = dayNumber === null ? {} : { dayNumber };

    if (restrictionTopic.test(text)) {
      return {
        kind: "tool",
        tool: "search_alternatives",
        arguments: { indoor: true, limit: 5, ...day },
      };
    }
    const startTime = clockTimeIn(text);
    if (startTime !== null) {
      return {
        kind: "tool",
        tool: "calculate_day_schedule",
        arguments: { startTime, ...day },
      };
    }
    // Cultural ranking of current stops: use the injected trip context.
    if (itineraryRankTopic.test(text)) {
      return input.contextProvided
        ? { kind: "final" }
        : { kind: "tool", tool: "get_trip_context", arguments: {} };
    }
    if (orderTopic.test(text)) {
      const [positionA, positionB] = stopPositionsIn(text);
      return {
        kind: "tool",
        tool: "get_route",
        arguments: { dayNumber: dayNumber ?? 1, positionA, positionB },
      };
    }
    if (durationTopic.test(text) || evaluateTopic.test(text)) {
      return {
        kind: "tool",
        tool: "evaluate_itinerary",
        arguments: { ...day },
      };
    }
  }

  if (!input.contextProvided && itineraryTopic.test(text)) {
    return { kind: "tool", tool: "get_trip_context", arguments: {} };
  }

  const knowledgeDone = input.observations.some(
    (observation) => observation.tool === "search_trip_knowledge",
  );
  const topicDone = input.observations.some(
    (observation) => observation.tool === "search_topic",
  );
  // Religion / dish / Sengoku-samurai / pure history: trip KB then Wikipedia,
  // even when the question also asks for nearby places (Q4/Q6/Q7).
  // Q17 replacement advice stays on search_places → propose (no topic first).
  if (!knowledgeDone && forceTopicFirst) {
    return {
      kind: "tool",
      tool: "search_trip_knowledge",
      arguments: { query: topicQueryFrom(input.question) },
    };
  }
  if (knowledgeDone && !topicDone && forceTopicFirst) {
    return {
      kind: "tool",
      tool: "search_topic",
      arguments: { query: topicQueryFrom(input.question) },
    };
  }

  // Nearby / thematic place lists (any category). Origin coords are resolved
  // in `search_places` from a named itinerary stop when the question says
  // «cerca de …» (ADR-0017); the planner only picks categories.
  // Never search new POIs for inventory asks about the current plan.
  const categories =
    isItineraryInventoryAsk(text) ? null : categoriesFor(text);
  if (categories !== null) {
    return {
      kind: "tool",
      tool: "search_places",
      arguments:
        categories.length > 0 ? { categories, limit: 5 } : { limit: 5 },
    };
  }

  if (!knowledgeDone && encyclopediaTopic.test(text)) {
    return {
      kind: "tool",
      tool: "search_trip_knowledge",
      arguments: { query: topicQueryFrom(input.question) },
    };
  }
  if (knowledgeDone && !topicDone && encyclopediaTopic.test(text)) {
    return {
      kind: "tool",
      tool: "search_topic",
      arguments: { query: topicQueryFrom(input.question) },
    };
  }

  return { kind: "final" };
}

/**
 * Compact topic string for Wikipedia search (no URLs). Prefer short, known
 * needles so live MediaWiki resolve hits fixtures/articles instead of the
 * full traveler sentence.
 */
/**
 * Compact Wikipedia-friendly title from a traveler question or a noisy model
 * query. Prefer known page titles over the full sentence (MediaWiki OpenSearch
 * is slow/fragile; REST summary hits these titles directly).
 */
export function compactTopicQuery(question: string): string {
  const folded = fold(question);
  // Prefer Kyoto-local history over the generic Sengoku period page (Q5).
  if (/\bsengoku\b/.test(folded)) {
    if (/\b(?:kioto|kyoto|kiyomizu)\b/.test(folded)) {
      return "Guerra de Ōnin";
    }
    return "Período Sengoku";
  }
  if (/\b(?:nishiki|platos? tradicionales|gastronom)\b/.test(folded)) {
    return "Nishiki Market";
  }
  // Prefer the Spanish article title; aliases also try EN in MediaWiki.
  if (/\b(?:budis|sinto|shinto|religion)/.test(folded)) {
    return "Religión en Japón";
  }
  if (/\bsamur/.test(folded)) {
    return "Samurái";
  }
  if (/\bhistoria de (?:kioto|kyoto)\b/.test(folded)) {
    return "Historia de Kioto";
  }
  return question
    .replace(/[¿?¡!]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
}

function topicQueryFrom(question: string): string {
  return compactTopicQuery(question);
}
