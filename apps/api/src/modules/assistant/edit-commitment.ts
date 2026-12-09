/**
 * How firmly the traveler asked for a change. Deterministic and based only on
 * the traveler's own text: a model can never promote a suggestion to a write.
 *
 * - `apply`: an explicit instruction («quita X», «sustituye X por Y»).
 * - `propose`: advice or a hypothesis («¿cómo modificarías…?», «si llueve…»):
 *   show the diff and its time budget, change nothing.
 */
export type EditCommitment = "apply" | "propose";

function fold(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

const conditionalVerb =
  "(?:modificarias|cambiarias|ajustarias|reorganizarias|mejorarias|recomendarias|sugeririas|propondrias|quitarias|anadirias|sustituirias|reemplazarias)";

/** Conditional wording: «¿cómo modificarías…?», «what would you change». */
const howToChangePatterns: readonly RegExp[] = [
  new RegExp(`\\b${conditionalVerb}\\b`),
  /\b(?:what|how) would you (?:change|modify|adjust|improve|recommend|replace|reorganize)\b/,
  /\bshould i (?:change|modify|adjust|replace|remove|swap)\b/,
];

/** A constraint such as rain, which calls for alternatives rather than an order. */
const constraintPatterns: readonly RegExp[] = [
  /\b(?:llueve|llover|lloviera|llovera|lluvia|lloviendo|mal tiempo|tormenta|rain|raining)\b/,
];

const adviceAboutChangesPatterns: readonly RegExp[] = [
  ...howToChangePatterns,
  ...constraintPatterns,
];

/** True for conditional wording about changing the plan. */
export function asksHowToChange(text: string): boolean {
  const folded = fold(text);
  return howToChangePatterns.some((pattern) => pattern.test(folded));
}

/** Other wording that asks for an opinion instead of ordering a change. */
const softerAdvicePatterns: readonly RegExp[] = [
  /\b(?:recomiendas|recomiendes|sugieres|propones|propon|proponme|proponer|propuesta|simula|simular)\b/,
  /\b(?:recommend|suggest|propose)\b/,
  /\b(?:seria mejor|convendria|deberia|podria|podrias|me conviene|vale la pena)\b/,
];

/**
 * True when the message asks how the plan could change («¿cómo modificarías
 * el día 2?», «si llueve…») rather than ordering an edit.
 */
export function isAdvisoryChangeRequest(text: string): boolean {
  const folded = fold(text);
  return adviceAboutChangesPatterns.some((pattern) => pattern.test(folded));
}

export function classifyEditCommitment(text: string): EditCommitment {
  const folded = fold(text);
  return isAdvisoryChangeRequest(text) ||
    softerAdvicePatterns.some((pattern) => pattern.test(folded))
    ? "propose"
    : "apply";
}

/** Strong imperative edits that commit to a write even inside a question. */
const strongWriteVerb =
  /\b(?:a[ñn]ade|a[ñn]adir|agrega|agregar|quita|quitar|elimina|eliminar|borra|borrar|saca|sacar|mueve|mover|sustituye|sustituir|reemplaza|reemplazar|add|remove|drop|move|replace|swap)\b/i;

/** Review / inventory wording without an imperative edit. */
const readOnlyTripAsk =
  /\b(?:revisa|revisar|eval[uú]a|evaluar|comprueba|comprobar|verifica|verificar|analiza|analizar|valida|validar|review|evaluate|check)\b|(?:qu[eé](?!\w)|(?:cu[aá]l(?:es)?|what|which|lista|dime|mu[eé]strame)\b)[^.?!]*\b(?:itinerario|paradas?|visitas?|museos?|itinerary|stops?)\b/i;

/**
 * True when the traveler is asking about the plan (inventory, review, advice)
 * rather than ordering a write. Used so bare «incluye» / model modify do not
 * become `modify_itinerary`.
 */
export function lacksWriteCommitment(text: string): boolean {
  if (strongWriteVerb.test(text)) {
    return false;
  }
  if (isAdvisoryChangeRequest(text)) {
    return true;
  }
  const folded = fold(text);
  if (softerAdvicePatterns.some((pattern) => pattern.test(folded))) {
    return true;
  }
  return readOnlyTripAsk.test(text);
}

/**
 * A whole-message confirmation of a pending proposal («sí, aplícalo»,
 * «aplica los cambios», «confirmo»). Anything longer or mixed with another
 * request is not a confirmation, and neither is a plain acknowledgement such
 * as «perfecto».
 */
const confirmation =
  /^(?:(?:si|dale|yes|sure)[ ,.!]*)?(?:(?:aplica|aplicalo|aplicalos|aplicala|aplicar|aplicarlo|aplicarlos|confirmalo|confirmalos|confirma|apply|do it|go ahead)(?: (?:los|esos|estos|el|ese|este|la|esa|esta|todos los)? ?(?:cambios?|propuesta|todo))?|adelante|confirmo|hazlo)?(?: por favor| please| gracias)?[ ,.!]*$/;
const confirmationCue =
  /\b(?:si|dale|yes|sure|aplic\w*|confirm\w*|apply|do it|go ahead|adelante|hazlo)\b/;

export function isApplyConfirmation(text: string): boolean {
  const folded = fold(text).replace(/[¿?¡]/g, " ").replace(/\s+/g, " ").trim();
  if (folded.length === 0 || folded.length > 60) {
    return false;
  }
  return confirmation.test(folded) && confirmationCue.test(folded);
}

/**
 * Whole-message rejection of a pending proposal («descarta», «no gracias»,
 * «olvidalo»). Longer mixed requests are not a dismiss.
 */
const dismissal =
  /^(?:(?:no|nah|nope)[ ,.!]*)?(?:(?:descarta|descartar|descartalo|descartala|descartalos|cancela|cancelar|cancelalo|olvidalo|olvidar|rechaza|rechazar|discard|cancel)(?: (?:la |los |esas? |estos? )?(?:propuesta|cambios?|todo))?|no gracias|mejor no|dejalo|dejalo estar)(?: por favor| please| gracias)?[ ,.!]*$/;
const dismissalCue =
  /\b(?:descart\w*|cancel\w*|olvid\w*|rechaz\w*|discard|no gracias|mejor no|dejalo|nah|nope)\b/;

export function isDismissConfirmation(text: string): boolean {
  const folded = fold(text).replace(/[¿?¡]/g, " ").replace(/\s+/g, " ").trim();
  if (folded.length === 0 || folded.length > 60) {
    return false;
  }
  return dismissal.test(folded) && dismissalCue.test(folded);
}
