import { useEffect, useState } from "react";
import type {
  Itinerary,
  Place,
  TravelMode,
  Trip,
} from "@intellitravel/contracts";
import {
  generateFailureMessage,
  generateProgressLabel,
} from "../itinerary/generate-progress.js";
import {
  formatDurationMinutes,
  formatModeTravelDetail,
  routeColorForDay,
  segmentBeforeStop,
  sumDayModeTravelSeconds,
  TRAVEL_MODE_OPTIONS,
  travelModeLabel,
} from "../itinerary/itinerary-view.js";
import type { TripLoadView } from "./workspace-view.js";

const paceLabel = {
  relaxed: "Relajado",
  balanced: "Equilibrado",
  intensive: "Intenso",
} as const;

/** Oculta avisos ambiguos de horarios (Epic 9.1 / UX): no hay fuente fiable aún. */
function userFacingWarnings(warnings: readonly string[]): string[] {
  return warnings.filter(
    (warning) =>
      !/opening\s+hours/i.test(warning) &&
      !/horarios?\s+de\s+apertura/i.test(warning),
  );
}
export function ItineraryPanel({
  trip,
  tripLoad,
  itinerary,
  itineraryPending,
  itineraryFailed,
  itineraryChanged,
  selectedDayNumber,
  onSelectedDayNumberChange,
  travelMode,
  onTravelModeChange,
  generating,
  generateFailed,
  generateErrorCode,
  readOnly,
  editing,
  selectedPlace,
  onGenerate,
  onRemoveStop,
  onMoveStop,
  onAddSelectedPlace,
}: {
  trip: Trip | undefined;
  tripLoad: TripLoadView;
  itinerary: Itinerary | null | undefined;
  itineraryPending: boolean;
  itineraryFailed: boolean;
  itineraryChanged: boolean;
  selectedDayNumber: number | null;
  onSelectedDayNumberChange: (dayNumber: number) => void;
  travelMode: TravelMode;
  onTravelModeChange: (mode: TravelMode) => void;
  generating: boolean;
  generateFailed: boolean;
  generateErrorCode: string | undefined;
  readOnly: boolean;
  editing: boolean;
  selectedPlace: Place | null;
  onGenerate: () => void;
  onRemoveStop: (placeId: string, dayNumber: number) => void;
  onMoveStop: (placeId: string, dayNumber: number) => void;
  onAddSelectedPlace: (dayNumber: number) => void;
}) {
  const [elapsedMs, setElapsedMs] = useState(0);

  useEffect(() => {
    if (!generating) {
      return;
    }
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      setElapsedMs(Date.now() - startedAt);
    }, 1_000);
    return () => {
      window.clearInterval(timer);
    };
  }, [generating]);

  const progressLabel = generating
    ? generateProgressLabel(elapsedMs)
    : "Generar itinerario";

  return (
    <section className="flex min-h-full flex-col rounded-3xl border border-white/70 bg-white/95 p-4 shadow-sm">
      <h2 className="font-[family-name:var(--font-display)] text-lg font-semibold tracking-tight text-stone-900">
        Trayecto
      </h2>
      {tripLoad.kind === "loading" ? (
        <p className="mt-3 text-sm text-stone-600" role="status">
          {tripLoad.message}
        </p>
      ) : null}
      {tripLoad.kind === "invalid-id" || tripLoad.kind === "not-found" ? (
        <p className="mt-3 text-sm text-red-700" role="alert">
          {tripLoad.message}
        </p>
      ) : null}
      {!trip && tripLoad.kind === "none" ? (
        <p className="mt-6 text-sm leading-6 text-stone-600">
          Todavía no hay un itinerario. Búscalo con la lupa o pídeselo al
          asistente.
        </p>
      ) : null}
      {trip ? (
        <div className="mt-3 flex flex-col gap-4 overflow-auto">
          <div>
            <p className="text-xl font-semibold">
              {trip.destinationName ?? trip.destinationQuery}
            </p>
            <p className="text-sm text-stone-600">
              {trip.durationDays} días · {paceLabel[trip.pace]} · A pie
            </p>
            <p className="mt-2 text-sm text-stone-700">
              {trip.interests.join(", ")}
            </p>
          </div>
          {!readOnly ? (
            <button
              type="button"
              className="self-start rounded-full bg-teal-700 px-4 py-2 text-sm text-white disabled:opacity-50"
              disabled={generating}
              onClick={onGenerate}
            >
              {progressLabel}
            </button>
          ) : null}
          {generating ? (
            <p className="text-sm text-stone-600" role="status">
              {progressLabel} Puede tardar si Overpass o Gemini van lentos.
            </p>
          ) : null}
          {generateFailed && !generating ? (
            <p className="text-sm text-red-700" role="alert">
              {generateFailureMessage(generateErrorCode)}
            </p>
          ) : null}
          {itineraryPending ? (
            <p className="text-sm text-stone-600" role="status">
              Cargando el itinerario…
            </p>
          ) : null}
          {itineraryFailed ? (
            <p className="text-sm text-red-700" role="alert">
              No se ha podido cargar el itinerario.
            </p>
          ) : null}
          {!itineraryPending &&
          !itineraryFailed &&
          !generating &&
          itinerary === null ? (
            <p className="text-sm leading-6 text-stone-600">
              {readOnly
                ? "Este viaje de demo no tiene itinerario cargado. Siembra el seed de Kioto para ver paradas."
                : "Todavía no hay itinerario para este viaje. Pulsa «Generar itinerario» para proponer paradas y rutas."}
            </p>
          ) : null}
          {itinerary ? (
            <ItineraryDays
              itinerary={itinerary}
              changed={itineraryChanged}
              selectedDayNumber={selectedDayNumber}
              onSelectedDayNumberChange={onSelectedDayNumberChange}
              travelMode={travelMode}
              onTravelModeChange={onTravelModeChange}
              readOnly={readOnly}
              editing={editing}
              selectedPlace={selectedPlace}
              onRemoveStop={onRemoveStop}
              onMoveStop={onMoveStop}
              onAddSelectedPlace={onAddSelectedPlace}
            />
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

function ItineraryDays({
  itinerary,
  changed,
  selectedDayNumber,
  onSelectedDayNumberChange,
  travelMode,
  onTravelModeChange,
  readOnly,
  editing,
  selectedPlace,
  onRemoveStop,
  onMoveStop,
  onAddSelectedPlace,
}: {
  itinerary: Itinerary;
  changed: boolean;
  selectedDayNumber: number | null;
  onSelectedDayNumberChange: (dayNumber: number) => void;
  travelMode: TravelMode;
  onTravelModeChange: (mode: TravelMode) => void;
  readOnly: boolean;
  editing: boolean;
  selectedPlace: Place | null;
  onRemoveStop: (placeId: string, dayNumber: number) => void;
  onMoveStop: (placeId: string, dayNumber: number) => void;
  onAddSelectedPlace: (dayNumber: number) => void;
}) {
  const dayCount = itinerary.days.length;

  const selectedIndex = itinerary.days.findIndex(
    (entry) => entry.dayNumber === selectedDayNumber,
  );
  const safeIndex = dayCount === 0 ? 0 : selectedIndex >= 0 ? selectedIndex : 0;
  const day = dayCount > 0 ? itinerary.days[safeIndex] : undefined;
  const dayColor = day ? routeColorForDay(day.dayNumber) : undefined;
  const dayTravelSeconds = day
    ? sumDayModeTravelSeconds(day, travelMode)
    : null;

  function goToIndex(nextIndex: number): void {
    const nextDay = itinerary.days[nextIndex];
    if (nextDay) {
      onSelectedDayNumberChange(nextDay.dayNumber);
    }
  }

  const visibleWarnings = userFacingWarnings(itinerary.warnings);

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-stone-600">
        Revisión {itinerary.revisionNumber}
      </p>
      {changed ? (
        <p className="text-sm text-teal-800" role="status">
          El itinerario ha cambiado. La revisión anterior se conserva.
        </p>
      ) : null}
      <p className="text-sm leading-6 text-stone-700">
        {itinerary.planningSummary}
      </p>
      {visibleWarnings.length > 0 ? (
        <ul
          className="rounded-2xl bg-amber-50 p-3 text-sm leading-6 text-amber-900"
          aria-label="Avisos del itinerario"
        >
          {visibleWarnings.map((warning, index) => (
            <li key={`${index}-${warning}`}>{warning}</li>
          ))}
        </ul>
      ) : null}
      {dayCount === 0 || !day ? (
        <p className="text-sm text-stone-500">Sin días en el itinerario.</p>
      ) : (
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              className="rounded-full border border-stone-200 px-3 py-1.5 text-sm text-stone-700 disabled:opacity-40"
              disabled={safeIndex === 0}
              aria-label="Día anterior"
              onClick={() => goToIndex(Math.max(0, safeIndex - 1))}
            >
              Anterior
            </button>
            <p
              className="flex items-center gap-2 text-sm font-medium text-stone-700"
              aria-live="polite"
            >
              <span
                className="inline-block h-2.5 w-2.5 rounded-full"
                style={{ backgroundColor: dayColor }}
                aria-hidden
              />
              Día {day.dayNumber} de {dayCount}
            </p>
            <button
              type="button"
              className="rounded-full border border-stone-200 px-3 py-1.5 text-sm text-stone-700 disabled:opacity-40"
              disabled={safeIndex >= dayCount - 1}
              aria-label="Día siguiente"
              onClick={() => goToIndex(Math.min(dayCount - 1, safeIndex + 1))}
            >
              Siguiente
            </button>
          </div>
          <div
            className="grid grid-cols-4 gap-2"
            role="radiogroup"
            aria-label="Modo de trayecto"
          >
            {TRAVEL_MODE_OPTIONS.map(({ mode, label }) => {
              const selected = travelMode === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  aria-label={label}
                  title={label}
                  className={
                    selected
                      ? "flex flex-col items-center gap-1 rounded-2xl border border-stone-900 bg-stone-900 px-2 py-2 text-white"
                      : "flex flex-col items-center gap-1 rounded-2xl border border-stone-200 bg-white px-2 py-2 text-stone-700"
                  }
                  onClick={() => onTravelModeChange(mode)}
                >
                  <TravelModeIcon mode={mode} />
                  <span className="text-[11px] leading-tight">{label}</span>
                </button>
              );
            })}
          </div>
          <p className="text-xs text-stone-600" aria-live="polite">
            Trayecto del día ({travelModeLabel(travelMode)}):{" "}
            {dayTravelSeconds === null
              ? "N/D"
              : formatDurationMinutes(dayTravelSeconds)}
          </p>
          <article
            className="rounded-2xl bg-stone-50 p-3"
            style={{ borderLeft: `4px solid ${dayColor}` }}
            aria-label={`Día ${day.dayNumber}: ${day.title}`}
          >
            <p className="font-medium">
              Día {day.dayNumber} · {day.title}
            </p>
            {day.notes.length > 0 ? (
              <p className="text-sm text-stone-500">{day.notes}</p>
            ) : null}
            {day.stops.length === 0 ? (
              <p className="mt-2 text-sm text-stone-500">Sin paradas.</p>
            ) : (
              <ol className="mt-2 flex flex-col gap-2">
                {day.stops.map((stop) => {
                  const segment = segmentBeforeStop(day, stop);
                  return (
                    <li key={stop.id} className="flex flex-col gap-2">
                      {segment ? (
                        <div
                          className="flex items-start gap-2 px-1"
                          aria-label={`Trayecto: ${formatModeTravelDetail(segment.estimates, travelMode)}`}
                        >
                          <div
                            className="mt-1 flex w-4 flex-col items-center"
                            aria-hidden
                          >
                            <span
                              className="h-2 w-2 rounded-full border-2 bg-white"
                              style={{ borderColor: dayColor }}
                            />
                            <span
                              className="mt-0.5 w-px flex-1 min-h-4"
                              style={{
                                backgroundColor: dayColor,
                                opacity: 0.45,
                              }}
                            />
                          </div>
                          <div className="flex min-w-0 flex-1 flex-col gap-0.5 pb-1 text-xs">
                            <p
                              className="font-medium"
                              style={{ color: dayColor }}
                            >
                              {formatModeTravelDetail(
                                segment.estimates,
                                travelMode,
                              )}
                              {segment.isEstimate ? " · estimado" : ""}
                            </p>
                            {travelMode === "transit" &&
                            segment.transitSummary ? (
                              <p className="text-stone-500">
                                {segment.transitSummary}
                              </p>
                            ) : null}
                          </div>
                        </div>
                      ) : null}
                      <div className="rounded-xl bg-white p-2 shadow-sm">
                        <p className="text-sm font-medium">
                          {stop.position}. {stop.place.name}
                        </p>
                        <p className="text-xs text-stone-500">
                          Visita: {stop.estimatedVisitMinutes} min
                        </p>
                        <p className="mt-1 text-sm text-stone-700">
                          {stop.reason}
                        </p>
                        {!readOnly ? (
                          <div className="mt-2 flex flex-wrap gap-2">
                            <button
                              type="button"
                              className="rounded-full border border-stone-200 px-2.5 py-1 text-xs text-stone-700 disabled:opacity-50"
                              disabled={editing}
                              onClick={() => {
                                onRemoveStop(stop.placeId, day.dayNumber);
                              }}
                            >
                              Quitar
                            </button>
                            {itinerary.days
                              .filter(
                                (entry) => entry.dayNumber !== day.dayNumber,
                              )
                              .map((entry) => (
                                <button
                                  key={`move-${stop.id}-${entry.dayNumber}`}
                                  type="button"
                                  className="rounded-full border border-stone-200 px-2.5 py-1 text-xs text-stone-700 disabled:opacity-50"
                                  disabled={editing}
                                  onClick={() => {
                                    onMoveStop(stop.placeId, entry.dayNumber);
                                  }}
                                >
                                  Mover a día {entry.dayNumber}
                                </button>
                              ))}
                          </div>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
            {!readOnly && selectedPlace ? (
              <button
                type="button"
                className="mt-3 w-full rounded-full border border-teal-700 px-3 py-2 text-sm text-teal-800 disabled:opacity-50"
                disabled={editing}
                onClick={() => {
                  onAddSelectedPlace(day.dayNumber);
                }}
              >
                Añadir «{selectedPlace.name}» a este día
              </button>
            ) : null}
          </article>
        </div>
      )}
    </div>
  );
}

function TravelModeIcon({ mode }: { mode: TravelMode }) {
  const common = {
    width: 20,
    height: 20,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };

  switch (mode) {
    case "walking":
      return (
        <svg {...common}>
          <circle cx="12" cy="4.5" r="1.6" fill="currentColor" stroke="none" />
          <path d="M12 7.2v4.2l-2.6 3.4M12 11.4l2.8 2.2M9.4 20.2l1.4-5.2M14.8 20.2l-1.2-4.2" />
        </svg>
      );
    case "cycling":
      return (
        <svg {...common}>
          <circle cx="6.5" cy="16.5" r="2.7" />
          <circle cx="17.5" cy="16.5" r="2.7" />
          <path d="M6.5 16.5h4.2l2.2-5.2h3.4M12.9 11.3l-2.1 5.2M10.7 11.3H8.4" />
        </svg>
      );
    case "driving":
      return (
        <svg {...common}>
          <path d="M4.5 15.5v2.2h2.2M17.3 17.7h2.2v-2.2M6.2 15.5l1.4-4.2h8.8l1.4 4.2z" />
          <path d="M7.6 11.3l1-2.1h6.8l1 2.1" />
          <circle
            cx="8.2"
            cy="15.7"
            r="0.9"
            fill="currentColor"
            stroke="none"
          />
          <circle
            cx="15.8"
            cy="15.7"
            r="0.9"
            fill="currentColor"
            stroke="none"
          />
        </svg>
      );
    case "transit":
      return (
        <svg {...common}>
          <rect x="6" y="4.5" width="12" height="13" rx="2.2" />
          <path d="M6 11.2h12M9 17.5v2M15 17.5v2M8.4 8.2h2.4M13.2 8.2h2.4" />
        </svg>
      );
  }
}
