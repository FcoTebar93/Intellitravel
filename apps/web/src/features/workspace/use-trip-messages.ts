import { useQuery } from "@tanstack/react-query";
import { listTripMessages } from "./trip-message-api.js";

export function tripMessagesKey(tripId: string) {
  return ["trip-messages", tripId] as const;
}

export function useTripMessages(tripId: string | undefined) {
  return useQuery({
    queryKey: tripId ? tripMessagesKey(tripId) : ["trip-messages", "none"],
    queryFn: ({ signal }) => {
      if (!tripId) {
        throw new Error("Missing trip id");
      }
      return listTripMessages(tripId, { signal });
    },
    enabled: tripId !== undefined,
  });
}
