import { summarizePlaceFacts } from "./place-facts.js";

/**
 * Deterministic traveler-facing reply when the remote LLM fails. Analysis
 * tool summaries are already readable; place facts use the grounded
 * summarizer. The failure note is never appended: it belongs in the turn
 * trace (`modelFailureReason`), not in the chat text.
 */

const analysisCue =
  /(?:No verificado:|Tiempo estimado|Alternativas cercanas|Propuesta \(todavía|Evaluaci[oó]n del itinerario|Horario estimado|Comparaci[oó]n de trayecto)/i;

const placeFactsCue = /^Sobre .+?:|^Nombre:|^Categor[ií]a:/m;

export function synthesizeFallbackReply(
  facts: string,
  question: string,
): string {
  const trimmed = facts.trim();
  if (trimmed.length === 0) {
    return "No dispongo de información suficiente con las fuentes disponibles.";
  }

  if (analysisCue.test(trimmed)) {
    return trimmed;
  }

  if (placeFactsCue.test(trimmed) || trimmed.includes("\n---\n")) {
    return summarizePlaceFacts(trimmed, { question });
  }

  // Trip context / search summaries are already phrased for the traveler.
  return trimmed;
}
