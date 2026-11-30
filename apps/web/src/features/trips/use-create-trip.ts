import { useMutation } from "@tanstack/react-query";
import { createTrip } from "./trip-api.js";

export function useCreateTrip() {
  return useMutation({
    mutationFn: createTrip,
  });
}
