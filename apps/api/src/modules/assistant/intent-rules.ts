import type { IntentClassification } from "@travelmind/contracts";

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
}

const askAboutPlace = /qu[eé] (?:es|sabes)|cu[eé]ntame|tell me about/i;
const modifyItinerary =
  /\b(?:a[ñn]ade|a[ñn]adir|agrega|agregar|incluye|incluir|quita|quitar|elimina|eliminar|borra|borrar|saca|sacar|mueve|mover|add|include|remove|drop|move)\b/i;
const planTrip =
  /\b(?:itinerario|planifica|planificar|genera|generar|ruta|rutas|itinerary|plan my|generate)\b/i;
const tripContext =
  /\b(?:cu[aá]nt[oa]s?|d[ií]as?|ritmo|destino|intereses|cu[aá]ndo|qu[eé] hacer|recomienda|recomiendas|clima|how many|pace|interests|destination)\b/i;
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

  if (modifyItinerary.test(text)) {
    return {
      intent: "modify_itinerary",
      placeNameHint: mentioned ?? fromRecent,
    };
  }

  if (planTrip.test(text)) {
    return { intent: "plan_trip", placeNameHint: null };
  }

  // "desde ahí", "y qué más", etc.: prefer the last place in the thread over
  // weak substring hits in the current text (e.g. "mercado" ⊂ restaurant name).
  if (isReferentialFollowUp(text) && fromRecent !== null) {
    return { intent: "ask_about_place", placeNameHint: fromRecent };
  }

  if (input.placeIdSelected || mentioned !== null) {
    return { intent: "ask_about_place", placeNameHint: mentioned };
  }

  if (input.hasTrip && tripContext.test(text)) {
    return { intent: "general_travel_question", placeNameHint: null };
  }

  return { intent: "unknown", placeNameHint: null };
}
