import type { Itinerary, Place, TravelMode, Trip } from "@travelmind/contracts";
import { TripMap } from "../map/TripMap.js";
import { useMapConfig } from "../map/use-map-config.js";
import { PlaceDetailPanel } from "../places/PlaceDetailPanel.js";
import { useTripPlaces } from "../places/use-trip-places.js";

export function MapPanel({
  trip,
  itinerary,
  selectedDayNumber,
  travelMode,
  draftDestination,
  selectedPlace,
  asking,
  onSelectPlace,
  onAskAboutPlace,
}: {
  trip: Trip | undefined;
  itinerary: Itinerary | null;
  selectedDayNumber: number | null;
  travelMode: TravelMode;
  draftDestination: string | null;
  selectedPlace: Place | null;
  asking: boolean;
  onSelectPlace: (place: Place | null) => void;
  onAskAboutPlace: (place: Place) => void;
}) {
  const mapConfig = useMapConfig();
  const places = useTripPlaces(trip);
  const title =
    trip?.destinationName ??
    trip?.destinationQuery ??
    draftDestination ??
    "Sin destino";
  const lat = trip?.destinationLat ?? null;
  const lon = trip?.destinationLon ?? null;
  const geocoded = lat !== null && lon !== null;
  const styleUrl = mapConfig.data?.styleUrl ?? null;

  return (
    <section
      className="relative min-h-80 overflow-hidden rounded-3xl border border-white/70 shadow-xl"
      aria-label="Mapa"
    >
      <div className="absolute inset-0 map-stage" />
      {geocoded && styleUrl && trip ? (
        <TripMap
          styleUrl={styleUrl}
          trip={trip}
          places={places.data?.places ?? []}
          itinerary={itinerary}
          selectedDayNumber={selectedDayNumber}
          travelMode={travelMode}
          selectedPlaceId={selectedPlace?.id ?? null}
          onSelectPlace={onSelectPlace}
        />
      ) : null}
      <div className="absolute top-4 right-4 left-4 z-20 flex max-w-sm flex-col gap-3 sm:left-auto">
        <article className="rounded-2xl bg-white/95 p-4 shadow-lg">
          <p className="text-xs font-medium tracking-wide text-teal-800 uppercase">
            Destino
          </p>
          <h2 className="mt-1 text-lg font-semibold">{title}</h2>
          {mapConfig.isError ? (
            <p className="mt-2 text-sm leading-6 text-red-700" role="alert">
              No se ha podido cargar la configuración del mapa.
            </p>
          ) : null}
          {!mapConfig.isError && geocoded && !styleUrl ? (
            <p className="mt-2 text-sm leading-6 text-stone-600">
              Falta `MAP_STYLE_URL` en el servidor para mostrar las teselas.
            </p>
          ) : null}
          {mapConfig.isPending ? (
            <p className="mt-2 text-sm leading-6 text-stone-600" role="status">
              Cargando la configuración del mapa…
            </p>
          ) : null}
          {!mapConfig.isError && geocoded && styleUrl ? (
            <p className="mt-2 text-sm leading-6 text-stone-600">
              Punto geocodificado: {lat.toFixed(5)}, {lon.toFixed(5)}.{" "}
              {mapConfig.data?.attribution}
            </p>
          ) : null}
          {!mapConfig.isError && geocoded && styleUrl ? (
            <PlacesNote
              loading={places.isLoading}
              failed={places.isError}
              count={places.data?.places.length ?? null}
            />
          ) : null}
          {!mapConfig.isError && !mapConfig.isPending && !geocoded ? (
            <p className="mt-2 text-sm leading-6 text-stone-600">
              {trip
                ? "Este viaje no tiene un destino geocodificado, así que no hay punto que mostrar en el mapa."
                : "El mapa mostrará el punto cuando el destino esté geocodificado."}
            </p>
          ) : null}
        </article>
        {selectedPlace ? (
          <PlaceDetailPanel
            key={selectedPlace.id}
            place={selectedPlace}
            asking={asking}
            onAsk={() => {
              onAskAboutPlace(selectedPlace);
            }}
            onClose={() => {
              onSelectPlace(null);
            }}
          />
        ) : null}
      </div>
    </section>
  );
}

function PlacesNote({
  loading,
  failed,
  count,
}: {
  loading: boolean;
  failed: boolean;
  count: number | null;
}) {
  if (loading) {
    return (
      <p className="mt-1 text-sm leading-6 text-stone-600" role="status">
        Buscando lugares cercanos…
      </p>
    );
  }
  if (failed) {
    return (
      <p className="mt-1 text-sm leading-6 text-red-700" role="alert">
        No se han podido cargar los lugares cercanos.
      </p>
    );
  }
  if (count === null) {
    return null;
  }
  return (
    <p className="mt-1 text-sm leading-6 text-stone-600">
      {count === 0
        ? "No hay lugares cercanos para los intereses de este viaje."
        : `${count} lugares cercanos.`}
    </p>
  );
}
