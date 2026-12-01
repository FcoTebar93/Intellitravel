import {
  createTripRequestSchema,
  type CreateTripRequest,
  type Trip,
} from "./trip.js";

export interface TripDraft {
  destinationQuery: string | null;
  durationDays: number | null;
  interests: string[] | null;
}

export const emptyDraft: TripDraft = {
  destinationQuery: null,
  durationDays: null,
  interests: null,
};

export interface AssistantTurn {
  draft: TripDraft;
  reply: string;
  request: CreateTripRequest | null;
}

export function applyUserMessage(
  draft: TripDraft,
  text: string,
): AssistantTurn {
  const trimmed = text.trim();
  if (trimmed.length === 0) {
    return {
      draft,
      reply: "Escribe una ciudad, una dirección o los días del viaje.",
      request: null,
    };
  }

  const destinationQuery = draft.destinationQuery ?? findDestination(trimmed);
  const durationDays = draft.durationDays ?? findDays(trimmed);
  const interests = resolveInterests(draft, trimmed);

  if (!destinationQuery) {
    return {
      draft: { destinationQuery: null, durationDays, interests: null },
      reply: "¿A qué ciudad o dirección quieres ir?",
      request: null,
    };
  }

  if (!durationDays) {
    return {
      draft: { destinationQuery, durationDays: null, interests: null },
      reply: `Destino anotado: ${destinationQuery}. ¿Cuántos días, del 1 al 7?`,
      request: null,
    };
  }

  if (!interests) {
    return {
      draft: { destinationQuery, durationDays, interests: null },
      reply: "¿Qué te interesa? Si son varios, sepáralos con comas.",
      request: null,
    };
  }

  const parsed = createTripRequestSchema.safeParse({
    destinationQuery,
    durationDays,
    interests,
    pace: "balanced",
    transportMode: "walking",
  });
  if (!parsed.success) {
    return {
      draft: { destinationQuery, durationDays, interests: null },
      reply:
        "No he podido usar esos intereses. Indica entre 1 y 12, cada uno con 80 caracteres como máximo.",
      request: null,
    };
  }

  return {
    draft: {
      destinationQuery: parsed.data.destinationQuery,
      durationDays: parsed.data.durationDays,
      interests: parsed.data.interests,
    },
    reply: `Preparo un viaje de ${parsed.data.durationDays} días a ${parsed.data.destinationQuery}, a pie y con ritmo equilibrado.`,
    request: parsed.data,
  };
}

export function replyAboutTrip(
  trip: Pick<Trip, "destinationQuery" | "durationDays" | "interests">,
  text: string,
): "reset" | string {
  const trimmed = text.trim();
  if (/^(nuevo viaje|otro viaje|empezar de nuevo)\b/i.test(trimmed)) {
    return "reset";
  }

  if (/itinerario|ruta|lugares|paradas|mapa/i.test(trimmed)) {
    return `El viaje a ${trip.destinationQuery} dura ${trip.durationDays} días y es a pie. Aún no hay paradas: no invento lugares ni una ruta.`;
  }

  return `Este viaje es a ${trip.destinationQuery}, ${trip.durationDays} días, intereses: ${trip.interests.join(", ")}. Para empezar otro, escribe «nuevo viaje».`;
}

function resolveInterests(draft: TripDraft, text: string): string[] | null {
  if (draft.interests) {
    return draft.interests;
  }

  if (draft.destinationQuery && draft.durationDays) {
    const items = splitInterests(text);
    return items.length > 0 ? items : null;
  }

  return findInterests(text);
}

function splitInterests(value: string): string[] {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

function findDays(text: string): number | null {
  const named = text.match(/\b([1-7])\s*d[ií]as?\b/i);
  if (named?.[1]) {
    return Number(named[1]);
  }

  if (/^[1-7]$/.test(text)) {
    return Number(text);
  }

  return null;
}

function findDestination(text: string): string | null {
  const directed = text.match(/\b(?:a|en|hacia|por)\b\s+([^,.\n]+)/i);
  if (directed?.[1]) {
    return cleanPlace(directed[1]);
  }

  if (/\b[1-7]\s*d[ií]as?\b/i.test(text) || /\bintereses?\b/i.test(text)) {
    return null;
  }

  if (/^[1-7]$/.test(text)) {
    return null;
  }

  return cleanPlace(text);
}

function findInterests(text: string): string[] | null {
  const match = text.match(/\bintereses?\b\s*[:,]?\s*(.+)$/i);
  if (!match?.[1]) {
    return null;
  }

  const items = splitInterests(match[1]);
  return items.length > 0 ? items : null;
}

function cleanPlace(value: string): string | null {
  const place = value
    .replace(/\b\d+\s*d[ií]as?\b/gi, "")
    .replace(/\bintereses?\b.*$/i, "")
    .trim();
  if (place.length === 0 || place.length > 200) {
    return null;
  }

  return place;
}
