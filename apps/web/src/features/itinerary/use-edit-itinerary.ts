import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { EditItineraryRequest } from "@intellitravel/contracts";
import { editItinerary } from "./itinerary-api.js";
import { currentItineraryKey } from "./use-current-itinerary.js";

export function useEditItinerary() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      tripId: string;
      body: EditItineraryRequest;
      signal?: AbortSignal;
    }) => editItinerary(input.tripId, input.body, { signal: input.signal }),
    onSuccess: async (_result, input) => {
      await queryClient.invalidateQueries({
        queryKey: currentItineraryKey(input.tripId),
      });
    },
  });
}
