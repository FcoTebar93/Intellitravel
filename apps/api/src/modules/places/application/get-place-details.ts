import { Inject, Injectable } from "@nestjs/common";
import type {
  Place,
  PlaceDetails,
  PlaceEnrichment,
} from "@travelmind/contracts";
import {
  containsInjection,
  sanitizeFactText,
} from "../../assistant/place-facts.js";
import {
  OFFICIAL_SITE_PROVIDER,
  WIKIPEDIA_PROVIDER,
} from "../places.tokens.js";
import type { OfficialSiteProvider } from "../official-site-provider.js";
import type { WikipediaProvider } from "../wikipedia-provider.js";
import { GetPlace } from "./get-place.js";

export const wikipediaLabel = "Wikipedia";
const maxExtractLength = 2000;

@Injectable()
export class GetPlaceDetails {
  constructor(
    @Inject(GetPlace) private readonly getPlace: GetPlace,
    @Inject(WIKIPEDIA_PROVIDER) private readonly wikipedia: WikipediaProvider,
    @Inject(OFFICIAL_SITE_PROVIDER)
    private readonly officialSites: OfficialSiteProvider,
  ) {}

  async execute(placeId: string): Promise<PlaceDetails> {
    const place = this.getPlace.execute(placeId);
    const [enrichment, officialSite] = await Promise.all([
      this.enrich(place),
      this.enrichOfficialSite(place),
    ]);
    return { ...place, enrichment, officialSite };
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
    if (found === null || extract.length === 0 || containsInjection(extract)) {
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

  /**
   * Allowlisted museum exhibition pages only. `null` when the place is not a
   * curated museum or the fetch fails. Never throws.
   */
  async enrichOfficialSite(
    place: Pick<Place, "name" | "category">,
  ): Promise<PlaceEnrichment | null> {
    if (place.category !== "museum") {
      return null;
    }

    try {
      const found = await this.officialSites.fetchMuseumPage(place.name);
      if (!found) {
        return null;
      }
      const extract = sanitizeFactText(found.extract, maxExtractLength);
      if (extract.length === 0 || containsInjection(extract)) {
        return {
          extract: null,
          sourceUrl: found.sourceUrl,
          sourceLabel: found.sourceLabel,
          fetchedAt: null,
        };
      }
      return {
        extract,
        sourceUrl: found.sourceUrl,
        sourceLabel: found.sourceLabel,
        fetchedAt: new Date().toISOString(),
      };
    } catch {
      return null;
    }
  }
}
