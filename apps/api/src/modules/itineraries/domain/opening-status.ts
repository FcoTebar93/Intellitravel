import type { ItineraryStop } from "@intellitravel/contracts";

type OpeningStatus = ItineraryStop["openingStatus"];

/**
 * Maps provider-reported live status to a stop field (ADR-0015). Never invents
 * open/closed when the source leaves `openNow` null (weekday-only fixtures).
 */
export function openingStatusFromOpenNow(
  openNow: boolean | null | undefined,
): OpeningStatus {
  if (openNow === true) {
    return "reported_open";
  }
  if (openNow === false) {
    return "reported_closed";
  }
  return "unknown";
}
