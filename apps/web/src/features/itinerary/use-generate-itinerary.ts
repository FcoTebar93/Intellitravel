import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { GenerateItineraryRequest } from "@intellitravel/contracts";
import { generateItinerary } from "./itinerary-api.js";
import { currentItineraryKey } from "./use-current-itinerary.js";

export function useGenerateItinerary() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      tripId: string;
      body?: Partial<GenerateItineraryRequest>;
      signal?: AbortSignal;
    }) => generateItinerary(input.tripId, input.body, { signal: input.signal }),
    onSuccess: async (_itinerary, input) => {
      await queryClient.invalidateQueries({
        queryKey: currentItineraryKey(input.tripId),
      });
    },
  });
}
