import { useQuery } from "@tanstack/react-query";
import { getPlaceDetails } from "./places-api.js";

export function usePlaceDetails(placeId: string | null) {
  return useQuery({
    queryKey: ["place-details", placeId],
    enabled: placeId !== null,
    retry: false,
    queryFn: () => getPlaceDetails(placeId!),
  });
}
