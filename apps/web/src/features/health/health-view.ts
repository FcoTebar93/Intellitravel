import type { HealthResponse } from "@intellitravel/contracts";

export type HealthView =
  | { kind: "loading" }
  | { kind: "network-error" }
  | { kind: "ok" }
  | { kind: "degraded" };

export function toHealthView(
  state: "pending" | "error" | "success",
  data: HealthResponse | undefined,
): HealthView {
  if (state === "pending") {
    return { kind: "loading" };
  }

  if (state === "error" || data === undefined) {
    return { kind: "network-error" };
  }

  if (data.status === "ok" && data.database === "up") {
    return { kind: "ok" };
  }

  return { kind: "degraded" };
}
