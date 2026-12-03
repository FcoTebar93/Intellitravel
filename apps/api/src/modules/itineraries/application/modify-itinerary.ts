import { Inject, Injectable } from "@nestjs/common";
import {
  itinerarySchema,
  type Itinerary,
  type ItineraryDay,
  type ItineraryStop,
  type Place,
  type PlaceCategory,
  type TravelMode,
  type Trip,
} from "@travelmind/contracts";
import { randomUUID } from "node:crypto";
import { sanitizeFactText } from "../../assistant/place-facts.js";
import { SearchPlaces } from "../../places/application/search-places.js";
import { PlacesRequestError } from "../../places/places-provider.js";
import { ROUTING_PROVIDER } from "../../routing/routing.tokens.js";
import type { RoutingProvider } from "../../routing/routing-provider.js";
import { MAX_STOPS_PER_DAY, visitMinutesFor } from "../domain/pace.js";
import { parseItineraryEdit } from "../domain/parse-itinerary-edit.js";
import {
  buildItineraryDay,
  type PlannedDayStop,
} from "./itinerary-day-builder.js";
import {
  ITINERARIES_REPOSITORY,
  type ItinerariesRepository,
} from "./itineraries.repository.js";

const searchRadiusMeters = 10_000;
const searchLimit = 40;
const searchCategories: PlaceCategory[] = [
  "museum",
  "restaurant",
  "nightlife",
  "park",
  "temple",
  "viewpoint",
];
const maxWarnings = 20;
const addedReason = "Añadido a petición del viajero.";

export type ModifyItineraryResult =
  | { kind: "updated"; itinerary: Itinerary; reply: string }
  | { kind: "unchanged"; reply: string; clarification: boolean };

interface LocatedStop {
  dayNumber: number;
  index: number;
  name: string;
  placeId: string;
}

interface Unchanged {
  kind: "unchanged";
  reply: string;
  clarification: boolean;
}

/**
 * Applies one add, remove or move and stores a new revision. Earlier revisions
 * stay as they were. Only the days that gained or lost a stop are routed again.
 */
@Injectable()
export class ModifyItinerary {
  constructor(
    @Inject(SearchPlaces) private readonly searchPlaces: SearchPlaces,
    @Inject(ROUTING_PROVIDER) private readonly routing: RoutingProvider,
    @Inject(ITINERARIES_REPOSITORY)
    private readonly itineraries: ItinerariesRepository,
  ) {}

  async execute(input: {
    trip: Trip;
    itinerary: Itinerary | null;
    text: string;
    placeNameHint: string | null;
    selectedPlace: Place | null;
  }): Promise<ModifyItineraryResult> {
    const edit = parseItineraryEdit({
      text: input.text,
      placeNameHint: input.placeNameHint,
    });
    if (edit.action === "unclear") {
      return unchanged(clarifyHow(), true);
    }
    if (input.itinerary === null) {
      return unchanged(
        "Todavía no hay un itinerario. Pulsa «Generar itinerario»; después puedo añadir, quitar o mover paradas.",
        true,
      );
    }

    const itinerary = input.itinerary;
    switch (edit.action) {
      case "remove":
        return this.remove(input.trip, itinerary, edit, input.selectedPlace);
      case "add":
        return this.add(input.trip, itinerary, edit, input.selectedPlace);
      case "move":
        return this.move(input.trip, itinerary, edit, input.selectedPlace);
    }
  }

  private async remove(
    trip: Trip,
    itinerary: Itinerary,
    edit: { placeName: string | null; dayNumber: number | null },
    selected: Place | null,
  ): Promise<ModifyItineraryResult> {
    const located = locateStop(
      itinerary,
      edit.placeName,
      selected,
      edit.dayNumber,
    );
    if (located.kind !== "one") {
      return unchanged(located.reply, true);
    }

    const drafts = draftsByDay(itinerary);
    const dayDrafts = drafts.get(located.stop.dayNumber);
    dayDrafts?.splice(located.stop.index, 1);
    const name = label(located.stop.name);
    return this.persist({
      trip,
      itinerary,
      drafts,
      affected: [located.stop.dayNumber],
      places: [],
      summaryLead: `Quitada «${name}» del día ${located.stop.dayNumber}.`,
      reply: (revision, verified) =>
        `He quitado «${name}» del día ${located.stop.dayNumber}. Nueva revisión ${revision}; la anterior se conserva. ${routeSentence(verified)}`,
    });
  }

  private async add(
    trip: Trip,
    itinerary: Itinerary,
    edit: { placeName: string | null; dayNumber: number | null },
    selected: Place | null,
  ): Promise<ModifyItineraryResult> {
    if (edit.placeName !== null) {
      const named = locateStop(itinerary, edit.placeName, selected, null);
      if (named.kind === "one") {
        return unchanged(
          `«${label(named.stop.name)}» ya está en el día ${named.stop.dayNumber}. No lo duplico.`,
          true,
        );
      }
      if (named.kind === "ambiguous") {
        return unchanged(
          `«${label(edit.placeName)}» ya está en más de un día. No lo duplico.`,
          true,
        );
      }
    }

    const resolved = await this.resolveNewPlace(trip, edit.placeName, selected);
    if (resolved.kind !== "place") {
      return unchanged(resolved.reply, resolved.clarification);
    }

    const existing = findByPlaceId(itinerary, resolved.place.id);
    if (existing) {
      return unchanged(
        `«${label(existing.name)}» ya está en el día ${existing.dayNumber}. No lo duplico.`,
        true,
      );
    }

    const target = resolveTargetDay(itinerary, edit.dayNumber);
    if (target.kind !== "day") {
      return unchanged(target.reply, true);
    }

    const drafts = draftsByDay(itinerary);
    const dayDrafts = drafts.get(target.dayNumber) ?? [];
    if (dayDrafts.length >= MAX_STOPS_PER_DAY) {
      return unchanged(
        `El día ${target.dayNumber} ya tiene ${MAX_STOPS_PER_DAY} paradas, que es el máximo. Quita una antes de añadir otra.`,
        true,
      );
    }

    dayDrafts.push({
      place: resolved.place,
      visitMinutes: visitMinutesFor(resolved.place.category, trip.pace),
      reason: addedReason,
    });
    drafts.set(target.dayNumber, dayDrafts);
    const name = label(resolved.place.name);
    return this.persist({
      trip,
      itinerary,
      drafts,
      affected: [target.dayNumber],
      places: [resolved.place],
      summaryLead: `Añadida «${name}» al día ${target.dayNumber}.`,
      reply: (revision, verified) =>
        `He añadido «${name}» al día ${target.dayNumber}. Nueva revisión ${revision}; la anterior se conserva. ${routeSentence(verified)}`,
    });
  }

  private async move(
    trip: Trip,
    itinerary: Itinerary,
    edit: { placeName: string | null; dayNumber: number | null },
    selected: Place | null,
  ): Promise<ModifyItineraryResult> {
    const located = locateStop(itinerary, edit.placeName, selected, null);
    if (located.kind !== "one") {
      return unchanged(located.reply, true);
    }
    if (edit.dayNumber === null) {
      return unchanged(
        `¿A qué día muevo «${label(located.stop.name)}»? Este itinerario tiene los días ${dayList(itinerary)}.`,
        true,
      );
    }

    const target = resolveTargetDay(itinerary, edit.dayNumber);
    if (target.kind !== "day") {
      return unchanged(target.reply, true);
    }
    if (target.dayNumber === located.stop.dayNumber) {
      return unchanged(
        `«${label(located.stop.name)}» ya está en el día ${target.dayNumber}.`,
        true,
      );
    }

    const drafts = draftsByDay(itinerary);
    const source = drafts.get(located.stop.dayNumber) ?? [];
    const destination = drafts.get(target.dayNumber) ?? [];
    if (destination.length >= MAX_STOPS_PER_DAY) {
      return unchanged(
        `El día ${target.dayNumber} ya tiene ${MAX_STOPS_PER_DAY} paradas, que es el máximo. Quita una antes de mover otra.`,
        true,
      );
    }

    const [moved] = source.splice(located.stop.index, 1);
    if (!moved) {
      return unchanged(clarifyHow(), true);
    }
    destination.push(moved);
    const name = label(moved.place.name);
    return this.persist({
      trip,
      itinerary,
      drafts,
      affected: [located.stop.dayNumber, target.dayNumber],
      places: [],
      summaryLead: `Movida «${name}» al día ${target.dayNumber}.`,
      reply: (revision, verified) =>
        `He movido «${name}» al día ${target.dayNumber}. Nueva revisión ${revision}; la anterior se conserva. ${routeSentence(verified)}`,
    });
  }

  private async resolveNewPlace(
    trip: Trip,
    placeName: string | null,
    selected: Place | null,
  ): Promise<
    | { kind: "place"; place: Place }
    | { kind: "reply"; reply: string; clarification: boolean }
  > {
    if (placeName === null) {
      return selected
        ? { kind: "place", place: selected }
        : {
            kind: "reply",
            clarification: true,
            reply:
              "¿Qué lugar añado? Selecciónalo en el mapa o dime su nombre.",
          };
    }

    if (selected && namesMatch(selected.name, placeName)) {
      return { kind: "place", place: selected };
    }

    if (trip.destinationLat === null || trip.destinationLon === null) {
      return {
        kind: "reply",
        clarification: true,
        reply:
          "El destino del viaje no tiene coordenadas, así que no puedo buscar un lugar nuevo.",
      };
    }

    try {
      const found = await this.searchPlaces.execute({
        lat: trip.destinationLat,
        lon: trip.destinationLon,
        radiusMeters: searchRadiusMeters,
        categories: searchCategories,
        limit: searchLimit,
      });
      const wanted = normalizeName(placeName);
      const exact = found.places.filter(
        (place) => normalizeName(place.name) === wanted,
      );
      const pool =
        exact.length > 0
          ? exact
          : found.places.filter((place) => namesMatch(place.name, placeName));
      const unique = uniqueById(pool);
      const only = unique[0];
      if (unique.length === 1 && only) {
        return { kind: "place", place: only };
      }
      if (unique.length > 1) {
        return {
          kind: "reply",
          clarification: true,
          reply: `Hay varios lugares que coinciden con «${label(placeName)}». Selecciona uno en el mapa.`,
        };
      }
      return {
        kind: "reply",
        clarification: true,
        reply: `No encuentro un lugar llamado «${label(placeName)}» cerca del destino. Selecciónalo en el mapa o dime el nombre exacto.`,
      };
    } catch (error) {
      if (error instanceof PlacesRequestError) {
        return {
          kind: "reply",
          clarification: true,
          reply:
            "Ahora mismo no puedo buscar lugares cerca del destino, así que no he cambiado el itinerario.",
        };
      }
      throw error;
    }
  }

  private async persist(input: {
    trip: Trip;
    itinerary: Itinerary;
    drafts: Map<number, PlannedDayStop[]>;
    affected: number[];
    places: Place[];
    summaryLead: string;
    reply: (revision: number, walkingVerified: boolean) => string;
  }): Promise<ModifyItineraryResult> {
    const affected = new Set(input.affected);
    const warnings = input.itinerary.warnings.filter(
      (warning) =>
        !/ estimates were unavailable for /.test(warning) &&
        !mentionsAffectedDay(warning, affected),
    );
    const unavailableModes = new Map<TravelMode, number>();
    const routingQuota = { limited: false };
    const days: ItineraryDay[] = [];

    for (const day of input.itinerary.days) {
      if (affected.has(day.dayNumber)) {
        days.push(
          await buildItineraryDay(this.routing, {
            dayNumber: day.dayNumber,
            title: day.title,
            stops: input.drafts.get(day.dayNumber) ?? [],
            warnings,
            unavailableModes,
            routingQuota,
          }),
        );
      } else {
        days.push(cloneDay(day));
      }
    }

    if (routingQuota.limited) {
      warnings.push(
        "Routing quota or rate limit reached; later segments have no route estimates. Try again later or raise the Routes API quota.",
      );
    }
    for (const [mode, count] of unavailableModes) {
      warnings.push(
        `${mode} estimates were unavailable for ${count} segment(s).`,
      );
    }

    const saved = await this.itineraries.saveRevision({
      tripId: input.trip.id,
      planningSummary: mergeSummary(
        input.summaryLead,
        input.itinerary.planningSummary,
      ),
      createdBy: "user",
      warnings: warnings.slice(0, maxWarnings).map(clampWarning),
      places: input.places,
      days,
    });
    const itinerary = itinerarySchema.parse(saved);
    return {
      kind: "updated",
      itinerary,
      reply: input.reply(
        itinerary.revisionNumber,
        !unavailableModes.has("walking"),
      ),
    };
  }
}

function locateStop(
  itinerary: Itinerary,
  placeName: string | null,
  selected: Place | null,
  dayNumber: number | null,
):
  | { kind: "one"; stop: LocatedStop }
  | { kind: "none" | "ambiguous"; reply: string } {
  let matches = collectStops(itinerary, placeName, selected);
  if (placeName !== null) {
    const wanted = normalizeName(placeName);
    const exact = matches.filter((stop) => normalizeName(stop.name) === wanted);
    if (exact.length > 0) {
      matches = exact;
    }
  }
  if (dayNumber !== null) {
    const onDay = matches.filter((stop) => stop.dayNumber === dayNumber);
    if (matches.length > 0 && onDay.length === 0) {
      return {
        kind: "none",
        reply: `Esa parada no está en el día ${dayNumber}.`,
      };
    }
    matches = onDay;
  }

  const chosen = matches[0];
  if (matches.length === 1 && chosen) {
    return { kind: "one", stop: chosen };
  }
  if (matches.length === 0) {
    return {
      kind: "none",
      reply: placeName
        ? `No encuentro «${label(placeName)}» en el itinerario. Dime el nombre exacto de una parada o selecciónala en el mapa.`
        : "¿Qué parada quito o muevo? Dime su nombre o selecciónala en el mapa.",
    };
  }
  return {
    kind: "ambiguous",
    reply:
      "Hay más de una parada que coincide. Indica el día, por ejemplo «del día 1».",
  };
}

function collectStops(
  itinerary: Itinerary,
  placeName: string | null,
  selected: Place | null,
): LocatedStop[] {
  const all = listStops(itinerary);
  if (placeName === null) {
    return selected ? all.filter((stop) => stop.placeId === selected.id) : [];
  }

  const byName = all.filter((stop) => namesMatch(stop.name, placeName));
  if (byName.length > 0) {
    return byName;
  }
  if (selected && namesMatch(selected.name, placeName)) {
    return all.filter((stop) => stop.placeId === selected.id);
  }
  return [];
}

function listStops(itinerary: Itinerary): LocatedStop[] {
  const stops: LocatedStop[] = [];
  for (const day of itinerary.days) {
    day.stops.forEach((stop, index) => {
      stops.push({
        dayNumber: day.dayNumber,
        index,
        name: stop.place.name,
        placeId: stop.placeId,
      });
    });
  }
  return stops;
}

function findByPlaceId(
  itinerary: Itinerary,
  placeId: string,
): LocatedStop | null {
  return listStops(itinerary).find((stop) => stop.placeId === placeId) ?? null;
}

function resolveTargetDay(
  itinerary: Itinerary,
  dayNumber: number | null,
): { kind: "day"; dayNumber: number } | Unchanged {
  if (dayNumber === null) {
    const only = itinerary.days.length === 1 ? itinerary.days[0] : undefined;
    if (only) {
      return { kind: "day", dayNumber: only.dayNumber };
    }
    return unchanged(
      `¿En qué día? Este itinerario tiene los días ${dayList(itinerary)}.`,
      true,
    );
  }

  if (!itinerary.days.some((day) => day.dayNumber === dayNumber)) {
    return unchanged(
      `El día ${dayNumber} no está en este itinerario (días ${dayList(itinerary)}).`,
      true,
    );
  }
  return { kind: "day", dayNumber };
}

function draftsByDay(itinerary: Itinerary): Map<number, PlannedDayStop[]> {
  return new Map(
    itinerary.days.map((day) => [
      day.dayNumber,
      day.stops.map((stop) => ({
        place: placeFromSnapshot(stop),
        visitMinutes: stop.estimatedVisitMinutes,
        reason: stop.reason,
      })),
    ]),
  );
}

function placeFromSnapshot(stop: ItineraryStop): Place {
  return {
    id: stop.place.id,
    provider: stop.place.provider,
    providerPlaceId: stop.place.providerPlaceId,
    name: stop.place.name,
    category: stop.place.category,
    tags: [],
    latitude: stop.place.latitude,
    longitude: stop.place.longitude,
    address: null,
    website: null,
    wikipediaUrl: null,
    sourceUrl: stop.place.sourceUrl,
    attribution: "Datos del itinerario.",
    lastFetchedAt: "2026-01-01T00:00:00.000Z",
  };
}

function cloneDay(day: ItineraryDay): ItineraryDay {
  const ids = new Map(day.stops.map((stop) => [stop.id, randomUUID()]));
  const stops = day.stops.map((stop) => ({
    ...stop,
    id: ids.get(stop.id) ?? stop.id,
  }));
  const segments = day.segments.flatMap((segment) => {
    const toStopId = ids.get(segment.toStopId);
    if (!toStopId) {
      return [];
    }
    const fromStopId =
      segment.fromStopId === null
        ? null
        : (ids.get(segment.fromStopId) ?? null);
    if (segment.fromStopId !== null && fromStopId === null) {
      return [];
    }
    return [{ ...segment, id: randomUUID(), fromStopId, toStopId }];
  });
  return { ...day, id: randomUUID(), stops, segments };
}

function mentionsAffectedDay(
  warning: string,
  affected: ReadonlySet<number>,
): boolean {
  const match = /^Day (\d+)\b/.exec(warning);
  return match !== null && affected.has(Number(match[1]));
}

function dayList(itinerary: Itinerary): string {
  return itinerary.days.map((day) => String(day.dayNumber)).join(", ");
}

function mergeSummary(lead: string, previous: string): string {
  const combined = `${lead} ${previous}`.trim();
  return combined.length <= 500 ? combined : `${combined.slice(0, 499)}…`;
}

function clampWarning(warning: string): string {
  return warning.length <= 300 ? warning : `${warning.slice(0, 299)}…`;
}

function routeSentence(walkingVerified: boolean): string {
  return walkingVerified
    ? "He vuelto a calcular los trayectos afectados."
    : "No he podido verificar el tiempo de trayecto a pie; la revisión sí está guardada.";
}

function label(name: string): string {
  const safe = sanitizeFactText(name, 120);
  return safe.length > 0 ? safe : "parada";
}

function clarifyHow(): string {
  return "Puedo añadir, quitar o mover una parada concreta. Por ejemplo: «Quita Kiyomizu-dera» o, con un pin seleccionado, «Añade este lugar al día 2».";
}

function unchanged(reply: string, clarification: boolean): Unchanged {
  return { kind: "unchanged", reply, clarification };
}

function uniqueById(places: readonly Place[]): Place[] {
  const seen = new Set<string>();
  const unique: Place[] = [];
  for (const place of places) {
    if (!seen.has(place.id)) {
      seen.add(place.id);
      unique.push(place);
    }
  }
  return unique;
}

function normalizeName(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function namesMatch(candidate: string, wanted: string): boolean {
  const left = normalizeName(candidate);
  const right = normalizeName(wanted);
  // The candidate must contain the requested name. The reverse would treat
  // "Museo" as the same place as "Museo del Prado".
  return left === right || (right.length >= 3 && left.includes(right));
}
