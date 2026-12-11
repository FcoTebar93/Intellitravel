import { useQuery } from "@tanstack/react-query";
import { categoriesFromInterests, type Trip } from "@intellitravel/contracts";
import { searchPlaces } from "./places-api.js";

export function useTripPlaces(trip: Trip | undefined) {
  const lat = trip?.destinationLat ?? null;
  const lon = trip?.destinationLon ?? null;
  const categories = trip ? categoriesFromInterests(trip.interests) : [];

  return useQuery({
    queryKey: ["trip-places", trip?.id, lat, lon, categories.join(",")],
    enabled:
      trip !== undefined &&
      lat !== null &&
      lon !== null &&
      categories.length > 0,
    queryFn: () =>
      searchPlaces({
        lat: lat!,
        lon: lon!,
        categories,
        radiusMeters: 1500,
        limit: 20,
      }),
  });
}
