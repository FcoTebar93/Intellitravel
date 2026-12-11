import { useMutation } from "@tanstack/react-query";
import type { CreateTripRequest } from "@intellitravel/contracts";
import { createTrip } from "./trip-api.js";

export function useCreateTrip() {
  return useMutation({
    mutationFn: (input: CreateTripRequest) => createTrip(input),
  });
}
