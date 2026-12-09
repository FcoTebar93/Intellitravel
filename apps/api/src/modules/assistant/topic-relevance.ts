/**
 * Lightweight topical relevance for KB / SERP / Wikipedia fallbacks.
 * Keeps encyclopedia answers from latching onto unrelated destination docs
 * (e.g. a manga museum guide for a Buddhism/Shinto question).
 */

export function foldTopicText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

/**
 * Content needles implied by a compact topic query. Empty = do not filter
 * (generic destination asks keep their current behaviour).
 */
export function topicRelevanceNeedles(topic: string): string[] {
  const folded = foldTopicText(topic);
  // Require a concrete tradition token — bare «templo»/«religión» matches
  // generic architecture pages (live Q1 regression).
  if (/\b(?:budis|sinto|shinto|religi)/.test(folded)) {
    return ["budis", "sinto", "shinto"];
  }
  if (/\bsengoku\b/.test(folded) || /\bsamur/.test(folded)) {
    return ["sengoku", "samur", "castillo", "castle", "onin", "onin"];
  }
  if (/\b(?:platos?|gastronom|nishiki)\b/.test(folded)) {
    return ["plato", "gastronom", "comida", "cocina", "nishiki", "mercado"];
  }
  return [];
}

/** True when title+body share at least one topical needle, or no needles apply. */
export function isRelevantToTopic(
  topic: string,
  title: string,
  body: string,
): boolean {
  const needles = topicRelevanceNeedles(topic);
  if (needles.length === 0) {
    return true;
  }
  const haystack = foldTopicText(`${title} ${body}`);
  return needles.some((needle) => haystack.includes(needle));
}
