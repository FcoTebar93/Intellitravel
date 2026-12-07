export type ItineraryEdit =
  | {
      action: "add" | "remove" | "move";
      /** Null when the traveler did not name a place (use the map selection). */
      placeName: string | null;
      /** For move, the destination day. Null when the text names no day. */
      dayNumber: number | null;
    }
  | { action: "unclear" };

const verbs: ReadonlyArray<{
  action: "add" | "remove" | "move";
  pattern: RegExp;
}> = [
  {
    action: "remove",
    pattern:
      /\b(?:quita|quitar|elimina|eliminar|borra|borrar|saca|sacar|remove|drop)\b/i,
  },
  {
    action: "add",
    pattern:
      /\b(?:a[nñ]ade|a[nñ]adir|agrega|agregar|incluye|incluir|add|include)\b/i,
  },
  {
    action: "move",
    pattern: /\b(?:mueve|mover|move)\b/i,
  },
];

function verbPattern(): RegExp {
  return /\b(?:quita|quitar|elimina|eliminar|borra|borrar|saca|sacar|remove|drop|a[nñ]ade|a[nñ]adir|agrega|agregar|incluye|incluir|add|include|mueve|mover|move)\b/gi;
}

function dayPattern(): RegExp {
  return /\b(?:d[ií]a|day)\s+(\d{1,2})\b/gi;
}

const leadingFiller =
  /^(?:el|la|los|las|un|una|al|del|the|this|that|a|an|from|to|place|lugar|este|esta|esto|por favor|please)\s+/i;

const genericName = /^(?:esto|este|esta|this|here|aqui|aquí|lugar|place)$/i;

/**
 * Reads an add, remove or move from the traveler's text. The language model
 * only chooses the intent; this parser decides the operation and never
 * invents a place or a day.
 */
export function parseItineraryEdit(input: {
  text: string;
  placeNameHint: string | null;
}): ItineraryEdit {
  const action = leadingAction(input.text);
  if (action === null) {
    return { action: "unclear" };
  }

  const days = dayNumbers(input.text);
  if (days === null) {
    return { action: "unclear" };
  }
  if (action !== "move" && days.length > 1) {
    return { action: "unclear" };
  }

  return {
    action,
    placeName: chooseName(
      action,
      input.text,
      blankToNull(input.placeNameHint),
      extractPlaceName(input.text),
    ),
    dayNumber: days.length === 0 ? null : (days[days.length - 1] ?? null),
  };
}

/**
 * The name the traveler typed wins over a thread hint (the last place talked
 * about, or a model guess). A hint is only trusted when the text literally
 * contains it or when the text is a deictic reference («ese», «ahí»). For an
 * `add`, a generic phrase («este lugar») means the map selection, never the
 * place that happened to be discussed before.
 */
function chooseName(
  action: "add" | "remove" | "move",
  text: string,
  hint: string | null,
  extracted: string | null,
): string | null {
  if (hint !== null && foldText(text).includes(foldText(hint))) {
    return hint;
  }
  if (extracted !== null && !deicticStart.test(foldText(extracted))) {
    return extracted;
  }
  if (action === "add" && !deicticStart.test(foldText(text))) {
    return null;
  }
  return hint;
}

const deicticStart =
  /\b(?:ese|esa|eso|esos|esas|aquel|aquella|aquellos|aquellas|ahi|alli|that|those|there)\b/;

function foldText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

export interface ReplaceClause {
  placeName: string | null;
  dayNumber: number | null;
}

/**
 * What the traveler asked for in one message: a single edit, or a replacement
 * (remove + add) that must be applied together or not at all.
 */
export type ItineraryEditPlan =
  | {
      kind: "single";
      edit: Exclude<ItineraryEdit, { action: "unclear" }>;
    }
  | { kind: "replace"; remove: ReplaceClause; add: ReplaceClause }
  | { kind: "unclear" };

const removeVerb =
  "(?:quita|quitar|elimina|eliminar|borra|borrar|saca|sacar|remove|drop)";
const addVerb =
  "(?:a[nñ]ade|a[nñ]adir|agrega|agregar|incluye|incluir|pon|poner|add|include|put)";
const replaceVerb =
  "(?:sustituye|sustituyelo|sustituyela|sustit[uú]yelo|sustit[uú]yela|sustituir|substituye|reemplaza|reempl[aá]zalo|reempl[aá]zala|reemplazar|cambia|c[aá]mbialo|c[aá]mbiala|cambiar|replace|swap|substitute)";
const swapPreposition = "(?:por|con|with|for|by)";
const clauseBreak = "(?:\\s*[,;.]\\s*|\\s+)(?:(?:y|and|e|luego|then)\\s+)?";

/** remove X, then add/replace by Y. */
const removeThenAdd = new RegExp(
  `\\b${removeVerb}\\b\\s+(.+?)${clauseBreak}(?:${replaceVerb}|${addVerb})\\b\\s*(?:(?:lo|la|los|las|it|them)\\s+)?(?:${swapPreposition}\\s+)?(.+)$`,
  "i",
);
/** add Y, then remove X. */
const addThenRemove = new RegExp(
  `\\b${addVerb}\\b\\s+(.+?)${clauseBreak}${removeVerb}\\b\\s+(.+)$`,
  "i",
);
/** replace X by Y. */
const replaceByPattern = new RegExp(
  `\\b${replaceVerb}\\b\\s+(.+?)\\s+${swapPreposition}\\s+(.+)$`,
  "i",
);

const anyRemove = new RegExp(`\\b${removeVerb}\\b`, "i");
const anyAddOrReplace = new RegExp(`\\b(?:${addVerb}|${replaceVerb})\\b`, "i");

/**
 * Like `parseItineraryEdit`, but recognises «sustituye X por Y», «quita X y
 * añade Y» and their variants as one atomic replacement. When a message asks
 * for a removal together with an addition that cannot be read safely, it is
 * `unclear`: it is never reduced to the removal alone.
 */
export function parseItineraryEditPlan(input: {
  text: string;
  placeNameHint: string | null;
}): ItineraryEditPlan {
  const clauses = replaceClauses(input.text);
  if (clauses === "invalid") {
    return { kind: "unclear" };
  }
  if (clauses !== null) {
    return { kind: "replace", ...clauses };
  }

  if (anyRemove.test(input.text) && anyAddOrReplace.test(input.text)) {
    return { kind: "unclear" };
  }

  const edit = parseItineraryEdit(input);
  return edit.action === "unclear"
    ? { kind: "unclear" }
    : { kind: "single", edit };
}

function replaceClauses(
  text: string,
): { remove: ReplaceClause; add: ReplaceClause } | "invalid" | null {
  let removeText: string | undefined;
  let addText: string | undefined;

  const removeFirst = removeThenAdd.exec(text);
  if (removeFirst) {
    [, removeText, addText] = removeFirst;
  } else {
    const addFirst = addThenRemove.exec(text);
    if (addFirst) {
      [, addText, removeText] = addFirst;
    } else {
      const replaced = replaceByPattern.exec(text);
      if (replaced) {
        [, removeText, addText] = replaced;
      }
    }
  }
  if (removeText === undefined || addText === undefined) {
    return null;
  }

  const remove = clause(removeText);
  const add = clause(addText);
  return remove === null || add === null ? "invalid" : { remove, add };
}

/** One side of a replacement; null when it names several or out-of-range days. */
function clause(text: string): ReplaceClause | null {
  const days = dayNumbers(text);
  if (days === null || days.length > 1) {
    return null;
  }
  return {
    placeName: extractPlaceName(text),
    dayNumber: days[0] ?? null,
  };
}

function leadingAction(text: string): "add" | "remove" | "move" | null {
  let best: { action: "add" | "remove" | "move"; index: number } | null = null;
  for (const verb of verbs) {
    const match = verb.pattern.exec(text);
    if (!match) {
      continue;
    }
    if (best === null || match.index < best.index) {
      best = { action: verb.action, index: match.index };
    }
  }
  return best?.action ?? null;
}

const ordinalDays: Readonly<Record<string, number>> = {
  primer: 1,
  primero: 1,
  segundo: 2,
  tercer: 3,
  tercero: 3,
  cuarto: 4,
  quinto: 5,
  sexto: 6,
  septimo: 7,
};

function ordinalDayPattern(): RegExp {
  return /\b(primer|primero|segundo|tercer|tercero|cuarto|quinto|sexto|s[eé]ptimo)\s+d[ií]a\b/gi;
}

/** Day numbers in order of appearance; null when one is outside 1–7. */
function dayNumbers(text: string): number[] | null {
  const found: Array<{ index: number; value: number }> = [];
  for (const match of text.matchAll(dayPattern())) {
    found.push({ index: match.index, value: Number(match[1]) });
  }
  for (const match of text.matchAll(ordinalDayPattern())) {
    const ordinal = foldText(match[1] ?? "");
    found.push({ index: match.index, value: ordinalDays[ordinal] ?? 0 });
  }
  found.sort((left, right) => left.index - right.index);
  const values: number[] = [];
  for (const { value } of found) {
    if (!Number.isInteger(value) || value < 1 || value > 7) {
      return null;
    }
    values.push(value);
  }
  return values;
}

/**
 * Text after the first edit verb with a trailing day or reason clause cut
 * («… a mi primer día sin que resulte apretado»), so a polite or explained
 * request still yields just the place name.
 */
function placeTextOf(text: string): string {
  const verb = verbPattern().exec(text);
  const afterVerb = verb ? text.slice(verb.index) : text;
  return afterVerb.replace(
    /\s+(?:(?:a|al|en|para)\s+(?:(?:mi|el|la|nuestro)\s+)?(?:primer|primero|segundo|tercer|tercero|cuarto|quinto|sexto|s[eé]ptimo|[uú]ltimo)\s+d[ií]a|(?:sin que|para que|porque|ya que|de modo que|de forma que)\s).*$/i,
    "",
  );
}

function extractPlaceName(text: string): string | null {
  let cleaned = placeTextOf(text)
    .replace(verbPattern(), " ")
    .replace(dayPattern(), " ")
    .replace(/\b(?:from|to|the|this|that|please|por favor)\b/gi, " ")
    .replace(/[¿?¡!.,;:]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  let previous = "";
  while (cleaned !== previous) {
    previous = cleaned;
    cleaned = cleaned.replace(leadingFiller, "").replace(/\s+(?:al|del)$/i, "");
  }

  if (cleaned.length < 3 || genericName.test(cleaned)) {
    return null;
  }

  return cleaned.slice(0, 120);
}

function blankToNull(value: string | null): string | null {
  if (value === null) {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed.slice(0, 120) : null;
}
