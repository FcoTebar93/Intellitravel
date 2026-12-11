import type { Itinerary, Place } from "@intellitravel/contracts";
import { placeFromSnapshot } from "../../itineraries/application/modify-itinerary.js";
import type { PlaceCatalog } from "../place-catalog.js";

/**
 * Rebuilds catalog entries from itinerary stop snapshots so `GetPlace` /
 * details work after an API restart without a fresh Places search (ADR-0017).
 */
export function rememberItineraryPlaces(
  catalog: PlaceCatalog,
  itinerary: Itinerary | null | undefined,
): void {
  if (!itinerary) {
    return;
  }
  const byId = new Map<string, Place>();
  for (const day of itinerary.days) {
    for (const stop of day.stops) {
      if (!byId.has(stop.place.id)) {
        byId.set(stop.place.id, placeFromSnapshot(stop));
      }
    }
  }
  if (byId.size > 0) {
    catalog.remember([...byId.values()]);
  }
}
