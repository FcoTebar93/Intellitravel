import {
  apiErrorBodySchema,
  appConfigSchema,
  type AppConfig,
} from "@intellitravel/contracts";
import { TripApiError } from "../trips/trip-api.js";

const apiBase = import.meta.env.VITE_API_BASE_URL;

export function fetchAppConfig(): Promise<AppConfig> {
  if (apiBase.length === 0) {
    return Promise.reject(new Error("Missing API base URL"));
  }

  return fetch(`${apiBase}/app/config`).then(async (response) => {
    const json: unknown = await response.json();
    if (!response.ok) {
      throw new TripApiError(apiErrorBodySchema.parse(json));
    }
    return appConfigSchema.parse(json);
  });
}
