import {
  createTripRequestSchema,
  type CreateTripRequest,
} from "@intellitravel/contracts";

export interface TripFormValues {
  destinationQuery: string;
  durationDays: string;
  interests: string;
  freeTextPreferences: string;
  pace: string;
}

export function splitInterests(value: string): string[] {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

export function parseTripForm(values: TripFormValues) {
  return createTripRequestSchema.safeParse({
    destinationQuery: values.destinationQuery,
    durationDays: Number(values.durationDays),
    interests: splitInterests(values.interests),
    freeTextPreferences: values.freeTextPreferences,
    pace: values.pace,
    transportMode: "walking",
  });
}

export type ParsedTripForm =
  | { success: true; data: CreateTripRequest }
  | { success: false; field: string; message: string };

export function firstTripFormError(
  values: TripFormValues,
): ParsedTripForm | { success: true; data: CreateTripRequest } {
  const parsed = parseTripForm(values);
  if (parsed.success) {
    return parsed;
  }

  const issue = parsed.error.issues[0];
  return {
    success: false,
    field: issue?.path.join(".") ?? "body",
    message: issue?.message ?? "The request is invalid.",
  };
}
