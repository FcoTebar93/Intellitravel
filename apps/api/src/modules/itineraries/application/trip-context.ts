import {
  placeCategorySchema,
  type Itinerary,
  type ItineraryDay,
  type Pace,
  type Trip,
} from "@intellitravel/contracts";
import { z } from "zod";
import {
  categoryLabel,
  containsInjection,
  sanitizeFactText,
} from "../../assistant/place-facts.js";

/**
 * Selective, size-bounded projection of a Trip plus its current itinerary.
 * Pure (no Nest, no providers): the same view feeds the chat facts, the intent
 * classifier prompt and the `get_trip_context` agent tool.
 */

export const tripContextFieldSchema = z.enum([
  "summary",
  "day",
  "stops",
  "segments",
  "interests",
]);
export type TripContextField = z.infer<typeof tripContextFieldSchema>;

export const allTripContextFields: readonly TripContextField[] = [
  "summary",
  "interests",
  "day",
  "stops",
  "segments",
];

export const tripContextOptionsSchema = z.object({
  /** `day` = per-day headers; `stops` and `segments` add detail to each day. */
  fields: z
    .array(tripContextFieldSchema)
    .min(1)
    .max(allTripContextFields.length)
    .default([...allTripContextFields]),
  dayNumber: z.number().int().min(1).max(7).optional(),
});
export type TripContextOptions = z.input<typeof tripContextOptionsSchema>;

const stopViewSchema = z.object({
  position: z.number().int().min(1),
  name: z.string().max(120),
  category: placeCategorySchema,
  visitMinutes: z.number().int().min(0),
  reason: z.string().max(160),
});

const segmentViewSchema = z.object({
  from: z.string().max(120),
  to: z.string().max(120),
  /** `null` when the router did not verify the walking time. */
  walkingMinutes: z.number().int().min(0).nullable(),
  walkingMeters: z.number().int().min(0).nullable(),
});

const dayViewSchema = z.object({
  dayNumber: z.number().int().min(1).max(7),
  title: z.string().max(120),
  stopCount: z.number().int().min(0),
  totalVisitMinutes: z.number().int().min(0),
  stops: z.array(stopViewSchema).max(8).optional(),
  segments: z.array(segmentViewSchema).max(8).optional(),
});

export const tripContextSchema = z.object({
  fields: z.array(tripContextFieldSchema),
  hasItinerary: z.boolean(),
  summary: z
    .object({
      destination: z.string().max(200),
      durationDays: z.number().int().min(1).max(7),
      pace: z.enum(["relaxed", "balanced", "intensive"]),
      revisionNumber: z.number().int().min(1).nullable(),
      totalStops: z.number().int().min(0),
      planningSummary: z.string().max(300).nullable(),
    })
    .optional(),
  interests: z
    .object({
      interests: z.array(z.string().max(80)).max(12),
      preferences: z.string().max(200),
    })
    .optional(),
  days: z.array(dayViewSchema).max(7).optional(),
  /** Compact Spanish rendering of the selected fields, never above `maxChars`. */
  text: z.string().max(4000),
  /** True when `text` had to drop detail to respect the character budget. */
  truncated: z.boolean(),
});
export type TripContext = z.infer<typeof tripContextSchema>;

export const defaultTripContextMaxChars = 1800;

const paceLabels: Record<Pace, string> = {
  relaxed: "relajado",
  balanced: "equilibrado",
  intensive: "intenso",
};

const noItineraryNote =
  "Todavía no hay itinerario con paradas; con estos datos no puedo recomendar lugares concretos: para eso usa «Generar itinerario».";

export function projectTripContext(
  trip: Trip,
  itinerary: Itinerary | null,
  rawOptions: TripContextOptions = {},
  maxChars: number = defaultTripContextMaxChars,
): TripContext {
  const options = tripContextOptionsSchema.parse(rawOptions);
  const fields = [...new Set(options.fields)];
  const wants = (field: TripContextField): boolean => fields.includes(field);
  const wantsDays = wants("day") || wants("stops") || wants("segments");

  const totalStops = (itinerary?.days ?? []).reduce(
    (sum, day) => sum + day.stops.length,
    0,
  );
  const destination = clean(trip.destinationName ?? trip.destinationQuery, 200);

  const summary = wants("summary")
    ? {
        destination,
        durationDays: trip.durationDays,
        pace: trip.pace,
        revisionNumber: itinerary?.revisionNumber ?? null,
        totalStops,
        planningSummary: itinerary
          ? clean(itinerary.planningSummary, 300) || null
          : null,
      }
    : undefined;

  const interests = wants("interests")
    ? {
        interests: trip.interests
          .map((interest) => clean(interest, 80))
          .filter((interest) => interest.length > 0),
        preferences: safeText(trip.freeTextPreferences, 200),
      }
    : undefined;

  const days =
    wantsDays && itinerary
      ? itinerary.days
          .filter(
            (day) =>
              options.dayNumber === undefined ||
              day.dayNumber === options.dayNumber,
          )
          .map((day) => dayView(day, wants("stops"), wants("segments")))
      : undefined;

  const hasItinerary = itinerary !== null && totalStops > 0;
  const rendered = renderContext(
    { summary, interests, days, hasItinerary, wantsDays },
    maxChars,
  );

  return {
    fields,
    hasItinerary,
    ...(summary ? { summary } : {}),
    ...(interests ? { interests } : {}),
    ...(days ? { days } : {}),
    text: rendered.text,
    truncated: rendered.truncated,
  };
}

/**
 * One-line-per-day digest of the stops (names and visit minutes) for the
 * intent classifier. `null` when there is nothing to summarize.
 */
export function itineraryStopsDigest(
  trip: Trip,
  itinerary: Itinerary | null,
  maxChars = 900,
): string | null {
  const context = projectTripContext(
    trip,
    itinerary,
    { fields: ["stops"] },
    maxChars,
  );
  return context.hasItinerary ? context.text : null;
}

function dayView(
  day: ItineraryDay,
  withStops: boolean,
  withSegments: boolean,
): z.infer<typeof dayViewSchema> {
  const names = new Map(
    day.stops.map((stop) => [stop.id, clean(stop.place.name, 120)] as const),
  );
  const view: z.infer<typeof dayViewSchema> = {
    dayNumber: day.dayNumber,
    title: clean(day.title, 120),
    stopCount: day.stops.length,
    totalVisitMinutes: day.stops.reduce(
      (sum, stop) => sum + stop.estimatedVisitMinutes,
      0,
    ),
  };
  if (withStops) {
    view.stops = day.stops.map((stop) => ({
      position: stop.position,
      name: clean(stop.place.name, 120),
      category: stop.place.category,
      visitMinutes: stop.estimatedVisitMinutes,
      reason: safeText(stop.reason, 160),
    }));
  }
  if (withSegments) {
    view.segments = day.segments.flatMap((segment) => {
      const from =
        segment.fromStopId === null ? undefined : names.get(segment.fromStopId);
      const to = names.get(segment.toStopId);
      if (from === undefined || to === undefined) {
        return [];
      }
      const walking = segment.estimates.walking;
      const verified = walking.available && walking.durationSeconds !== null;
      return [
        {
          from,
          to,
          walkingMinutes: verified
            ? Math.max(1, Math.round((walking.durationSeconds ?? 0) / 60))
            : null,
          walkingMeters:
            walking.available && walking.distanceMeters !== null
              ? Math.round(walking.distanceMeters)
              : null,
        },
      ];
    });
  }
  return view;
}

interface RenderParts {
  summary: z.infer<typeof tripContextSchema>["summary"];
  interests: z.infer<typeof tripContextSchema>["interests"];
  days: z.infer<typeof dayViewSchema>[] | undefined;
  hasItinerary: boolean;
  wantsDays: boolean;
}

/** Entries are added in priority order until the budget is exhausted. */
function renderContext(
  parts: RenderParts,
  maxChars: number,
): { text: string; truncated: boolean } {
  const entries: string[] = [];

  if (parts.summary || parts.interests) {
    entries.push(headerSentence(parts));
  }
  if (parts.summary) {
    if (parts.hasItinerary && parts.summary.revisionNumber !== null) {
      entries.push(
        `Itinerario actual: revisión ${parts.summary.revisionNumber}, ${parts.summary.totalStops} parada(s).`,
      );
    } else if (!parts.hasItinerary) {
      entries.push(noItineraryNote);
    }
  }
  if (parts.wantsDays && !parts.hasItinerary && !parts.summary) {
    entries.push("Todavía no hay itinerario con paradas.");
  }
  for (const day of parts.days ?? []) {
    entries.push(dayEntry(day));
    for (const segment of day.segments ?? []) {
      entries.push(segmentEntry(segment));
    }
  }

  let text = "";
  let truncated = false;
  for (const entry of entries) {
    const next = text.length === 0 ? entry : `${text} ${entry}`;
    if (next.length > maxChars) {
      truncated = true;
      break;
    }
    text = next;
  }
  if (text.length === 0 && entries[0] !== undefined) {
    text = cutAtBoundary(entries[0], maxChars);
    truncated = true;
  }
  return { text, truncated };
}

function headerSentence(parts: RenderParts): string {
  const interestList = parts.interests?.interests.join(", ") ?? "";
  const preferences = parts.interests?.preferences ?? "";
  let sentence = "";
  if (parts.summary) {
    sentence = `Tu viaje es a ${parts.summary.destination} durante ${parts.summary.durationDays} día(s), con ritmo ${paceLabels[parts.summary.pace]}`;
    if (parts.interests) {
      sentence += ` e intereses: ${interestList}`;
    }
  } else {
    sentence = `Intereses del viaje: ${interestList}`;
  }
  sentence += ".";
  if (preferences.length > 0) {
    sentence += ` Preferencias del viajero (texto libre): ${preferences}.`;
  }
  return sentence;
}

function dayEntry(day: z.infer<typeof dayViewSchema>): string {
  const label =
    day.title.length > 0 && day.title !== `Día ${day.dayNumber}`
      ? `Día ${day.dayNumber} («${day.title}»)`
      : `Día ${day.dayNumber}`;
  const head = `${label}: ${day.stopCount} parada(s), ~${day.totalVisitMinutes} min de visita en total`;
  if (!day.stops) {
    return `${head}.`;
  }
  const stops = day.stops
    .map(
      (stop) =>
        `${stop.position}. ${stop.name} (${categoryLabel(stop.category)}, ${stop.visitMinutes} min)`,
    )
    .join("; ");
  return `${head}: ${stops}.`;
}

function segmentEntry(segment: z.infer<typeof segmentViewSchema>): string {
  if (segment.walkingMinutes === null) {
    return `Trayecto ${segment.from} → ${segment.to}: tiempo a pie no verificado.`;
  }
  const meters =
    segment.walkingMeters === null ? "" : ` (${segment.walkingMeters} m)`;
  return `Trayecto ${segment.from} → ${segment.to}: ~${segment.walkingMinutes} min a pie${meters}.`;
}

function cutAtBoundary(value: string, maxChars: number): string {
  if (value.length <= maxChars) {
    return value;
  }
  const slice = value.slice(0, maxChars);
  const boundary = Math.max(slice.lastIndexOf(". "), slice.lastIndexOf("; "));
  return boundary > maxChars / 2 ? slice.slice(0, boundary + 1) : slice;
}

/** Names and titles: sanitized; a value that tries to give orders is replaced. */
function clean(value: string, maxLength: number): string {
  const cleaned = sanitizeFactText(value, maxLength);
  return containsInjection(cleaned) ? "[contenido omitido]" : cleaned;
}

/** Free text coming from users or providers: sanitized, injection dropped. */
function safeText(value: string, maxLength: number): string {
  const cleaned = sanitizeFactText(value, maxLength);
  return containsInjection(cleaned) ? "" : cleaned;
}
