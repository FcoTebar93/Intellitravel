import { Inject, Injectable } from "@nestjs/common";
import type { Place } from "@intellitravel/contracts";
import { PlaceCatalog } from "../place-catalog.js";
import { PLACE_CATALOG } from "../places.tokens.js";
import { PlaceNotFoundError } from "./place-not-found.error.js";

@Injectable()
export class GetPlace {
  constructor(@Inject(PLACE_CATALOG) private readonly catalog: PlaceCatalog) {}

  execute(placeId: string): Place {
    const place = this.catalog.get(placeId);
    if (!place) {
      throw new PlaceNotFoundError(placeId);
    }

    return place;
  }
}
