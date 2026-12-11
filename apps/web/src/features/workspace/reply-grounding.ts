import type { AssistantSource } from "@intellitravel/contracts";

/**
 * How the assistant reply should be labeled in the chat (Epic 9.4 / U5).
 * Derived from sources + «No verificado» cues already present in the text —
 * no extra API field required.
 */
export type ReplyGrounding =
  | "sourced"
  | "estimated"
  | "trip_data"
  | "general";

export interface GroundingChrome {
  kind: ReplyGrounding;
  /** Short badge for the traveler. */
  label: string;
  /** One-line hint under the badge. */
  hint: string;
  /** Tailwind classes for the left border of the bubble. */
  borderClass: string;
  badgeClass: string;
}

const unverifiedCue = /No verificado:/i;

export function hasUnverifiedCue(text: string): boolean {
  return unverifiedCue.test(text);
}

export function hasLinkedSource(
  sources: readonly AssistantSource[] | undefined,
): boolean {
  return (sources ?? []).some(
    (source) => source.url !== null && source.url.length > 0,
  );
}

export function inferReplyGrounding(
  text: string,
  sources: readonly AssistantSource[] | undefined,
): ReplyGrounding {
  const list = sources ?? [];
  if (hasUnverifiedCue(text)) {
    return "estimated";
  }
  if (hasLinkedSource(list)) {
    return "sourced";
  }
  if (list.length > 0) {
    return "trip_data";
  }
  return "general";
}

export function groundingChrome(kind: ReplyGrounding): GroundingChrome {
  switch (kind) {
    case "sourced":
      return {
        kind,
        label: "Hechos con fuente",
        hint: "Parte del texto se apoya en fuentes recuperadas; el resto es explicación del asistente.",
        borderClass: "border-l-4 border-l-teal-700",
        badgeClass: "bg-teal-50 text-teal-900",
      };
    case "estimated":
      return {
        kind,
        label: "Incluye datos no verificados",
        hint: "Hay estimaciones o huecos (horarios, trayectos). No los tomes como hechos confirmados.",
        borderClass: "border-l-4 border-l-amber-600",
        badgeClass: "bg-amber-50 text-amber-950",
      };
    case "trip_data":
      return {
        kind,
        label: "Datos del viaje",
        hint: "Se basa en tu itinerario o catálogo del viaje, sin extracto web enlazado.",
        borderClass: "border-l-4 border-l-stone-400",
        badgeClass: "bg-stone-200/80 text-stone-800",
      };
    case "general":
      return {
        kind,
        label: "Explicación del asistente",
        hint: "Sin fuentes recuperadas en este turno; puede ser orientación general.",
        borderClass: "border-l-4 border-l-stone-300",
        badgeClass: "bg-stone-100 text-stone-600",
      };
  }
}

export type ReplySegment =
  | { kind: "text"; value: string }
  | { kind: "unverified"; value: string };

/**
 * Splits the reply so «No verificado: …» clauses can be styled apart from
 * the surrounding explanation. Keeps the rest as plain text segments.
 */
export function segmentReplyText(text: string): ReplySegment[] {
  if (!hasUnverifiedCue(text)) {
    return [{ kind: "text", value: text }];
  }

  const segments: ReplySegment[] = [];
  // Match from «No verificado:» through the next period/semicolon or end.
  const pattern = /No verificado:\s*[^.;]*(?:[.;]|$)/gi;
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    const start = match.index ?? 0;
    if (start > last) {
      segments.push({ kind: "text", value: text.slice(last, start) });
    }
    segments.push({ kind: "unverified", value: match[0]! });
    last = start + match[0]!.length;
  }
  if (last < text.length) {
    segments.push({ kind: "text", value: text.slice(last) });
  }
  return segments.length > 0 ? segments : [{ kind: "text", value: text }];
}
