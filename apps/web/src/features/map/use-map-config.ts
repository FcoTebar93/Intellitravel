import { useQuery } from "@tanstack/react-query";
import { fetchMapConfig } from "./map-api.js";

export function useMapConfig() {
  return useQuery({
    queryKey: ["map-config"],
    queryFn: fetchMapConfig,
    staleTime: 60_000,
  });
}
