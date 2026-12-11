import type {
  IntentClassification,
  IntentResolution,
} from "@intellitravel/contracts";
import {
  asksHowToChange,
  isAdvisoryChangeRequest,
  lacksWriteCommitment,
} from "./edit-commitment.js";

export interface ConversationTurn {
  role: "user" | "assistant";
  content: string;
}

export interface ClassifyIntentInput {
  text: string;
  hasTrip: boolean;
  placeIdSelected: boolean;
  placeNames: readonly string[];
  /** Previous turns (oldest → newest), excluding the current user message. */
  recentMessages: readonly ConversationTurn[];
  /**
   * Compact digest of the current itinerary stops (names, minutes per day), or
   * null/undefined when there is none. Untrusted data; context for the model.
   */
  itinerarySummary?: string | null;
}

const askAboutPlace = /qu[eé] (?:es|sabes)|cu[eé]ntame|tell me about/i;
const modifyItinerary =
  /\b(?:a[ñn]ade|a[ñn]adir|agrega|agregar|incluye|incluir|quita|quitar|elimina|eliminar|borra|borrar|saca|sacar|mueve|mover|sustituye|sustituir|sustit[uú]yelo|reemplaza|reemplazar|reempl[aá]zalo|add|include|remove|drop|move|replace|swap)\b|\bcambia(?:r|lo)?\b[^.?!]*\b(?:por|con)\b/i;
/** Asks to check the plan against durations and travel («revisa si…»). */
const evaluateRequest =
  /\b(?:revisa|revisar|eval[uú]a|evaluar|comprueba|comprobar|verifica|verificar|analiza|analizar|valida|validar|review|evaluate|check)\b/i;
const planTrip =
  /\b(?:itinerario|planifica|planificar|genera|generar|ruta|rutas|itinerary|plan my|generate)\b/i;
const tripContext =
  /\b(?:cu[aá]nt[oa]s?|d[ií]as?|ritmo|destino|intereses|cu[aá]ndo|qu[eé] hacer|recomienda|recomiendas|clima|how many|pace|interests|destination)\b/i;
/**
 * Informational question about the itinerary already built («¿qué visitas hay
 * en mi itinerario?»). Wins over the planning words unless the traveler asks
 * to generate/re-plan.
 */
const itineraryQuestion =
  /\b(?:qu[eé](?!\w)|(?:cu[aá]l(?:es)?|cu[aá]nt[oa]s?|d[oó]nde|dime|mu[eé]strame|lista|what|which|how long)\b)[^.?!]*\b(?:itinerario|paradas?|visitas?|visitar|trayectos?|recorrido|itinerary|stops?)\b/i;
const generateVerb =
  /\b(?:genera|generar|planifica|planificar|crea|crear|replanifica|nuevo|nueva|generate|plan my|reorganiza|reorganizar)\b/i;
/** Cultural/religious comparison that may mention «itinerario» without asking to plan. */
const culturalTopic =
  /\b(?:budis|sinto|shinto|tradicion(?:es)?|religi[oó]n|espiritual)\b/i;
const nearPlan =
  /\b(?:cerca|cercan[oa]s?|itinerario|paradas?|visitas?|recorrido)\b/i;
/** Order / sequence comparison between stops («primero… después…»). */
const visitOrder =
  /\b(?:primero|despu[eé]s|cambiar el orden|al rev[eé]s|tiene sentido visitar|mejor .+ orden|antes (?:de|que)|en vez de)\b/i;
/** Destination themes that need search/topic tools, not «unknown». */
const thematicTopic =
  /\b(?:sengoku|samur(?:a[ií]|áis)|periodo|acontecimiento|histori[ao]|gastronom|platos?|menos tur[ií]stic|recomienda|recomiendas|recomend|qu[eé] (?:otros )?lugares|tem[aá]tica)\b/i;
/**
 * Asks for other/thematic places or a cultural ranking of the plan — not a
 * guide to one named stop (even if the message mentions a place to replace).
 */
const thematicRecommendation =
  /\b(?:qu[eé] otros lugares|otros lugares|deber[ií]a visitar|relacionad[oa]s? con esta tem[aá]tica|menos tur[ií]stic\w*|visita relacionada|valor cultural|ord[eé]nalas|m[aá]s valor)\b/i;
const foodTopic = /\b(?:platos?|comer|probar|gastronom|cocina|mercado)\b/i;
const placeHint =
  /(?:sobre|acerca de|qu[eé] es|qu[eé] sabes de|cu[eé]ntame de|about)\s+(?:el |la |los |las |the )?(.+?)[\s?.!¿¡]*$/i;
/**
 * Pronouns / deixis that usually refer to the last place in the thread.
 * Matched on accent-folded text so `\b` works with Spanish (ahí → ahi).
 */
const referentialFollowUp =
  /\b(?:ahi|alli|ese|esa|eso|aquel|aquella|desde ahi|desde alli|el mismo|la misma|mas (?:sobre|de)|que mas|el anterior|la anterior|y (?:que|cuanto|como))\b/;
/** Plural deixis referring to several places just discussed. */
const pluralReferentialFollowUp =
  /\b(?:ellos|ellas|ambos|ambas|estos|estas|esos|esas|los dos|las dos|entre ellos|entre ellas)\b/;

function normalize(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

/** Singular or plural deixis that refers back to place(s) in the thread. */
export function isReferentialFollowUp(text: string): boolean {
  const folded = normalize(text);
  return (
    referentialFollowUp.test(folded) || pluralReferentialFollowUp.test(folded)
  );
}

export function isPluralReferentialFollowUp(text: string): boolean {
  return pluralReferentialFollowUp.test(normalize(text));
}

/** Longest known place name mentioned in the text, if any. */
function mentionedPlaceName(
  text: string,
  placeNames: readonly string[],
): string | null {
  const haystack = normalize(text);
  let best: string | null = null;
  for (const name of placeNames) {
    const needle = normalize(name).trim();
    if (
      needle.length >= 3 &&
      haystack.includes(needle) &&
      (best === null || name.length > best.length)
    ) {
      best = name;
    }
  }

  return best;
}

function hintFromText(text: string): string | null {
  const match = placeHint.exec(text.trim());
  const candidate = match?.[1]?.trim().slice(0, 120);
  return candidate && candidate.length > 0 ? candidate : null;
}

/** Most recent known place mentioned in prior turns (newest first). */
export function recentPlaceHint(
  recentMessages: readonly ConversationTurn[],
  placeNames: readonly string[],
): string | null {
  return recentPlaceHints(recentMessages, placeNames, 1)[0] ?? null;
}

/**
 * Distinct known places mentioned in prior turns, newest first (max `limit`).
 */
export function recentPlaceHints(
  recentMessages: readonly ConversationTurn[],
  placeNames: readonly string[],
  limit = 2,
): string[] {
  const found: string[] = [];
  for (let index = recentMessages.length - 1; index >= 0; index -= 1) {
    const turn = recentMessages[index];
    if (!turn) {
      continue;
    }
    const mentioned = mentionedPlaceName(turn.content, placeNames);
    if (mentioned && !found.includes(mentioned)) {
      found.push(mentioned);
      if (found.length >= limit) {
        break;
      }
    }
  }
  return found;
}

/**
 * Deterministic classifier shared by the mock model and by the fallback used
 * when a remote model fails. Precedence: an explicit "tell me about" question,
 * then edit verbs, then planning words, then referential follow-ups using
 * recent turns, then a selected/mentioned place, then trip-context questions.
 */
export function classifyIntentByRules(
  input: ClassifyIntentInput,
): IntentClassification {
  const text = input.text;
  const mentioned = mentionedPlaceName(text, input.placeNames);
  const fromRecent = recentPlaceHint(input.recentMessages, input.placeNames);

  if (askAboutPlace.test(text)) {
    return {
      intent: "ask_about_place",
      placeNameHint: mentioned ?? hintFromText(text) ?? fromRecent,
    };
  }

  if (input.hasTrip && !generateVerb.test(text) && asksHowToChange(text)) {
    return { intent: "general_travel_question", placeNameHint: null };
  }

  if (modifyItinerary.test(text)) {
    // Inventory / review / advice («qué incluye…», «revisa si…») hit edit
    // verbs like «incluye» but lack write commitment → stay informational.
    if (
      input.hasTrip &&
      !generateVerb.test(text) &&
      lacksWriteCommitment(text)
    ) {
      return { intent: "general_travel_question", placeNameHint: null };
    }
    return {
      intent: "modify_itinerary",
      // The last place in the thread is only a referent for «ese», «ahí»…: a
      // name typed in this message must never be replaced by it.
      placeNameHint:
        mentioned ?? (isReferentialFollowUp(text) ? fromRecent : null),
    };
  }

  // Advice about changes («¿cómo modificarías…?», «si llueve…») and requests
  // to review the plan are informational: they use the read/propose tools and
  // never reach the planning branch below.
  if (
    input.hasTrip &&
    !generateVerb.test(text) &&
    (isAdvisoryChangeRequest(text) || evaluateRequest.test(text))
  ) {
    return { intent: "general_travel_question", placeNameHint: null };
  }

  if (
    input.hasTrip &&
    itineraryQuestion.test(text) &&
    !generateVerb.test(text)
  ) {
    return { intent: "general_travel_question", placeNameHint: null };
  }

  // Q4-like: traditions/religion + itinerary mention is informational, not planning.
  if (
    input.hasTrip &&
    !generateVerb.test(text) &&
    culturalTopic.test(text) &&
    nearPlan.test(text)
  ) {
    return { intent: "general_travel_question", placeNameHint: null };
  }

  // Q12-like: visiting order beats a bare place mention.
  if (input.hasTrip && !generateVerb.test(text) && visitOrder.test(text)) {
    return { intent: "general_travel_question", placeNameHint: mentioned };
  }

  // Q6/Q8/Q9/Q10/Q17-like: thematic recommendations beat planning words
  // («debería visitar…») and a bare place mention. Must run before planTrip.
  if (
    input.hasTrip &&
    !generateVerb.test(text) &&
    (thematicRecommendation.test(text) ||
      /\b(?:templo cerca|cerca de|otro templo|algun templo)\b/i.test(text) ||
      (thematicTopic.test(text) &&
        /\b(?:lugares?|visitar|recomiend|sugier|tem[aá]tica)\b/i.test(text)))
  ) {
    return { intent: "general_travel_question", placeNameHint: null };
  }

  if (planTrip.test(text)) {
    return { intent: "plan_trip", placeNameHint: null };
  }

  // "desde ahí", "y qué más", etc.: prefer the last place in the thread over
  // weak substring hits in the current text (e.g. "mercado" ⊂ restaurant name).
  if (isReferentialFollowUp(text) && fromRecent !== null) {
    return { intent: "ask_about_place", placeNameHint: fromRecent };
  }

  // Q7-like: dishes/origin about a market stay encyclopedic (search_topic),
  // not a single POI guide to the restaurant stop named in the plan.
  if (
    /\b(?:platos? tradicionales|origen|caracter[ií]sticas)\b/i.test(text) &&
    foodTopic.test(text)
  ) {
    return { intent: "general_travel_question", placeNameHint: null };
  }

  // Food question about a known place → place guide.
  if (mentioned !== null && foodTopic.test(text)) {
    return { intent: "ask_about_place", placeNameHint: mentioned };
  }

  if (input.placeIdSelected || mentioned !== null) {
    return { intent: "ask_about_place", placeNameHint: mentioned };
  }

  if (input.hasTrip && tripContext.test(text)) {
    return { intent: "general_travel_question", placeNameHint: null };
  }

  // Thematic destination questions (Sengoku, samurai, offbeat tips…) with a trip.
  if (input.hasTrip && thematicTopic.test(text)) {
    return { intent: "general_travel_question", placeNameHint: null };
  }

  return { intent: "unknown", placeNameHint: null };
}

/**
 * True when the traveler's wording is a trip/theme recommendation, so a remote
 * classifier that picks `ask_about_place` or `modify_itinerary` should yield
 * to the deterministic `general_travel_question` rules.
 */
export function prefersGeneralTravelQuestion(text: string): boolean {
  return (
    asksHowToChange(text) ||
    lacksWriteCommitment(text) ||
    itineraryQuestion.test(text) ||
    thematicRecommendation.test(text) ||
    foodTopic.test(text) ||
    (culturalTopic.test(text) && nearPlan.test(text)) ||
    /\b(?:templo cerca|cerca de|otro templo|algun templo|diferencias? entre|budis|sinto|shinto)\b/i.test(
      text,
    ) ||
    (thematicTopic.test(text) &&
      /\b(?:lugares?|visitar|recomiend|sugier|tem[aá]tica|acontecimiento|periodo|cerca)\b/i.test(
        text,
      ))
  );
}

/**
 * Merge remote model classification with deterministic rules.
 *
 * Policy (write/read frontier):
 * - rules say write (`modify_itinerary`) → write
 * - rules say plan (`plan_trip`) → plan
 * - rules say read (`general_travel_question`) → read (beats model write/plan
 *   and thematic `ask_about_place` when `prefersGeneralTravelQuestion`)
 * - deixis: rules place hint wins when the model drops it
 */
export function reconcileRemoteIntent(input: {
  text: string;
  ruled: IntentClassification;
  model: IntentClassification;
}): {
  classification: IntentClassification;
  resolution: IntentResolution;
} {
  const { text, ruled, model } = input;

  if (
    ruled.intent === "modify_itinerary" &&
    model.intent !== "modify_itinerary"
  ) {
    return {
      classification: {
        intent: "modify_itinerary",
        placeNameHint: model.placeNameHint ?? ruled.placeNameHint,
      },
      resolution: "override_rules_write",
    };
  }

  if (ruled.intent === "plan_trip" && model.intent !== "plan_trip") {
    return {
      classification: {
        intent: "plan_trip",
        placeNameHint: null,
      },
      resolution: "override_rules_plan",
    };
  }

  if (ruled.intent === "general_travel_question") {
    if (
      model.intent === "modify_itinerary" ||
      model.intent === "plan_trip"
    ) {
      return {
        classification: {
          intent: "general_travel_question",
          placeNameHint: null,
        },
        resolution: "override_rules_read",
      };
    }
    if (
      prefersGeneralTravelQuestion(text) &&
      model.intent === "ask_about_place"
    ) {
      return {
        classification: {
          intent: "general_travel_question",
          placeNameHint: null,
        },
        resolution: "override_rules_read",
      };
    }
  }

  if (
    isReferentialFollowUp(text) &&
    ruled.intent === "ask_about_place" &&
    ruled.placeNameHint !== null &&
    (model.intent !== "ask_about_place" || model.placeNameHint === null)
  ) {
    return {
      classification: {
        intent: "ask_about_place",
        placeNameHint: model.placeNameHint ?? ruled.placeNameHint,
      },
      resolution: "override_rules_place",
    };
  }

  return { classification: model, resolution: "model" };
}
