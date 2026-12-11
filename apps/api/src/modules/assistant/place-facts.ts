import type { PlaceCategory } from "@intellitravel/contracts";
import {
  aspectGapSentence,
  aspectHasEvidence,
  detectQuestionAspects,
} from "./question-aspects.js";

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
  /no (?:dispongo|tengo|hay|cuento)\b|no he podido verificar|informaci[oó]n (?:suficiente|verificada|adicional)|insuficient|no (?:puedo|me consta)|no invento hechos/i;

const redacted = "[contenido omitido]";

export const noPlaceFactsReply =
  "No dispongo de información suficiente sobre ese lugar.";

const summaryDisclaimer =
  "No tengo más datos verificados (historia, horarios u otros detalles) más allá de esto.";
const officialConfirmNote =
  "Conviene confirmar fechas y entradas en la fuente oficial enlazada.";

export function containsInjection(value: string): boolean {
  return injectionPattern.test(value);
}

/** True when a model reply states that the available facts are not enough. */
export function declaresInsufficiency(reply: string): boolean {
  return insufficiencyPattern.test(reply);
}

/**
 * Hypothetical «si estuviera cerrado…» (Q20): hours + alternative, without
 * inventing that the place is closed on the visit day.
 */
export function asksClosedHypothetical(question: string): boolean {
  return /cerrad|si (?:el|la|ese|esa).{0,40}cerrad|estuviera cerrado/i.test(
    question,
  );
}

/** Decodes common HTML entities before treating text as plain facts. */
export function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&apos;|&#39;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&ndash;|&#8211;|&#x2013;/gi, "–")
    .replace(/&mdash;|&#8212;|&#x2014;/gi, "—")
    .replace(/&#(\d+);/g, (_match, digits: string) => {
      const code = Number(digits);
      return isSafeUnicodeCodePoint(code) ? String.fromCodePoint(code) : " ";
    })
    .replace(/&#x([0-9a-f]+);/gi, (_match, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return isSafeUnicodeCodePoint(code) ? String.fromCodePoint(code) : " ";
    });
}

/** Avoid RangeError from surrogate code points in `String.fromCodePoint`. */
function isSafeUnicodeCodePoint(code: number): boolean {
  return (
    Number.isFinite(code) &&
    code > 31 &&
    code < 0x110000 &&
    !(code >= 0xd800 && code <= 0xdfff)
  );
}

/** Strips control characters, collapses whitespace and bounds the length. */
export function sanitizeFactText(value: string, maxLength: number): string {
  const decoded = decodeHtmlEntities(value);
  const printable = Array.from(decoded, (char) =>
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
  /** When known (catalog Place); used for Google opening-hours lookup. */
  provider?: "mock" | "osm" | "google";
  providerPlaceId?: string | null;
  website?: string | null;
  wikipediaUrl: string | null;
  /** Optional Wikipedia summary: untrusted text, sanitized when rendered. */
  wikipediaExtract?: string | null;
  /** Optional allowlisted museum page extract (exhibitions, etc.). */
  officialSiteExtract?: string | null;
  officialSiteUrl?: string | null;
  officialSiteLabel?: string | null;
  /** Optional scrape of the place's own website (ADR-0010). */
  websitePageExtract?: string | null;
  websitePageUrl?: string | null;
  websitePageLabel?: string | null;
  /** Optional structured Wikidata claims. */
  wikidataExtract?: string | null;
  wikidataUrl?: string | null;
  wikidataLabel?: string | null;
  /** Optional weekday hours from Places / mock (ADR-0015). */
  openingHoursText?: string | null;
  openingHoursSourceLabel?: string | null;
  openingHoursSourceUrl?: string | null;
  openingHoursOpenNow?: boolean | null;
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
  if (place.websitePageUrl) {
    lines.push(`Web del lugar: ${sanitizeFactText(place.websitePageUrl, 300)}`);
  }
  if (place.websitePageLabel) {
    lines.push(`Fuente web: ${sanitizeFactText(place.websitePageLabel, 120)}`);
  }
  if (place.websitePageExtract) {
    const extract = sanitizeFactText(
      place.websitePageExtract,
      maxExtractFactLength,
    );
    if (extract.length > 0 && !containsInjection(extract)) {
      lines.push(`Extracto de la web del lugar: ${extract}`);
    }
  }
  if (place.wikidataUrl) {
    lines.push(`Wikidata: ${sanitizeFactText(place.wikidataUrl, 300)}`);
  }
  if (place.wikidataLabel) {
    lines.push(
      `Fuente Wikidata: ${sanitizeFactText(place.wikidataLabel, 120)}`,
    );
  }
  if (place.wikidataExtract) {
    const extract = sanitizeFactText(
      place.wikidataExtract,
      maxExtractFactLength,
    );
    if (extract.length > 0 && !containsInjection(extract)) {
      lines.push(`Extracto de Wikidata: ${extract}`);
    }
  }
  if (place.openingHoursText) {
    const hours = sanitizeFactText(
      place.openingHoursText,
      maxExtractFactLength,
    );
    if (hours.length > 0 && !containsInjection(hours)) {
      lines.push(`Horarios del proveedor: ${hours}`);
    }
  }
  if (place.openingHoursSourceLabel) {
    lines.push(
      `Fuente horarios: ${sanitizeFactText(place.openingHoursSourceLabel, 120)}`,
    );
  }
  if (place.openingHoursSourceUrl) {
    lines.push(
      `URL horarios: ${sanitizeFactText(place.openingHoursSourceUrl, 300)}`,
    );
  }
  if (place.openingHoursOpenNow === true) {
    lines.push("Estado reportado ahora: abierto (según el proveedor).");
  } else if (place.openingHoursOpenNow === false) {
    lines.push("Estado reportado ahora: cerrado (según el proveedor).");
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

/** All place names across single or `---`-joined fact blocks. */
export function placeNamesFromFacts(placeFacts: string): string[] {
  return placeFacts
    .split(/\n---\n/)
    .map((block) => placeNameFromFacts(block.trim()))
    .filter((name): name is string => name !== null);
}

/**
 * Turns a scraped exhibition page blob into a short readable list.
 * Keeps only text already present; does not invent shows or dates.
 */
export function formatExhibitionDigest(extract: string): string {
  const cleaned = sanitizeFactText(extract, maxExtractFactLength);
  if (cleaned.length === 0) {
    return cleaned;
  }

  const chunks = cleaned
    .split(
      /\b(?:Upcoming|Current|Ongoing)\s+(?:Special|Collection)\s+Exhibitions?\b/i,
    )
    .map((chunk) =>
      chunk
        .replace(/^(?:Special\s+Exhibition\s+)+/i, "")
        .replace(/\s+/g, " ")
        .trim(),
    )
    .filter((chunk) => chunk.length >= 16);

  if (chunks.length === 0) {
    return cleaned;
  }
  if (chunks.length === 1) {
    return chunks[0]!;
  }

  return chunks.map((chunk, index) => `${index + 1}) ${chunk}`).join(" ");
}

/**
 * Deterministic, grounded summary built only from known structured keys.
 * Values that look like injected instructions are replaced, never echoed.
 * Written as short traveler-facing Spanish, not a key dump.
 */
export function summarizePlaceFacts(
  placeFacts: string,
  options: SummarizePlaceFactsOptions = {},
): string {
  const blocks = placeFacts
    .split(/\n---\n/)
    .map((block) => block.trim())
    .filter((block) => block.length > 0);
  if (blocks.length > 1) {
    return blocks
      .map((block) => summarizeSinglePlaceFacts(block, options.question))
      .join(" ");
  }
  return summarizeSinglePlaceFacts(placeFacts, options.question);
}

export interface SummarizePlaceFactsOptions {
  /** Traveler question; an exhibitions question prefers the official page. */
  question?: string | undefined;
}

const maxSummaryExtractLength = 600;
const exhibitionQuestion =
  /exposici|exhibi|muestra|en cartel|programaci[oó]n|special show/i;

/**
 * Cuts at the last complete sentence within `maxLength`; without a usable
 * sentence end it cuts at a word boundary and adds an ellipsis.
 */
export function truncateAtSentence(text: string, maxLength: number): string {
  const trimmed = text.trim();
  if (trimmed.length <= maxLength) {
    return trimmed;
  }

  const window = trimmed.slice(0, maxLength);
  let end = -1;
  for (const match of window.matchAll(/[.!?。！？](?=\s|$)/g)) {
    end = match.index;
  }
  if (end >= maxLength * 0.4) {
    return window.slice(0, end + 1);
  }

  const space = window.lastIndexOf(" ");
  const cut = space > maxLength * 0.4 ? window.slice(0, space) : window;
  return `${cut.replace(/[\s,;:–—-]+$/, "")}…`;
}

/** Prose heuristic: menus and link lists have no sentence punctuation. */
function looksLikeProse(text: string): boolean {
  return text.length >= 40 && /[.!?。！？]/.test(text);
}

function withoutTrailingPunctuation(text: string): string {
  return text.replace(/[\s.;:,]+$/, "");
}

function summarizeSinglePlaceFacts(
  placeFacts: string,
  question: string | undefined,
): string {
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

  const category = safe("Categoría") ?? "lugar";
  const address = safe("Dirección");
  const extract = (key: string): string | null => {
    const value = safe(key);
    return value === null || value === redacted ? null : value;
  };
  const wikipedia = extract("Extracto de Wikipedia");
  const wikidata = extract("Extracto de Wikidata");
  const openingHours = extract("Horarios del proveedor");
  const websiteRaw = extract("Extracto de la web del lugar");
  const websitePage =
    websiteRaw !== null && looksLikeProse(websiteRaw) ? websiteRaw : null;
  const officialRaw = extract("Extracto del sitio oficial");
  const official =
    officialRaw !== null ? formatExhibitionDigest(officialRaw) : null;

  // One preferred source, never a concatenation of all of them. Order:
  // Wikipedia > official exhibitions > the place's website home; a question
  // about exhibitions puts the official page first.
  const askedExhibitions =
    question !== undefined && exhibitionQuestion.test(question);
  const order: Array<"wikipedia" | "official" | "website"> = askedExhibitions
    ? ["official", "wikipedia", "website"]
    : ["wikipedia", "official", "website"];
  const preferred = order.find((source) =>
    source === "wikipedia"
      ? wikipedia !== null
      : source === "official"
        ? official !== null && official.length > 0
        : websitePage !== null,
  );

  const parts: string[] = [];

  const askedAspects =
    question !== undefined ? detectQuestionAspects(question) : [];
  const hoursAsked = askedAspects.some((aspect) => aspect.id === "hours");

  // Hours questions must not collapse into the exhibitions-only short path.
  if (preferred === "official" && official !== null && !hoursAsked) {
    parts.push(
      `En ${name} (${category}), según su sitio oficial, figuran estas exposiciones o muestras: ${withoutTrailingPunctuation(truncateAtSentence(official, maxSummaryExtractLength))}.`,
    );
    if (address !== null) {
      parts.push(`Está en ${address}.`);
    }
    parts.push(officialConfirmNote);
    return parts.join(" ");
  }

  parts.push(`Sobre ${name}: es un ${category}.`);
  if (address !== null) {
    parts.push(`Dirección: ${address}.`);
  }
  if (preferred === "wikipedia" && wikipedia !== null) {
    parts.push(truncateAtSentence(wikipedia, maxSummaryExtractLength));
  } else if (
    preferred === "official" &&
    official !== null &&
    askedExhibitions
  ) {
    parts.push(
      `Según su sitio oficial: ${withoutTrailingPunctuation(truncateAtSentence(official, maxSummaryExtractLength))}.`,
    );
  } else if (preferred === "website" && websitePage !== null) {
    parts.push(
      `Según la web del lugar: ${truncateAtSentence(websitePage, maxSummaryExtractLength)}`,
    );
  }
  if (wikidata !== null) {
    parts.push(truncateAtSentence(wikidata, 400));
  }
  if (openingHours !== null) {
    parts.push(
      `Horario habitual según el proveedor (sujeto a cambio): ${truncateAtSentence(openingHours, 500)}.`,
    );
    const openNow = extract("Estado reportado ahora");
    if (openNow !== null) {
      parts.push(openNow);
    }
    if (question !== undefined && asksClosedHypothetical(question)) {
      parts.push(
        "Si ese día no pudieras visitarlo, una alternativa cercana alineada con tus intereses puede encajar; no aplico cambios en el itinerario sin que lo confirmes.",
      );
    }
  }

  const evidenceBlob = [
    wikipedia,
    wikidata,
    openingHours,
    websitePage,
    official,
  ]
    .filter((value): value is string => value !== null)
    .join(" ");
  if (askedAspects.length > 0) {
    for (const aspect of askedAspects) {
      if (!aspectHasEvidence(aspect, evidenceBlob)) {
        parts.push(aspectGapSentence(aspect));
      }
    }
    // Multipart asks: only keep the blanket disclaimer when every aspect missed.
    const anyCovered = askedAspects.some((aspect) =>
      aspectHasEvidence(aspect, evidenceBlob),
    );
    if (!anyCovered) {
      parts.push(summaryDisclaimer);
    }
  } else {
    parts.push(summaryDisclaimer);
  }

  return parts.join(" ");
}
