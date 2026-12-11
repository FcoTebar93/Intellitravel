import type { Itinerary, Place, TravelMode } from "@intellitravel/contracts";
import {
  collectStopMarkers,
  formatDurationMinutes,
  routeColorForDay,
  sumDayModeTravelSeconds,
  TRAVEL_MODE_OPTIONS,
  travelModeLabel,
} from "../itinerary/itinerary-view.js";
import { resolveSelectablePlace } from "../places/place-selection.js";

/** Day, mobility and stop list with edit actions for the map panel. */
export function MapRouteToolbar({
  itinerary,
  selectedDayNumber,
  onSelectedDayNumberChange,
  travelMode,
  onTravelModeChange,
  places,
  selectedPlace,
  selectedPlaceId,
  onSelectPlace,
  readOnly,
  editing,
  onRemoveStop,
  onMoveStop,
  onAddSelectedPlace,
}: {
  itinerary: Itinerary | null;
  selectedDayNumber: number | null;
  onSelectedDayNumberChange: (dayNumber: number) => void;
  travelMode: TravelMode;
  onTravelModeChange: (mode: TravelMode) => void;
  places: Place[];
  selectedPlace: Place | null;
  selectedPlaceId: string | null;
  onSelectPlace: (place: Place | null) => void;
  readOnly: boolean;
  editing: boolean;
  onRemoveStop: (placeId: string, dayNumber: number) => void;
  onMoveStop: (placeId: string, dayNumber: number) => void;
  onAddSelectedPlace: (dayNumber: number) => void;
}) {
  if (!itinerary || itinerary.days.length === 0) {
    return (
      <div className="rounded-2xl bg-white/95 px-3 py-2 text-sm text-stone-600 shadow-lg backdrop-blur">
        Genera un itinerario para ver el trayecto en el mapa.
      </div>
    );
  }

  const days = itinerary.days;
  const dayCount = days.length;
  const selectedIndex = days.findIndex(
    (entry) => entry.dayNumber === selectedDayNumber,
  );
  const safeIndex = selectedIndex >= 0 ? selectedIndex : 0;
  const day = days[safeIndex]!;
  const dayColor = routeColorForDay(day.dayNumber);
  const dayTravelSeconds = sumDayModeTravelSeconds(day, travelMode);
  const stops = collectStopMarkers(itinerary, day.dayNumber);
  const otherDays = days.filter((entry) => entry.dayNumber !== day.dayNumber);

  function goToIndex(nextIndex: number): void {
    const nextDay = days[nextIndex];
    if (nextDay) {
      onSelectedDayNumberChange(nextDay.dayNumber);
    }
  }

  return (
    <div className="flex w-full max-w-sm flex-col gap-2 rounded-2xl border border-white/60 bg-white/95 p-3 shadow-lg backdrop-blur-md sm:w-80">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          className="rounded-full border border-stone-200 px-3 py-1 text-sm text-stone-700 disabled:opacity-40"
          disabled={safeIndex === 0}
          aria-label="Día anterior"
          onClick={() => goToIndex(Math.max(0, safeIndex - 1))}
        >
          Anterior
        </button>
        <p className="flex items-center gap-2 text-sm font-medium text-stone-800">
          <span
            className="inline-block h-2.5 w-2.5 rounded-full"
            style={{ backgroundColor: dayColor }}
            aria-hidden
          />
          Día {day.dayNumber}/{dayCount}
        </p>
        <button
          type="button"
          className="rounded-full border border-stone-200 px-3 py-1 text-sm text-stone-700 disabled:opacity-40"
          disabled={safeIndex >= dayCount - 1}
          aria-label="Día siguiente"
          onClick={() => goToIndex(Math.min(dayCount - 1, safeIndex + 1))}
        >
          Siguiente
        </button>
      </div>
      <div
        className="grid grid-cols-4 gap-1.5"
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
                  ? "rounded-xl bg-stone-900 px-2 py-1.5 text-[11px] font-medium text-white"
                  : "rounded-xl border border-stone-200 bg-white px-2 py-1.5 text-[11px] text-stone-700"
              }
              onClick={() => onTravelModeChange(mode)}
            >
              {label}
            </button>
          );
        })}
      </div>
      <p className="text-xs text-stone-600">
        {travelModeLabel(travelMode)} ·{" "}
        {dayTravelSeconds === null
          ? "tiempo N/D"
          : formatDurationMinutes(dayTravelSeconds)}
      </p>
      <div className="border-t border-stone-200/80 pt-2">
        <p className="text-xs font-medium tracking-wide text-stone-500 uppercase">
          Paradas
        </p>
        {stops.length === 0 ? (
          <p className="mt-1.5 text-sm text-stone-600">Sin paradas este día.</p>
        ) : (
          <ol className="mt-1.5 max-h-52 overflow-auto">
            {stops.map((stop) => {
              const selected = selectedPlaceId === stop.placeId;
              return (
                <li
                  key={`${stop.dayNumber}-${stop.placeId}-${stop.position}`}
                  className={
                    selected
                      ? "rounded-xl bg-stone-900/5 p-1.5"
                      : "rounded-xl p-1.5"
                  }
                >
                  <button
                    type="button"
                    className="flex w-full items-center gap-2 text-left text-sm text-stone-800"
                    onClick={() => {
                      const place = resolveSelectablePlace(
                        stop.placeId,
                        places,
                        itinerary,
                      );
                      onSelectPlace(place);
                    }}
                  >
                    <span
                      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold text-white"
                      style={{
                        backgroundColor: routeColorForDay(stop.dayNumber),
                      }}
                      aria-hidden
                    >
                      {stop.position}
                    </span>
                    <span className="min-w-0 truncate font-medium">
                      {stop.name}
                    </span>
                  </button>
                  {!readOnly ? (
                    <div className="mt-1.5 flex flex-wrap gap-1.5 pl-8">
                      <button
                        type="button"
                        className="rounded-full border border-stone-200 bg-white px-2 py-0.5 text-[11px] text-stone-700 disabled:opacity-50"
                        disabled={editing}
                        onClick={() => {
                          onRemoveStop(stop.placeId, day.dayNumber);
                        }}
                      >
                        Quitar
                      </button>
                      {otherDays.map((entry) => (
                        <button
                          key={`move-${stop.placeId}-${entry.dayNumber}`}
                          type="button"
                          className="rounded-full border border-stone-200 bg-white px-2 py-0.5 text-[11px] text-stone-700 disabled:opacity-50"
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
                </li>
              );
            })}
          </ol>
        )}
        {!readOnly && selectedPlace ? (
          <button
            type="button"
            className="mt-2 w-full rounded-full border border-teal-700 px-3 py-1.5 text-xs text-teal-800 disabled:opacity-50"
            disabled={editing}
            onClick={() => {
              onAddSelectedPlace(day.dayNumber);
            }}
          >
            Añadir «{selectedPlace.name}» a este día
          </button>
        ) : null}
      </div>
    </div>
  );
}
