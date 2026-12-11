import { useQuery } from "@tanstack/react-query";
import { tripIdSchema } from "@intellitravel/contracts";
import { getTrip } from "./trip-api.js";

export function useTrip(tripId: string | undefined) {
  const parsed = tripIdSchema.safeParse(tripId);
  return useQuery({
    queryKey: ["trip", tripId],
    enabled: parsed.success,
    queryFn: () => getTrip(parsed.success ? parsed.data : ""),
  });
}
