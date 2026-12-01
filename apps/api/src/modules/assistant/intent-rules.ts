import type { IntentClassification } from "@travelmind/contracts";

export interface ClassifyIntentInput {
  text: string;
  hasTrip: boolean;
  placeIdSelected: boolean;
  placeNames: readonly string[];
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

function normalize(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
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

/**
 * Deterministic classifier shared by the mock model and by the fallback used
 * when a remote model fails. Precedence: an explicit "tell me about" question,
 * then edit verbs, then planning words, then a selected/mentioned place, then
 * trip-context questions.
 */
export function classifyIntentByRules(
  input: ClassifyIntentInput,
): IntentClassification {
  const text = input.text;
  const mentioned = mentionedPlaceName(text, input.placeNames);

  if (askAboutPlace.test(text)) {
    return {
      intent: "ask_about_place",
      placeNameHint: mentioned ?? hintFromText(text),
    };
  }

  if (modifyItinerary.test(text)) {
    return { intent: "modify_itinerary", placeNameHint: mentioned };
  }

  if (planTrip.test(text)) {
    return { intent: "plan_trip", placeNameHint: null };
  }

  if (input.placeIdSelected || mentioned !== null) {
    return { intent: "ask_about_place", placeNameHint: mentioned };
  }

  if (input.hasTrip && tripContext.test(text)) {
    return { intent: "general_travel_question", placeNameHint: null };
  }

  return { intent: "unknown", placeNameHint: null };
}
