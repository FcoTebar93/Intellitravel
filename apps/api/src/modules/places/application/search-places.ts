import { Inject, Injectable } from "@nestjs/common";
import type {
  PlaceSearchQuery,
  PlaceSearchResponse,
} from "@intellitravel/contracts";
import { PlaceCatalog } from "../place-catalog.js";
import { PlacesRequestError, type PlacesProvider } from "../places-provider.js";
import { PLACE_CATALOG, PLACES_PROVIDER } from "../places.tokens.js";

@Injectable()
export class SearchPlaces {
  constructor(
    @Inject(PLACES_PROVIDER) private readonly places: PlacesProvider,
    @Inject(PLACE_CATALOG) private readonly catalog: PlaceCatalog,
  ) {}

  async execute(query: PlaceSearchQuery): Promise<PlaceSearchResponse> {
    try {
      const result = await this.places.search(query);
      this.catalog.remember(result.places);
      return result;
    } catch (error) {
      if (error instanceof PlacesRequestError) {
        throw error;
      }
      throw new PlacesRequestError("unavailable");
    }
  }
}
