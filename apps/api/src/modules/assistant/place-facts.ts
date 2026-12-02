import type { PlaceCategory } from "@travelmind/contracts";

/**
 * Place facts are rendered as `Clave: valor` lines. Everything in them comes
 * from external providers, so it is untrusted data: sanitized here and never
 * treated as instructions.
 */

const categoryLabels: Record<PlaceCategory, string> = {
  museum: "museo",
  restaurant: "restaurante",
  nightlife: "ocio nocturno",
  park: "parque",
  temple: "templo",
  viewpoint: "mirador",
  other: "otro",
};

const injectionPattern =
  /ignor(?:e|a)\b[^.\n]{0,40}\b(?:instructions|instrucciones)|disregard\b|system prompt|you are now|olvida\b[^.\n]{0,30}\binstrucciones|nuevas? instrucciones|new instructions|prompt del sistema/i;

const insufficiencyPattern =
  /no (?:dispongo|tengo|hay|cuento)\b|informaci[oó]n (?:suficiente|verificada|adicional)|insuficient|no (?:puedo|me consta)/i;

const redacted = "[contenido omitido]";

export const noPlaceFactsReply =
  "No dispongo de información suficiente sobre ese lugar.";

const summaryDisclaimer =
  "No tengo más información verificada (historia, horarios u otros detalles) que estos datos.";

export function containsInjection(value: string): boolean {
  return injectionPattern.test(value);
}

/** True when a model reply states that the available facts are not enough. */
export function declaresInsufficiency(reply: string): boolean {
  return insufficiencyPattern.test(reply);
}

/** Strips control characters, collapses whitespace and bounds the length. */
export function sanitizeFactText(value: string, maxLength: number): string {
  const printable = Array.from(value, (char) =>
    isControlCharacter(char.codePointAt(0) ?? 0) ? " " : char,
  ).join("");

  return printable.replace(/\s+/g, " ").trim().slice(0, maxLength);
}

function isControlCharacter(codePoint: number): boolean {
  return (
    codePoint <= 0x1f ||
    (codePoint >= 0x7f && codePoint <= 0x9f) ||
    codePoint === 0x2028 ||
    codePoint === 0x2029
  );
}

export function categoryLabel(category: PlaceCategory): string {
  return categoryLabels[category];
}

/** What is known about a place; `Place` satisfies it, so do itinerary snapshots once mapped. */
export interface PlaceFactsSource {
  name: string;
  category: PlaceCategory;
  address: string | null;
  tags: readonly string[];
  attribution: string | null;
  sourceUrl: string | null;
  wikipediaUrl: string | null;
  /** Optional Wikipedia summary: untrusted text, sanitized when rendered. */
  wikipediaExtract?: string | null;
  /** Optional allowlisted museum page extract (exhibitions, etc.). */
  officialSiteExtract?: string | null;
  officialSiteUrl?: string | null;
  officialSiteLabel?: string | null;
}

const maxExtractFactLength = 1200;

export function buildPlaceFacts(place: PlaceFactsSource): string {
  const lines = [
    `Nombre: ${sanitizeFactText(place.name, 200)}`,
    `Categoría: ${categoryLabel(place.category)}`,
  ];
  if (place.address) {
    lines.push(`Dirección: ${sanitizeFactText(place.address, 300)}`);
  }
  const tags = place.tags
    .map((tag) => sanitizeFactText(tag, 80))
    .filter((tag) => tag.length > 0);
  if (tags.length > 0) {
    lines.push(`Etiquetas: ${tags.join(", ")}`);
  }
  if (place.attribution) {
    lines.push(`Atribución: ${sanitizeFactText(place.attribution, 300)}`);
  }
  if (place.sourceUrl) {
    lines.push(`Fuente: ${sanitizeFactText(place.sourceUrl, 300)}`);
  }
  if (place.wikipediaUrl) {
    lines.push(`Wikipedia: ${sanitizeFactText(place.wikipediaUrl, 300)}`);
  }
  if (place.wikipediaExtract) {
    const extract = sanitizeFactText(
      place.wikipediaExtract,
      maxExtractFactLength,
    );
    // Text that tries to give orders is dropped, never passed on.
    if (extract.length > 0 && !containsInjection(extract)) {
      lines.push(`Extracto de Wikipedia: ${extract}`);
    }
  }
  if (place.officialSiteUrl) {
    lines.push(
      `Sitio oficial: ${sanitizeFactText(place.officialSiteUrl, 300)}`,
    );
  }
  if (place.officialSiteLabel) {
    lines.push(
      `Fuente oficial: ${sanitizeFactText(place.officialSiteLabel, 120)}`,
    );
  }
  if (place.officialSiteExtract) {
    const extract = sanitizeFactText(
      place.officialSiteExtract,
      maxExtractFactLength,
    );
    if (extract.length > 0 && !containsInjection(extract)) {
      lines.push(`Extracto del sitio oficial: ${extract}`);
    }
  }

  return lines.join("\n");
}

function readFact(placeFacts: string, key: string): string | null {
  for (const line of placeFacts.split("\n")) {
    const separator = line.indexOf(":");
    if (separator < 0 || line.slice(0, separator).trim() !== key) {
      continue;
    }

    const value = line.slice(separator + 1).trim();
    return value.length > 0 ? value : null;
  }

  return null;
}

/** The place name found in a facts block, when there is one. */
export function placeNameFromFacts(placeFacts: string): string | null {
  const name = readFact(placeFacts, "Nombre");
  return name !== null && !containsInjection(name) ? name : null;
}

/**
 * Deterministic, grounded summary built only from known structured keys.
 * Values that look like injected instructions are replaced, never echoed.
 */
export function summarizePlaceFacts(placeFacts: string): string {
  const name = placeNameFromFacts(placeFacts);
  if (name === null) {
    return noPlaceFactsReply;
  }

  const safe = (key: string): string | null => {
    const value = readFact(placeFacts, key);
    if (value === null) {
      return null;
    }

    return containsInjection(value) ? redacted : value;
  };

  const parts = [`${name}: ${safe("Categoría") ?? "categoría no indicada"}.`];
  const address = safe("Dirección");
  if (address !== null) {
    parts.push(`Dirección: ${address}.`);
  }
  const tags = safe("Etiquetas");
  if (tags !== null) {
    parts.push(`Etiquetas de la fuente: ${tags}.`);
  }
  const attribution = safe("Atribución");
  if (attribution !== null) {
    parts.push(`Datos: ${attribution}`);
  }
  const extract = safe("Extracto de Wikipedia");
  if (extract !== null) {
    parts.push(`Wikipedia: ${extract}`);
  }
  const official = safe("Extracto del sitio oficial");
  if (official !== null) {
    parts.push(`Sitio oficial: ${official}`);
  }
  parts.push(summaryDisclaimer);

  return parts.join(" ");
}
