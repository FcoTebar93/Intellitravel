import type { ItineraryDay } from "@intellitravel/contracts";
import {
  containsInjection,
  sanitizeFactText,
} from "../../assistant/place-facts.js";
import {
  formatClockTime,
  knownWalkingOfDay,
  scheduleStopsOfDay,
  type DaySchedule,
  type ScheduleGap,
} from "../domain/day-schedule.js";
import type {
  DayEvaluation,
  EvaluableDay,
  ItineraryEvaluation,
} from "../domain/itinerary-evaluation.js";
import type { ItineraryDiffEntry } from "../domain/itinerary-diff.js";

/**
 * Spanish, already sanitized text for schedules, evaluations and proposals.
 * Every sentence states what is derived from data and what was not verified.
 */

const maxListedNames = 4;

export function evaluableDayOfItinerary(day: ItineraryDay): EvaluableDay {
  return {
    dayNumber: day.dayNumber,
    stops: scheduleStopsOfDay(day),
    known: knownWalkingOfDay(day),
  };
}

/** Stop and place names come from providers: sanitized, injection replaced. */
export function safeName(value: string, maxLength = 120): string {
  const cleaned = sanitizeFactText(value, maxLength);
  if (cleaned.length === 0) {
    return "parada";
  }
  return containsInjection(cleaned) ? "[contenido omitido]" : cleaned;
}

export function formatDuration(minutes: number): string {
  const total = Math.max(0, Math.round(minutes));
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  if (hours === 0) {
    return `${rest} min`;
  }
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

export function renderGap(gap: ScheduleGap): string {
  switch (gap.kind) {
    case "opening_hours_unknown": {
      const names = gap.stops
        .slice(0, maxListedNames)
        .map((name) => safeName(name));
      const more =
        gap.stops.length > maxListedNames
          ? ` y ${gap.stops.length - maxListedNames} más`
          : "";
      return `horarios de apertura de ${names.join(", ")}${more} (el itinerario no los trae y no los doy por abiertos)`;
    }
    case "walking_estimated":
      return `${gap.legs} trayecto(s) sin tiempo calculado por el router: uso una estimación a pie en línea recta (×1,3)`;
    case "visit_durations_estimated":
      return "las duraciones de visita son estimaciones por categoría y ritmo, no datos del lugar";
    case "ends_after_midnight":
      return "el día termina pasada la medianoche";
    case "travel_mode_not_walking":
      return `los trayectos son a pie aunque el viaje esté en modo ${sanitizeFactText(gap.mode, 20)}`;
  }
}

export function renderGaps(gaps: readonly ScheduleGap[]): string {
  return gaps.length === 0
    ? ""
    : `No verificado: ${gaps.map(renderGap).join("; ")}.`;
}

/** One short line per day; used when many days share a bounded reply. */
function renderCompactDay(day: DayEvaluation): string {
  const { budget } = day;
  const state =
    day.load === "overloaded"
      ? `excede ${day.budgetMinutes} min (sobrecargado)`
      : day.load === "heavy"
        ? `dentro de ${day.budgetMinutes} min pero muy cargado`
        : `dentro de ${day.budgetMinutes} min`;
  const flags = [
    day.tooManyStopsForPace
      ? `más paradas que las ${day.recommendedStops} recomendadas`
      : "",
    day.longLegs.length > 0
      ? `trayecto largo: ${day.longLegs.map((leg) => `~${leg.minutes} min`).join(", ")}`
      : "",
  ].filter((flag) => flag.length > 0);
  return `Día ${day.dayNumber}: ${day.stopCount} parada(s), ~${budget.totalMinutes} min (visitas ${budget.visitMinutes} + trayectos ${budget.travelMinutes}); ${state}${flags.length > 0 ? `; ${flags.join("; ")}` : ""}.`;
}

export function renderDayEvaluation(day: DayEvaluation): string {
  const { budget } = day;
  let verdict: string;
  switch (day.load) {
    case "overloaded":
      verdict = `excede el presupuesto de ${day.budgetMinutes} min por ${budget.totalMinutes - day.budgetMinutes} min (día sobrecargado)`;
      break;
    case "heavy":
      verdict = `dentro del presupuesto de ${day.budgetMinutes} min pero muy cargado`;
      break;
    case "ok":
      verdict = `dentro del presupuesto de ${day.budgetMinutes} min`;
      break;
  }
  const parts = [
    `Día ${day.dayNumber}: ${day.stopCount} parada(s), ~${budget.totalMinutes} min en total (visitas ${budget.visitMinutes} min + trayectos a pie ${budget.travelMinutes} min); ${verdict}.`,
  ];
  if (day.tooManyStopsForPace) {
    parts.push(
      `Tiene ${day.stopCount} paradas, por encima de las ${day.recommendedStops} recomendadas para el ritmo del viaje.`,
    );
  }
  if (day.longLegs.length > 0) {
    parts.push(
      `Trayectos largos: ${day.longLegs
        .map(
          (leg) =>
            `${safeName(leg.fromName)} → ${safeName(leg.toName)} ~${leg.minutes} min (${leg.source === "routing" ? "calculado por el router" : "estimado"})`,
        )
        .join("; ")}.`,
    );
  }
  return parts.join(" ");
}

export function renderEvaluation(evaluation: ItineraryEvaluation): string {
  if (evaluation.days.length === 0) {
    return "No hay días con paradas que evaluar.";
  }
  const lines = evaluation.days.map(
    evaluation.days.length > 3 ? renderCompactDay : renderDayEvaluation,
  );
  const flagged = evaluation.days.filter((day) => day.load !== "ok");
  const summary =
    flagged.length === 0
      ? "Ningún día supera el presupuesto ni está cerca del límite."
      : `Días a revisar: ${flagged.map((day) => day.dayNumber).join(", ")}.`;
  return [...lines, summary, renderGaps(evaluation.gaps)]
    .filter((line) => line.length > 0)
    .join(" ");
}

export function renderSchedule(
  dayNumber: number,
  schedule: DaySchedule,
  options: { withGaps?: boolean } = {},
): string {
  const start = formatClockTime(schedule.startMinutes);
  const end = formatClockTime(schedule.endMinutes);
  const next = schedule.endMinutes >= 24 * 60 ? " (del día siguiente)" : "";
  const entries = schedule.entries
    .map((entry) => {
      const walk =
        entry.travelFromPreviousMinutes === null
          ? ""
          : `(+${entry.travelFromPreviousMinutes} min a pie${entry.travelSource === "estimate" ? ", estimado" : ""}) `;
      return `${entry.position}. ${walk}${formatClockTime(entry.arrivalMinutes)}–${formatClockTime(entry.departureMinutes)} ${safeName(entry.name)}`;
    })
    .join("; ");
  const head = `Si el día ${dayNumber} empieza a las ${start}, terminaría hacia las ${end}${next} (visitas ${schedule.visitMinutes} min + trayectos a pie ${schedule.travelMinutes} min).`;
  return [
    head,
    entries.length > 0 ? `${entries}.` : "",
    options.withGaps === false ? "" : renderGaps(schedule.gaps),
  ]
    .filter((part) => part.length > 0)
    .join(" ");
}

export function renderDiff(entries: readonly ItineraryDiffEntry[]): string {
  if (entries.length === 0) {
    return "Sin cambios en las paradas.";
  }
  return entries
    .map((entry) => {
      switch (entry.kind) {
        case "removed":
          return `quitar «${safeName(entry.name)}» (día ${entry.dayNumber})`;
        case "added":
          return `añadir «${safeName(entry.name)}» (día ${entry.dayNumber})`;
        case "moved":
          return `mover «${safeName(entry.name)}» del día ${entry.fromDay} al ${entry.toDay}`;
      }
    })
    .join("; ");
}

/** Before/after budget of the days a proposal touches. */
export function renderBudgetChange(
  before: readonly DayEvaluation[],
  after: readonly DayEvaluation[],
): string {
  return after
    .map((next) => {
      const previous = before.find((day) => day.dayNumber === next.dayNumber);
      const was =
        previous === undefined
          ? "sin datos"
          : `~${previous.budget.totalMinutes} min`;
      const state =
        next.load === "overloaded"
          ? `excede el presupuesto de ${next.budgetMinutes} min`
          : next.load === "heavy"
            ? "queda muy cargado"
            : `dentro de ${next.budgetMinutes} min`;
      return `día ${next.dayNumber}: ${was} → ~${next.budget.totalMinutes} min (visitas ${next.budget.visitMinutes} + trayectos ${next.budget.travelMinutes}); ${state}`;
    })
    .join("; ");
}
