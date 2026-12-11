import { useQuery } from "@tanstack/react-query";
import {
  healthResponseSchema,
  type HealthResponse,
} from "@intellitravel/contracts";

const apiBase = import.meta.env.VITE_API_BASE_URL;

export function useHealth() {
  return useQuery({
    queryKey: ["health"],
    queryFn: async (): Promise<HealthResponse> => {
      if (apiBase.length === 0) {
        throw new Error("Missing API base URL");
      }

      const response = await fetch(`${apiBase}/health`);
      if (!response.ok && response.status !== 503) {
        throw new Error("Health request failed");
      }

      const json: unknown = await response.json();
      return healthResponseSchema.parse(json);
    },
  });
}
