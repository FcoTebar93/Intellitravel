import { Inject, Injectable } from "@nestjs/common";
import type {
  Place,
  PlaceDetails,
  PlaceEnrichment,
} from "@travelmind/contracts";
import { sanitizeFactText } from "../../assistant/place-facts.js";
import { WIKIPEDIA_PROVIDER } from "../places.tokens.js";
import type { WikipediaProvider } from "../wikipedia-provider.js";
import { GetPlace } from "./get-place.js";

export const wikipediaLabel = "Wikipedia";
const maxExtractLength = 2000;

@Injectable()
export class GetPlaceDetails {
  constructor(
    @Inject(GetPlace) private readonly getPlace: GetPlace,
    @Inject(WIKIPEDIA_PROVIDER) private readonly wikipedia: WikipediaProvider,
  ) {}

  async execute(placeId: string): Promise<PlaceDetails> {
    const place = this.getPlace.execute(placeId);
    return { ...place, enrichment: await this.enrich(place) };
  }

  /**
   * Optional enrichment: `null` without a Wikipedia link; an entry with a null
   * extract (link only) when the lookup fails. Never throws.
   */
  async enrich(
    place: Pick<Place, "wikipediaUrl">,
  ): Promise<PlaceEnrichment | null> {
    if (!place.wikipediaUrl) {
      return null;
    }

    let found: Awaited<ReturnType<WikipediaProvider["fetchExtract"]>> = null;
    try {
      found = await this.wikipedia.fetchExtract(place.wikipediaUrl);
    } catch {
      found = null;
    }

    const extract =
      found === null ? "" : sanitizeFactText(found.extract, maxExtractLength);
    if (found === null || extract.length === 0) {
      return {
        extract: null,
        sourceUrl: place.wikipediaUrl,
        sourceLabel: wikipediaLabel,
        fetchedAt: null,
      };
    }

    return {
      extract,
      sourceUrl: found.canonicalUrl,
      sourceLabel: wikipediaLabel,
      fetchedAt: new Date().toISOString(),
    };
  }
}
