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

  const hint = blankToNull(input.placeNameHint);
  const extracted = extractPlaceName(input.text);
  return {
    action,
    placeName: hint ?? extracted,
    dayNumber: days.length === 0 ? null : (days[days.length - 1] ?? null),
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

/** Null when a day number is outside 1–7. */
function dayNumbers(text: string): number[] | null {
  const values: number[] = [];
  for (const match of text.matchAll(dayPattern())) {
    const value = Number(match[1]);
    if (!Number.isInteger(value) || value < 1 || value > 7) {
      return null;
    }
    values.push(value);
  }
  return values;
}

function extractPlaceName(text: string): string | null {
  let cleaned = text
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
