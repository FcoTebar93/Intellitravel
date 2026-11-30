export class TripNotFoundError extends Error {
  constructor(readonly tripId: string) {
    super("The trip was not found.");
    this.name = "TripNotFoundError";
  }
}
