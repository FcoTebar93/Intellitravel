/**
 * Multipart traveler questions (e.g. history + architecture) are decomposed
 * into aspects so place guides can answer each axis or declare a verified gap.
 */

export type QuestionAspectId =
  | "architecture"
  | "history"
  | "religion"
  | "exhibitions"
  | "hours"
  | "food";

export interface QuestionAspect {
  id: QuestionAspectId;
  /** Short Spanish label for traveler-facing gap sentences. */
  label: string;
  /** Needles matched against Wikipedia section titles / body (folded). */
  sectionNeedles: readonly string[];
  /** Evidence already present in a plain extract (folded). */
  evidenceNeedles: readonly string[];
}

const aspectsCatalog: readonly QuestionAspect[] = [
  {
    id: "architecture",
    label: "la arquitectura",
    sectionNeedles: [
      "arquitectura",
      "architecture",
      "edificio",
      "estructura",
      "construccion",
      "building",
    ],
    evidenceNeedles: [
      "arquitect",
      "estilo arquitect",
      "terraza",
      "madera",
      "butai",
      "estructura",
      "pilares",
      "sin clavos",
      "wooden",
      "stage",
      "veranda",
    ],
  },
  {
    id: "history",
    label: "la historia",
    sectionNeedles: ["historia", "history", "origen", "fundacion", "history"],
    evidenceNeedles: [
      "histori",
      "fundad",
      "fundacion",
      "inicio /",
      "siglo",
      "unesco",
      "patrimonio",
      "periodo",
      "epoca",
    ],
  },
  {
    id: "religion",
    label: "el contexto religioso",
    sectionNeedles: [
      "religion",
      "budismo",
      "buddhism",
      "culto",
      "espiritual",
    ],
    evidenceNeedles: ["budis", "sinto", "templo", "religion", "kami"],
  },
  {
    id: "exhibitions",
    label: "las exposiciones",
    sectionNeedles: ["exposicion", "exhibition", "coleccion", "collection"],
    evidenceNeedles: ["exposici", "exhibi", "coleccion", "muestra"],
  },
  {
    id: "hours",
    label: "los horarios de apertura",
    sectionNeedles: ["horario", "hours", "visita", "opening"],
    evidenceNeedles: [
      "horario",
      "horarios del proveedor",
      "abre",
      "cierra",
      "cerrado",
      "opening hours",
      "09:00",
      "9:00",
    ],
  },
  {
    id: "food",
    label: "la gastronomía",
    sectionNeedles: ["gastronom", "cuisine", "platos", "food", "culinari"],
    evidenceNeedles: ["plato", "gastronom", "tsukemono", "tofu", "culinari"],
  },
];

function fold(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase();
}

const askPatterns: ReadonlyArray<{
  id: QuestionAspectId;
  pattern: RegExp;
}> = [
  {
    id: "architecture",
    pattern:
      /arquitect|caracter[ií]sticas?\s+arquitect|terraza|estructura|edificio|construcci[oó]n|wooden\s+stage|butai/i,
  },
  {
    id: "history",
    pattern:
      /importancia\s+hist[oó]ric|hist[oó]ric|fundaci[oó]n|siglo|patrimonio|unesco|acontecimiento|periodo|sengoku/i,
  },
  {
    id: "religion",
    pattern: /budis|sinto|shinto|religi[oó]n|espiritual|culto/i,
  },
  {
    id: "exhibitions",
    pattern: /exposici|exhibi|muestra|en cartel|programaci[oó]n/i,
  },
  {
    id: "hours",
    pattern: /horario|hora de|abiert|cerrad|opening\s+hours|d[ií]as?\s+de\s+cierre/i,
  },
  {
    id: "food",
    pattern: /platos?|gastronom|origen\s+y\s+caracter|culinari|comida\s+t[ií]pic/i,
  },
];

/** Aspects explicitly asked in the traveler question (order preserved). */
export function detectQuestionAspects(question: string): QuestionAspect[] {
  const folded = fold(question);
  if (folded.length < 3) {
    return [];
  }
  const found: QuestionAspect[] = [];
  for (const entry of askPatterns) {
    if (!entry.pattern.test(question) && !entry.pattern.test(folded)) {
      continue;
    }
    const aspect = aspectsCatalog.find((item) => item.id === entry.id);
    if (aspect !== undefined && !found.some((item) => item.id === aspect.id)) {
      found.push(aspect);
    }
  }
  return found;
}

export function aspectHasEvidence(
  aspect: QuestionAspect,
  text: string,
): boolean {
  const folded = fold(text);
  return aspect.evidenceNeedles.some((needle) => folded.includes(needle));
}

export function sectionMatchesAspect(
  aspect: QuestionAspect,
  sectionTitle: string,
  sectionExtract: string,
): boolean {
  const hay = fold(`${sectionTitle} ${sectionExtract.slice(0, 200)}`);
  return aspect.sectionNeedles.some((needle) => hay.includes(needle));
}

/** Traveler-facing gap when an asked aspect has no verified extract. */
export function aspectGapSentence(aspect: QuestionAspect): string {
  return `Sobre ${aspect.label}: no tengo un extracto verificado en las fuentes disponibles; no invento ese detalle.`;
}

export interface WikipediaSectionLike {
  title: string;
  extract: string;
}

/**
 * Prefer summary + Wikipedia sections that match asked aspects (multipart Q1).
 * Falls back to the summary alone when there is no question or no sections.
 */
export function composeWikipediaExtractForQuestion(
  summary: string,
  sections: readonly WikipediaSectionLike[] | null | undefined,
  question: string | null | undefined,
  maxLength = 2000,
): string {
  const base = summary.trim();
  if (!question || question.trim().length === 0) {
    return base.slice(0, maxLength);
  }
  const aspects = detectQuestionAspects(question);
  if (aspects.length === 0 || sections === null || sections === undefined) {
    return base.slice(0, maxLength);
  }

  const parts: string[] = [];
  if (base.length >= 20) {
    parts.push(base);
  }
  let used = parts.join(" ").length;
  for (const aspect of aspects) {
    const match = sections.find((section) =>
      sectionMatchesAspect(aspect, section.title, section.extract),
    );
    if (match === undefined) {
      continue;
    }
    const chunk = `${match.title}: ${match.extract}`.trim();
    if (chunk.length < 20) {
      continue;
    }
    if (used + chunk.length + 1 > maxLength) {
      break;
    }
    parts.push(chunk);
    used += chunk.length + 1;
  }
  const joined = parts.join(" ").trim();
  return (joined.length > 0 ? joined : base).slice(0, maxLength);
}
