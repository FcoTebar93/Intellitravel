export class PlaceNotFoundError extends Error {
  constructor(readonly placeId: string) {
    super(`Place not found: ${placeId}`);
    this.name = "PlaceNotFoundError";
  }
}
