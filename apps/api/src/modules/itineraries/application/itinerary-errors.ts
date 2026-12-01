import type { FieldError } from "../../../infrastructure/http/request-validation.error.js";

export class ItineraryValidationFailedError extends Error {
  constructor(
    message: string,
    readonly details: FieldError[] = [],
  ) {
    super(message);
    this.name = "ItineraryValidationFailedError";
  }
}

export class ItineraryNotFoundError extends Error {
  constructor(readonly tripId: string) {
    super("The trip has no itinerary yet.");
    this.name = "ItineraryNotFoundError";
  }
}
