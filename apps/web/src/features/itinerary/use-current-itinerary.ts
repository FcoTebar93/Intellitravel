import { useQuery } from "@tanstack/react-query";
import { tripIdSchema } from "@intellitravel/contracts";
import { fetchCurrentItinerary } from "./itinerary-api.js";

export function currentItineraryKey(tripId: string | undefined) {
  return ["itinerary", "current", tripId] as const;
}

export function useCurrentItinerary(tripId: string | undefined) {
  const parsed = tripIdSchema.safeParse(tripId);
  return useQuery({
    queryKey: currentItineraryKey(tripId),
    enabled: parsed.success,
    queryFn: () => fetchCurrentItinerary(parsed.success ? parsed.data : ""),
  });
}
