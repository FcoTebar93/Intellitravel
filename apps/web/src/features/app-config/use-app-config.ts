import { useQuery } from "@tanstack/react-query";
import { fetchAppConfig } from "./app-config-api.js";

export function useAppConfig() {
  return useQuery({
    queryKey: ["app-config"],
    queryFn: fetchAppConfig,
    staleTime: 60_000,
  });
}
