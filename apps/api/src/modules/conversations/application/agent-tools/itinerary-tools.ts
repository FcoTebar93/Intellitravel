import {
  placeCategorySchema,
  travelModeSchema,
  type Itinerary,
  type Place,
} from "@intellitravel/contracts";
import { z } from "zod";
import {
  containsInjection,
  categoryLabel,
  sanitizeFactText,
} from "../../../assistant/place-facts.js";
import type {
  CompareRouteOrder,
  RouteDirection,
  RouteOrderComparison,
} from "../../../itineraries/application/compare-route-order.js";
import type { GetCurrentItinerary } from "../../../itineraries/application/get-current-itinerary.js";
import { ItineraryNotFoundError } from "../../../itineraries/application/itinerary-errors.js";
import {
  evaluableDayOfItinerary,
  formatDuration,
  renderEvaluation,
  renderGaps,
  renderSchedule,
  safeName,
} from "../../../itineraries/application/itinerary-analysis.js";
import {
  placeFromSnapshot,
  type ModifyItinerary,
  type ResolvedItineraryChange,
} from "../../../itineraries/application/modify-itinerary.js";
import {
  indoorCategories,
  outdoorCategories,
  type SearchAlternatives,
} from "../../../itineraries/application/search-alternatives.js";
import {
  calculateDaySchedule,
  formatClockTime,
  knownWalkingOfDay,
  parseClockTime,
  scheduleStopsOfDay,
  type ScheduleGap,
} from "../../../itineraries/domain/day-schedule.js";
import {
  evaluateDays,
  mergeGaps,
} from "../../../itineraries/domain/itinerary-evaluation.js";
import type { GetPlace } from "../../../places/application/get-place.js";
import { defineAgentTool, type RegisteredAgentTool } from "./agent-tool.js";
import type { PendingProposalStore } from "./pending-proposals.js";

export interface ItineraryToolDependencies {
  getCurrentItinerary: GetCurrentItinerary;
  modifyItinerary: ModifyItinerary;
  compareRouteOrder: CompareRouteOrder;
  searchAlternatives: SearchAlternatives;
  getPlace: GetPlace;
  pendingProposals: PendingProposalStore;
}

export const itineraryToolNames = {
  calculateDaySchedule: "calculate_day_schedule",
  evaluateItinerary: "evaluate_itinerary",
  getRoute: "get_route",
  searchAlternatives: "search_alternatives",
  proposeChanges: "propose_itinerary_changes",
  applyChanges: "apply_itinerary_changes",
} as const;

const dayNumberSchema = z.number().int().min(1).max(7);
const positionSchema = z.number().int().min(1).max(8);
const maxAlternatives = 5;
const searchableCategorySchema = placeCategorySchema.exclude(["other"]);
const maxText = 3000;

/** Stops with no usable data produce a clear "no itinerary" answer, not an error. */
const noItineraryText =
  "Todavía no hay itinerario con paradas, así que no puedo calcular tiempos: usa «Generar itinerario».";

const gapTextSchema = z.string().max(400);

const directionSchema = z.object({
  minutes: z.number().int().min(0).nullable(),
  meters: z.number().int().min(0).nullable(),
  source: z.enum(["persisted", "routing", "unavailable"]),
  isEstimate: z.boolean(),
});

/** Structured changes: stops are addressed by position, new places by known id. */
export const proposedChangeSchema = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.literal("remove"),
    dayNumber: dayNumberSchema,
    position: positionSchema,
  }),
  z.strictObject({
    action: z.literal("add"),
    dayNumber: dayNumberSchema,
    placeId: z.uuid(),
  }),
  z.strictObject({
    action: z.literal("replace"),
    dayNumber: dayNumberSchema,
    position: positionSchema,
    withPlaceId: z.uuid(),
  }),
  z.strictObject({
    action: z.literal("move"),
    dayNumber: dayNumberSchema,
    position: positionSchema,
    toDayNumber: dayNumberSchema,
  }),
]);

async function loadItinerary(
  deps: ItineraryToolDependencies,
  tripId: string,
): Promise<Itinerary | null> {
  try {
    return await deps.getCurrentItinerary.execute(tripId);
  } catch (error) {
    if (error instanceof ItineraryNotFoundError) {
      return null;
    }
    throw error;
  }
}

function hasStops(itinerary: Itinerary | null): itinerary is Itinerary {
  return (
    itinerary !== null && itinerary.days.some((day) => day.stops.length > 0)
  );
}

/** Tools that read or reason about the current itinerary and propose changes. */
export function createItineraryTools(
  deps: ItineraryToolDependencies,
): RegisteredAgentTool[] {
  const calculateSchedule = defineAgentTool({
    name: itineraryToolNames.calculateDaySchedule,
    description:
      "Calcula a qué hora llega a cada parada y a qué hora termina el día si sale a una hora dada (HH:MM, 24 h), con duraciones de visita y trayectos a pie del itinerario. No conoce horarios de apertura. Úsalo para «si salgo a las 9:00…».",
    inputSchema: z.strictObject({
      startTime: z.string().regex(/^([01]?\d|2[0-3]):[0-5]\d$/),
      dayNumber: dayNumberSchema.optional(),
    }),
    outputSchema: z.object({
      hasItinerary: z.boolean(),
      schedules: z
        .array(
          z.object({
            dayNumber: dayNumberSchema,
            startTime: z.string(),
            endTime: z.string(),
            visitMinutes: z.number().int().min(0),
            travelMinutes: z.number().int().min(0),
            stops: z
              .array(
                z.object({
                  position: positionSchema,
                  name: z.string().max(120),
                  arrival: z.string(),
                  departure: z.string(),
                }),
              )
              .max(8),
          }),
        )
        .max(7),
      gaps: z.array(gapTextSchema).max(8),
      text: z.string().max(maxText),
    }),
    async execute(input, context) {
      const itinerary = await loadItinerary(deps, context.trip.id);
      if (!hasStops(itinerary)) {
        return {
          hasItinerary: false,
          schedules: [],
          gaps: [],
          text: noItineraryText,
        };
      }
      const startMinutes = parseClockTime(input.startTime);
      if (startMinutes === null) {
        throw new Error("Invalid start time.");
      }

      const days = itinerary.days.filter(
        (day) =>
          day.stops.length > 0 &&
          (input.dayNumber === undefined || day.dayNumber === input.dayNumber),
      );
      if (days.length === 0) {
        return {
          hasItinerary: true,
          schedules: [],
          gaps: [],
          text: "El día indicado no tiene paradas en el itinerario actual.",
        };
      }

      const schedules = days.map((day) => ({
        day,
        schedule: calculateDaySchedule({
          stops: scheduleStopsOfDay(day),
          known: knownWalkingOfDay(day),
          startMinutes,
          transportMode: context.trip.transportMode,
        }),
      }));
      const gaps = mergeGaps(schedules.map((entry) => entry.schedule.gaps));
      const single = schedules.length === 1;
      const lines = schedules.map(({ day, schedule }) =>
        single
          ? renderSchedule(day.dayNumber, schedule, { withGaps: false })
          : `Día ${day.dayNumber}: sale a las ${formatClockTime(schedule.startMinutes)} y termina hacia las ${formatClockTime(schedule.endMinutes)} (visitas ${schedule.visitMinutes} min + trayectos a pie ${schedule.travelMinutes} min).`,
      );
      const gapSentence = renderGaps(gaps);

      return {
        hasItinerary: true,
        schedules: schedules.map(({ day, schedule }) => ({
          dayNumber: day.dayNumber,
          startTime: formatClockTime(schedule.startMinutes),
          endTime: formatClockTime(schedule.endMinutes),
          visitMinutes: schedule.visitMinutes,
          travelMinutes: schedule.travelMinutes,
          stops: schedule.entries.map((entry) => ({
            position: entry.position,
            name: safeName(entry.name),
            arrival: formatClockTime(entry.arrivalMinutes),
            departure: formatClockTime(entry.departureMinutes),
          })),
        })),
        gaps: gaps.map(gapToText),
        text: [...lines, gapSentence]
          .filter((part) => part.length > 0)
          .join(" ")
          .slice(0, maxText),
      };
    },
    summarize: (output) => output.text,
    isEmpty: (output) => output.schedules.length === 0,
  });

  const evaluate = defineAgentTool({
    name: itineraryToolNames.evaluateItinerary,
    description:
      "Evalúa el itinerario actual: minutos de visita + trayectos a pie por día (incluye desplazamientos), si cada día excede el presupuesto o está cargado, trayectos largos y qué datos no están verificados (horarios de apertura, tiempos estimados). Úsalo para «cuánto tiempo incluyendo desplazamientos» o «revisa si las duraciones son realistas».",
    inputSchema: z.strictObject({ dayNumber: dayNumberSchema.optional() }),
    outputSchema: z.object({
      hasItinerary: z.boolean(),
      days: z
        .array(
          z.object({
            dayNumber: dayNumberSchema,
            stopCount: z.number().int().min(0),
            visitMinutes: z.number().int().min(0),
            travelMinutes: z.number().int().min(0),
            totalMinutes: z.number().int().min(0),
            budgetMinutes: z.number().int().min(1),
            load: z.enum(["ok", "heavy", "overloaded"]),
            tooManyStopsForPace: z.boolean(),
            longLegs: z
              .array(
                z.object({
                  from: z.string().max(120),
                  to: z.string().max(120),
                  minutes: z.number().int().min(0),
                }),
              )
              .max(8),
            routedLegs: z.number().int().min(0),
            estimatedLegs: z.number().int().min(0),
          }),
        )
        .max(7),
      gaps: z.array(gapTextSchema).max(8),
      text: z.string().max(maxText),
    }),
    async execute(input, context) {
      const itinerary = await loadItinerary(deps, context.trip.id);
      if (!hasStops(itinerary)) {
        return {
          hasItinerary: false,
          days: [],
          gaps: [],
          text: noItineraryText,
        };
      }
      const days = itinerary.days.filter(
        (day) =>
          day.stops.length > 0 &&
          (input.dayNumber === undefined || day.dayNumber === input.dayNumber),
      );
      if (days.length === 0) {
        return {
          hasItinerary: true,
          days: [],
          gaps: [],
          text: "El día indicado no tiene paradas en el itinerario actual.",
        };
      }

      const evaluation = evaluateDays(
        days.map(evaluableDayOfItinerary),
        context.trip.pace,
      );
      return {
        hasItinerary: true,
        days: evaluation.days.map((day) => ({
          dayNumber: day.dayNumber,
          stopCount: day.stopCount,
          visitMinutes: day.budget.visitMinutes,
          travelMinutes: day.budget.travelMinutes,
          totalMinutes: day.budget.totalMinutes,
          budgetMinutes: day.budgetMinutes,
          load: day.load,
          tooManyStopsForPace: day.tooManyStopsForPace,
          longLegs: day.longLegs.slice(0, 8).map((leg) => ({
            from: safeName(leg.fromName),
            to: safeName(leg.toName),
            minutes: leg.minutes,
          })),
          routedLegs: day.routedLegs,
          estimatedLegs: day.estimatedLegs,
        })),
        gaps: evaluation.gaps.map(gapToText),
        text: renderEvaluation(evaluation).slice(0, maxText),
      };
    },
    summarize: (output) => output.text,
    isEmpty: (output) => output.days.length === 0,
  });

  const getRoute = defineAgentTool({
    name: itineraryToolNames.getRoute,
    description:
      "Compara el tiempo de ir de la parada A a la B frente a B a A (misma jornada, por posición de parada) con el router o los trayectos guardados. Si no hay dato, lo dice. No reoptimiza el resto del día.",
    inputSchema: z.strictObject({
      dayNumber: dayNumberSchema,
      positionA: positionSchema,
      positionB: positionSchema,
      mode: travelModeSchema.optional(),
    }),
    outputSchema: z.object({
      compared: z.boolean(),
      faster: z.enum(["forward", "backward", "same", "unknown"]),
      differenceMinutes: z.number().int().min(0).nullable(),
      forward: directionSchema.nullable(),
      backward: directionSchema.nullable(),
      text: z.string().max(maxText),
    }),
    async execute(input, context) {
      const itinerary = await loadItinerary(deps, context.trip.id);
      if (!hasStops(itinerary)) {
        return {
          compared: false,
          faster: "unknown" as const,
          differenceMinutes: null,
          forward: null,
          backward: null,
          text: noItineraryText,
        };
      }
      const result = await deps.compareRouteOrder.execute({
        itinerary,
        dayNumber: input.dayNumber,
        positionA: input.positionA,
        positionB: input.positionB,
        mode: input.mode ?? "walking",
      });
      if (result.kind === "invalid") {
        return {
          compared: false,
          faster: "unknown" as const,
          differenceMinutes: null,
          forward: null,
          backward: null,
          text: result.reason,
        };
      }

      const { comparison } = result;
      return {
        compared: true,
        faster: comparison.faster,
        differenceMinutes: comparison.differenceMinutes,
        forward: comparison.forward,
        backward: comparison.backward,
        text: renderRouteComparison(comparison),
      };
    },
    summarize: (output) => output.text,
    isEmpty: (output) => !output.compared,
  });

  const searchAlternatives = defineAgentTool({
    name: itineraryToolNames.searchAlternatives,
    description:
      "Busca alternativas cerca del itinerario (o del día indicado) que no estén ya en él, ordenadas por afinidad con el viaje. Con indoor=true usa categorías normalmente cubiertas (museos, restaurantes, ocio nocturno). Devuelve ids para propose_itinerary_changes y las paradas al aire libre que podrían sustituirse. Úsalo ante lluvia o restricciones.",
    inputSchema: z.strictObject({
      indoor: z.boolean().optional(),
      categories: z.array(searchableCategorySchema).min(1).max(4).optional(),
      dayNumber: dayNumberSchema.optional(),
      limit: z.number().int().min(1).max(maxAlternatives).optional(),
    }),
    outputSchema: z.object({
      candidates: z
        .array(
          z.object({
            id: z.uuid(),
            name: z.string().min(1).max(120),
            category: placeCategorySchema,
            distanceMeters: z.number().int().min(0),
          }),
        )
        .max(maxAlternatives),
      replaceableStops: z
        .array(
          z.object({
            dayNumber: dayNumberSchema,
            position: positionSchema,
            name: z.string().max(120),
            category: placeCategorySchema,
          }),
        )
        .max(8),
      text: z.string().max(maxText),
    }),
    async execute(input, context) {
      const itinerary = await loadItinerary(deps, context.trip.id);
      const categories = input.categories ?? [...indoorCategories];
      const found = await deps.searchAlternatives.execute({
        trip: context.trip,
        itinerary,
        categories,
        ...(input.dayNumber === undefined
          ? {}
          : { dayNumber: input.dayNumber }),
        limit: input.limit ?? maxAlternatives,
      });

      const candidates = found
        // Provider text is untrusted: a name that gives orders is dropped.
        .filter(({ place }) => !containsInjection(place.name))
        .map(({ place, distanceMeters }) => ({
          id: place.id,
          name: sanitizeFactText(place.name, 120),
          category: place.category,
          distanceMeters,
        }))
        .filter((candidate) => candidate.name.length > 0);
      for (const candidate of candidates) {
        context.knownPlaceIds.add(candidate.id);
      }

      const replaceableStops = (itinerary?.days ?? [])
        .filter(
          (day) =>
            input.dayNumber === undefined || day.dayNumber === input.dayNumber,
        )
        .flatMap((day) =>
          day.stops
            .filter(
              (stop) =>
                outdoorCategories.includes(stop.place.category) &&
                !categories.includes(stop.place.category),
            )
            .map((stop) => ({
              dayNumber: day.dayNumber,
              position: stop.position,
              name: safeName(stop.place.name),
              category: stop.place.category,
            })),
        )
        .slice(0, 8);

      const list = candidates
        .map(
          (candidate) =>
            `${candidate.name} (${categoryLabel(candidate.category)}, a ~${candidate.distanceMeters} m)`,
        )
        .join("; ");
      const outdoors =
        replaceableStops.length > 0
          ? ` Paradas al aire libre según su categoría: ${replaceableStops
              .map(
                (stop) =>
                  `${stop.name} (día ${stop.dayNumber}, posición ${stop.position})`,
              )
              .join("; ")}.`
          : "";
      const text =
        candidates.length === 0
          ? "No he encontrado alternativas nuevas cerca con esas categorías."
          : `Alternativas cercanas que aún no están en el itinerario (datos del proveedor de lugares): ${list}.${outdoors} No verificado: horarios de apertura ni si el lugar es realmente interior (solo uso su categoría: museo/restaurante/ocio ≈ cubierto; templo/parque/mirador ≈ exterior).`;

      return { candidates, replaceableStops, text: text.slice(0, maxText) };
    },
    summarize: (output) => output.text,
    summarizeForPlanner: (output) =>
      [
        output.candidates
          .map((candidate) => `placeId=${candidate.id} · ${candidate.name}`)
          .join("\n"),
        output.replaceableStops
          .map(
            (stop) =>
              `reemplazable: día ${stop.dayNumber} posición ${stop.position} · ${stop.name}`,
          )
          .join("\n"),
      ]
        .filter((part) => part.length > 0)
        .join("\n") || "Sin resultados.",
    isEmpty: (output) => output.candidates.length === 0,
  });

  const propose = defineAgentTool({
    name: itineraryToolNames.proposeChanges,
    description:
      "Propone cambios (quitar, añadir, sustituir o mover paradas) SIN guardarlos: devuelve qué cambiaría y el tiempo estimado antes/después. Las paradas se indican por día y posición; los lugares nuevos por placeId conocido (de search_alternatives o del itinerario). Máximo 4 cambios, todos o ninguno.",
    inputSchema: z.strictObject({
      changes: z.array(proposedChangeSchema).min(1).max(4),
    }),
    outputSchema: z.object({
      proposed: z.boolean(),
      baseRevision: z.number().int().min(1).nullable(),
      text: z.string().max(maxText),
    }),
    async execute(input, context) {
      const itinerary = await loadItinerary(deps, context.trip.id);
      if (!hasStops(itinerary)) {
        return { proposed: false, baseRevision: null, text: noItineraryText };
      }

      const resolved: ResolvedItineraryChange[] = [];
      for (const change of input.changes) {
        if (change.action === "remove" || change.action === "move") {
          resolved.push(change);
          continue;
        }
        const placeId =
          change.action === "add" ? change.placeId : change.withPlaceId;
        const place = resolvePlace(
          deps,
          itinerary,
          context.knownPlaceIds,
          placeId,
        );
        if (place === null) {
          return {
            proposed: false,
            baseRevision: null,
            text: "No puedo proponer ese cambio: el lugar no es uno de los conocidos en este turno. No he cambiado nada.",
          };
        }
        resolved.push(
          change.action === "add"
            ? { action: "add", dayNumber: change.dayNumber, place }
            : {
                action: "replace",
                dayNumber: change.dayNumber,
                position: change.position,
                place,
              },
        );
      }

      const prepared = deps.modifyItinerary.prepareChanges({
        trip: context.trip,
        itinerary,
        changes: resolved,
      });
      if (prepared.kind === "unchanged") {
        return {
          proposed: false,
          baseRevision: null,
          text: `${prepared.reply} No he cambiado nada.`,
        };
      }

      const result = deps.modifyItinerary.propose(
        prepared.change,
        context.trip.pace,
      );
      if (result.kind !== "proposed") {
        return {
          proposed: false,
          baseRevision: null,
          text: "No se pudo preparar la propuesta.",
        };
      }
      await deps.pendingProposals.set(context.trip.id, {
        change: prepared.change,
        baseRevision: result.proposal.baseRevision,
      });
      return {
        proposed: true,
        baseRevision: result.proposal.baseRevision,
        text: result.reply.slice(0, maxText),
      };
    },
    summarize: (output) => output.text,
    isEmpty: (output) => !output.proposed,
  });

  const apply = defineAgentTool({
    name: itineraryToolNames.applyChanges,
    description:
      "Aplica la última propuesta pendiente de propose_itinerary_changes en una sola revisión. Solo funciona si el viajero acaba de confirmarla expresamente; nunca la uses por iniciativa propia.",
    inputSchema: z.strictObject({ confirm: z.literal(true) }),
    outputSchema: z.object({
      applied: z.boolean(),
      revisionNumber: z.number().int().min(1).nullable(),
      text: z.string().max(maxText),
    }),
    async execute(_input, context) {
      const refuse = (text: string) => ({
        applied: false,
        revisionNumber: null,
        text,
      });
      if (context.writeAuthorized !== true) {
        return refuse(
          "No he aplicado nada: solo guardo cambios cuando confirmas expresamente («aplica los cambios») una propuesta.",
        );
      }
      const pending = await deps.pendingProposals.get(context.trip.id);
      if (pending === null) {
        return refuse(
          "No tengo ninguna propuesta pendiente (puede haber caducado). Pídemela de nuevo y la aplico si la confirmas.",
        );
      }

      const current = await loadItinerary(deps, context.trip.id);
      if (current === null || current.revisionNumber !== pending.baseRevision) {
        await deps.pendingProposals.clear(context.trip.id);
        return refuse(
          "La propuesta ya no es válida porque el itinerario ha cambiado desde que te la mostré. No he aplicado nada; pídeme una propuesta nueva.",
        );
      }

      const result = await deps.modifyItinerary.commit(pending.change);
      await deps.pendingProposals.clear(context.trip.id);
      if (result.kind !== "updated") {
        return refuse(
          "No he podido aplicar la propuesta; no he cambiado nada.",
        );
      }
      if (context.effects) {
        context.effects.itineraryUpdated = true;
      }
      return {
        applied: true,
        revisionNumber: result.itinerary.revisionNumber,
        text: result.reply.slice(0, maxText),
      };
    },
    summarize: (output) => output.text,
  });

  return [
    calculateSchedule,
    evaluate,
    getRoute,
    searchAlternatives,
    propose,
    apply,
  ];
}

/** A place the tool may use: a known id of this turn, from the catalog or the itinerary. */
function resolvePlace(
  deps: ItineraryToolDependencies,
  itinerary: Itinerary,
  knownPlaceIds: ReadonlySet<string>,
  placeId: string,
): Place | null {
  if (!knownPlaceIds.has(placeId)) {
    return null;
  }
  try {
    return deps.getPlace.execute(placeId);
  } catch {
    // The in-memory catalog may have been reset: itinerary stops keep a snapshot.
    for (const day of itinerary.days) {
      const stop = day.stops.find((item) => item.placeId === placeId);
      if (stop) {
        return placeFromSnapshot(stop);
      }
    }
    return null;
  }
}

function gapToText(gap: ScheduleGap): string {
  return renderGaps([gap])
    .replace(/^No verificado: /, "")
    .replace(/\.$/, "");
}

function renderRouteComparison(comparison: RouteOrderComparison): string {
  const from = safeName(comparison.from.name);
  const to = safeName(comparison.to.name);
  const mode = modeLabel(comparison.mode);
  const head = `Día ${comparison.dayNumber}, ${mode}: «${from}» → «${to}» ${describeDirection(comparison.forward)}; «${to}» → «${from}» ${describeDirection(comparison.backward)}.`;
  let verdict: string;
  switch (comparison.faster) {
    case "same":
      verdict = "El tiempo es el mismo en los dos sentidos.";
      break;
    case "forward":
      verdict = `Es ${comparison.differenceMinutes} min más rápido ir de «${from}» a «${to}».`;
      break;
    case "backward":
      verdict = `Es ${comparison.differenceMinutes} min más rápido ir de «${to}» a «${from}».`;
      break;
    case "unknown":
      verdict =
        "No puedo decir qué sentido es más rápido: falta el tiempo de al menos un trayecto (no verificado).";
      break;
  }
  const estimated =
    comparison.forward.isEstimate || comparison.backward.isEstimate
      ? " Los tiempos del router son estimaciones, no tiempos reales de tráfico o paso."
      : "";
  return `${head} ${verdict}${estimated} Solo comparo ese tramo directo; no reoptimizo el resto del día.`;
}

function describeDirection(direction: RouteDirection): string {
  if (direction.minutes === null) {
    return "no verificado (sin tiempo del router)";
  }
  const source =
    direction.source === "persisted"
      ? "trayecto guardado en el itinerario"
      : "calculado ahora por el router";
  const meters = direction.meters === null ? "" : `, ${direction.meters} m`;
  return `~${formatDuration(direction.minutes)}${meters} (${source})`;
}

function modeLabel(mode: string): string {
  switch (mode) {
    case "walking":
      return "a pie";
    case "cycling":
      return "en bici";
    case "driving":
      return "en coche";
    case "transit":
      return "en transporte público";
    default:
      return sanitizeFactText(mode, 20);
  }
}
