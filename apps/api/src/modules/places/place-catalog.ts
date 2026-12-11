import type { Place } from "@intellitravel/contracts";

export class PlaceCatalog {
  private readonly byId = new Map<string, Place>();

  remember(places: Place[]): void {
    for (const place of places) {
      this.byId.set(place.id, place);
    }
  }

  get(id: string): Place | null {
    return this.byId.get(id) ?? null;
  }
}
