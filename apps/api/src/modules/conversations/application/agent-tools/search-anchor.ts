import type { Place, Trip } from "@intellitravel/contracts";
import type { GetPlace } from "../../../places/application/get-place.js";
import { PlaceNotFoundError } from "../../../places/application/place-not-found.error.js";

/**
 * Named stop / POI the traveler anchors a nearby search on
 * («templo cerca de Kiyomizu-dera»).
 */
export interface SearchAnchor {
  placeId: string;
  name: string;
  lat: number;
  lon: number;
}

function fold(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function namesMatch(candidate: string, wanted: string): boolean {
  const left = fold(candidate);
  const right = fold(wanted);
  if (left.length === 0 || right.length === 0) {
    return false;
  }
  return (
    left === right ||
    left.includes(right) ||
    (left.length >= 3 && right.includes(left))
  );
}

/**
 * Extracts the place name after «cerca de …» from an untrusted traveler
 * question. Returns null when the phrasing is absent or too short.
 */
export function nearAnchorNeedleFromQuestion(question: string): string | null {
  const match =
    /cerca de (?:el |la |los |las )?([A-ZÁÉÍÓÚÑ][\wÁÉÍÓÚÑáéíóúñ.'\- ]{2,60}?)(?:\s+que|\s+y\b|\s*\?|$)/i.exec(
      question,
    );
  const needle = match?.[1]?.trim();
  return needle && needle.length >= 3 ? needle : null;
}

/**
 * Resolves a named itinerary/catalog place as the search origin when the
 * question mentions it (ADR-0017 Q8). Falls back to the trip destination.
 */
export function resolveSearchOrigin(
  question: string,
  knownPlaceIds: ReadonlySet<string>,
  getPlace: Pick<GetPlace, "execute">,
  trip: Pick<Trip, "destinationLat" | "destinationLon">,
): { lat: number; lon: number; anchor: SearchAnchor | null } {
  const destinationLat = trip.destinationLat;
  const destinationLon = trip.destinationLon;
  if (destinationLat === null || destinationLon === null) {
    throw new Error("The trip destination has no coordinates.");
  }

  const needle = nearAnchorNeedleFromQuestion(question);
  if (needle !== null) {
    for (const placeId of knownPlaceIds) {
      let place: Place;
      try {
        place = getPlace.execute(placeId);
      } catch (error) {
        if (error instanceof PlaceNotFoundError) {
          continue;
        }
        throw error;
      }
      if (!namesMatch(place.name, needle)) {
        continue;
      }
      return {
        lat: place.latitude,
        lon: place.longitude,
        anchor: {
          placeId: place.id,
          name: place.name,
          lat: place.latitude,
          lon: place.longitude,
        },
      };
    }
  }

  return {
    lat: destinationLat,
    lon: destinationLon,
    anchor: null,
  };
}
