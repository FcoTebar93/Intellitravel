import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { deleteTrip, listTrips } from "./trip-api.js";

export const tripsListKey = ["trips"] as const;

export function useTrips() {
  return useQuery({
    queryKey: tripsListKey,
    queryFn: ({ signal }) => listTrips({ signal }),
  });
}

export function useDeleteTrip() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (tripId: string) => deleteTrip(tripId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: tripsListKey });
    },
  });
}
