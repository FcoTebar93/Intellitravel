import { lazy, Suspense, useMemo, useState, type ReactNode } from "react";
import type {
  Itinerary,
  MapStyleOption,
  MapViewId,
  Place,
  TravelMode,
  Trip,
} from "@intellitravel/contracts";
import {
  MapViewSelector,
  readStoredMapViewId,
  storeMapViewId,
} from "../map/MapViewSelector.js";
import { TripMap } from "../map/TripMap.js";
import { useMapConfig } from "../map/use-map-config.js";
import { PlaceDetailPanel } from "../places/PlaceDetailPanel.js";
import { useTripPlaces } from "../places/use-trip-places.js";

const EMPTY_STYLES: MapStyleOption[] = [];

const PhotorealisticTripMap = lazy(async () => {
  const module = await import("../map/PhotorealisticTripMap.js");
  return { default: module.PhotorealisticTripMap };
});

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
  variant = "card",
  footer,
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
  /** Fullscreen fills the viewport; card keeps the previous framed panel. */
  variant?: "card" | "fullscreen";
  footer?: ReactNode;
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
  const styles = mapConfig.data?.styles ?? EMPTY_STYLES;
  const [userViewId, setUserViewId] = useState<MapViewId | null>(null);

  const viewId = useMemo(() => {
    if (styles.length === 0) {
      return null;
    }
    if (userViewId && styles.some((style) => style.id === userViewId)) {
      return userViewId;
    }
    return readStoredMapViewId(styles);
  }, [styles, userViewId]);

  const selectedStyle = useMemo(() => {
    if (styles.length === 0) {
      return null;
    }
    return styles.find((style) => style.id === viewId) ?? styles[0] ?? null;
  }, [styles, viewId]);

  const styleUrl = selectedStyle?.styleUrl ?? mapConfig.data?.styleUrl ?? null;
  const tilesRootUrl = selectedStyle?.tilesRootUrl ?? null;
  const isPhotorealistic =
    selectedStyle?.renderer === "cesium_photorealistic" &&
    tilesRootUrl !== null;
  const canShowMapLibre =
    geocoded &&
    styleUrl !== null &&
    trip !== undefined &&
    selectedStyle !== null;
  const canShowPhotorealistic =
    geocoded && isPhotorealistic && trip !== undefined;

  const shellClass =
    variant === "fullscreen"
      ? "relative h-full min-h-0 w-full overflow-hidden"
      : "relative min-h-80 overflow-hidden rounded-3xl border border-white/70 shadow-xl";

  return (
    <section className={shellClass} aria-label="Mapa">
      <div className="absolute inset-0 map-stage" />
      {canShowPhotorealistic && trip && tilesRootUrl ? (
        <Suspense
          fallback={
            <p className="absolute bottom-4 left-4 z-10 rounded-xl bg-white/95 px-3 py-2 text-sm text-stone-700 shadow">
              Cargando Cesium…
            </p>
          }
        >
          <PhotorealisticTripMap
            tilesRootUrl={tilesRootUrl}
            pitch={selectedStyle.pitch}
            bearing={selectedStyle.bearing}
            trip={trip}
            places={places.data?.places ?? []}
            itinerary={itinerary}
            selectedDayNumber={selectedDayNumber}
            travelMode={travelMode}
            selectedPlaceId={selectedPlace?.id ?? null}
            onSelectPlace={onSelectPlace}
          />
        </Suspense>
      ) : null}
      {!isPhotorealistic &&
      canShowMapLibre &&
      trip &&
      styleUrl &&
      selectedStyle ? (
        <TripMap
          styleUrl={styleUrl}
          pitch={selectedStyle.pitch}
          bearing={selectedStyle.bearing}
          buildings3d={selectedStyle.buildings3d}
          terrain={selectedStyle.terrain}
          trip={trip}
          places={places.data?.places ?? []}
          itinerary={itinerary}
          selectedDayNumber={selectedDayNumber}
          travelMode={travelMode}
          selectedPlaceId={selectedPlace?.id ?? null}
          onSelectPlace={onSelectPlace}
        />
      ) : null}
      <div className="pointer-events-none absolute inset-0 z-20">
        <div className="pointer-events-auto absolute top-4 right-4 left-4 flex max-w-sm flex-col gap-3 sm:left-auto">
          {styles.length > 1 && viewId ? (
            <MapViewSelector
              styles={styles}
              selectedId={viewId}
              onSelect={(id) => {
                setUserViewId(id);
                storeMapViewId(id);
              }}
            />
          ) : null}
          <article className="rounded-2xl border border-white/60 bg-white/92 p-4 shadow-lg backdrop-blur-md">
            <p className="text-xs font-medium tracking-wide text-teal-800 uppercase">
              Destino
            </p>
            <h2 className="mt-1 text-lg font-semibold">{title}</h2>
            {mapConfig.isError ? (
              <p className="mt-2 text-sm leading-6 text-red-700" role="alert">
                No se ha podido cargar la configuración del mapa.
              </p>
            ) : null}
            {!mapConfig.isError &&
            geocoded &&
            !styleUrl &&
            !isPhotorealistic ? (
              <p className="mt-2 text-sm leading-6 text-stone-600">
                Falta `MAP_STYLE_URL` en el servidor para mostrar las teselas.
              </p>
            ) : null}
            {mapConfig.isPending ? (
              <p
                className="mt-2 text-sm leading-6 text-stone-600"
                role="status"
              >
                Cargando la configuración del mapa…
              </p>
            ) : null}
            {!mapConfig.isError &&
            geocoded &&
            (styleUrl || isPhotorealistic) ? (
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
        {footer ? (
          <div className="pointer-events-auto absolute bottom-4 left-4 right-4 flex flex-wrap items-end gap-3 sm:right-auto">
            {footer}
          </div>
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
